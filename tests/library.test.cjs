const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// Execute the actual TypeScript helpers without adding a test framework dependency.
function load(relative, mocks = {}) {
  const filename = path.resolve(__dirname, "..", relative);
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const result = { exports: {} };
  new Function("require", "module", "exports", source)(
    (name) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    result,
    result.exports,
  );
  return result.exports;
}

const persistence = load("src/lib/serialPersistence.ts");

test("failed persistence reaches the caller and UI without publishing success", async () => {
  let current = 0;
  const errors = [];
  const successes = [];
  const run = persistence.createSerialPersistence((error) =>
    errors.push(error.message),
  );
  const save = run(async () => {
    await persistence.persistThenPublish(
      1,
      async () => {
        throw new Error("disk full");
      },
      (value) => {
        current = value;
      },
    );
    successes.push("saved");
  });
  await assert.rejects(save, /disk full/);
  assert.equal(current, 0);
  assert.deepEqual(successes, []);
  assert.deepEqual(errors, ["disk full"]);
  await run(() =>
    persistence.persistThenPublish(
      2,
      async () => {},
      (value) => {
        current = value;
      },
    ),
  );
  assert.equal(current, 2);
});

test("queued edits use the latest successful state, not stale concurrent snapshots", async () => {
  let current = 0;
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const run = persistence.createSerialPersistence((error) => {
    throw error;
  });
  const first = run(() =>
    persistence.persistThenPublish(
      current + 1,
      () => blocked,
      (value) => {
        current = value;
      },
    ),
  );
  const second = run(() =>
    persistence.persistThenPublish(
      current + 1,
      async () => {},
      (value) => {
        current = value;
      },
    ),
  );
  await Promise.resolve();
  assert.equal(current, 0);
  release();
  await Promise.all([first, second]);
  assert.equal(current, 2);
});

test("native pause/status wrappers return backend acknowledgements and propagate failures", async () => {
  const calls = [];
  const native = load("src/lib/tauri/automation.ts", {
    "@tauri-apps/api/core": {
      isTauri: () => true,
      invoke: async (command, args) => {
        calls.push([command, args]);
        if (args?.paused === false) throw new Error("native unavailable");
        return { paused: true, revision: 7 };
      },
    },
  });
  assert.deepEqual(await native.getAutomationStatus(), {
    paused: true,
    revision: 7,
  });
  assert.deepEqual(await native.setAutomationPaused(true), {
    paused: true,
    revision: 7,
  });
  await assert.rejects(native.setAutomationPaused(false), /native unavailable/);
  assert.equal(calls[0][0], "get_automation_status");
  assert.deepEqual(calls[1], ["set_automation_paused", { paused: true }]);
});

test("only explicit review commits include approval IDs in focused SQL mutations", async () => {
  const calls = [];
  const diff = load("src/lib/libraryChanges.ts");
  const api = load("src/lib/tauri/tags.ts", {
    "@/lib/libraryChanges": diff,
    "@tauri-apps/api/core": {
      invoke: async (command, args) => {
        calls.push([command, args]);
      },
    },
  });
  const index = {
    version: 1,
    wallpapers: [{ id: "x", needsReview: false }],
    tags: [],
    tagAssignments: [],
  };
  await api.applyLibraryChanges(index, index);
  await api.applyLibraryChanges(index, index, ["x"]);
  assert.deepEqual(calls[0], [
    "mutate_library",
    { changes: [], reviewedIds: [] },
  ]);
  assert.deepEqual(calls[1], [
    "mutate_library",
    { changes: [], reviewedIds: ["x"] },
  ]);
});
test("entity diff sends only edited rows and retains nulls and deletion preconditions", () => {
  const { diffLibrary } = load("src/lib/libraryChanges.ts");
  const before = {
    wallpapers: [
      { id: "a", rating: 3 },
      { id: "b", rating: 5 },
    ],
    tags: [],
    tagAssignments: [],
  };
  const after = { ...before, wallpapers: [{ id: "a", rating: null }] };
  assert.deepEqual(diffLibrary(before, after), [
    {
      entity: "wallpaper",
      id: "a",
      before: before.wallpapers[0],
      after: after.wallpapers[0],
    },
    { entity: "wallpaper", id: "b", before: before.wallpapers[1], after: null },
  ]);
});

test("detail presentation tolerates absent/malformed variants and dates", () => {
  const { detailVariants, formatMediaDate, mediaDateTime } = load(
    "src/lib/mediaPresentation.ts",
  );
  for (const variants of [
    undefined,
    null,
    [],
    [null, {}, { id: "broken" }],
    "invalid",
  ]) {
    const view = detailVariants({ variants, mainImageUrl: "original.png" });
    assert.equal(view.length, 1);
    assert.equal(view[0].label, "Original");
  }
  for (const value of [null, undefined, "", "Unknown", "garbage"]) {
    assert.equal(formatMediaDate(value), "\u2014");
    assert.equal(mediaDateTime(value), 0);
  }
  assert.notEqual(formatMediaDate("2025-02-03"), "\u2014");
});

test("Safe Mode hides sensitive assignments, counts and fallback labels without changing storage", () => {
  const { visibleIndex } = load("src/lib/contentSafety.ts");
  const data = {
    version: 1,
    wallpapers: [
      { id: "a", tags: [] },
      { id: "b", tags: [] },
      { id: "c", tags: [" Sensitive "] },
    ],
    tags: [{ id: "t", name: "restricted", isSensitive: true }],
    tagAssignments: [{ wallpaperId: "a", tagId: "t" }],
  };
  const safe = visibleIndex(data, true);
  assert.deepEqual(
    safe.wallpapers.map((w) => w.id),
    ["b"],
  );
  assert.equal(safe.tags.length + safe.tagAssignments.length, 0);
  assert.equal(visibleIndex(data, false).wallpapers.length, 3);
});
test("unrated images never satisfy a numeric filter", () => {
  const { wallpaperMatchesFilter } = load(
    "src/features/gallery/queryFilters.ts",
  );
  const q = { type: "rating", operator: "<", value: "4" };
  assert.equal(wallpaperMatchesFilter({ id: "x" }, q, {}), false);
  assert.equal(wallpaperMatchesFilter({ id: "x", rating: 3 }, q, {}), true);
});
test("large galleries keep a bounded window and preserve scrolling height", () => {
  const { gridWindow } = load("src/features/gallery/gridWindow.ts");
  const top = gridWindow(5000, 990, 0, 650);
  const mid = gridWindow(5000, 990, 300000, 650);
  assert.ok(mid.start > top.end && mid.end - mid.start < 50);
  assert.equal(top.columns, 3);
  assert.ok(mid.top > 0 && mid.bottom > 0);
});
test("date-only imports keep their local calendar date", () => {
  const { formatMediaDate } = load("src/lib/mediaPresentation.ts");
  assert.equal(formatMediaDate("2026-01-01"), "January 1, 2026");
});
test("preview only exposes its thumbnail cache and has no live JSON import", () => {
  const conf = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8"));
  assert.equal(conf.identifier, "app.swm.publicpreview");
  assert.deepEqual(conf.app.security.assetProtocol.scope, [
    "$APPDATA/.thumbnails/*.png",
  ]);
  assert.doesNotMatch(
    fs.readFileSync("src-tauri/src/db.rs", "utf8"),
    /migrate_legacy/,
  );
});

const { inboxKey, isControl, isMediaControl } = load(
  "src/features/queue/inboxKeys.ts",
);
const enter = { key: "Enter" };
test("native video and audio keys never approve, rate or remove Inbox media", () => {
  const previous = global.Element;
  global.Element = class {
    constructor(tag) {
      this.tag = tag;
    }
    closest(selector) {
      return selector.split(", ").includes(this.tag + "[controls]")
        ? this
        : null;
    }
  };
  try {
    for (const tag of ["video", "audio"]) {
      const target = new Element(tag);
      assert.equal(isMediaControl(target), true);
      for (const key of ["Enter", "Delete", "Backspace", "1", " "]) {
        assert.equal(
          inboxKey({ key }, "inbox", isControl(target), false),
          undefined,
        );
      }
    }
  } finally {
    if (previous === undefined) delete global.Element;
    else global.Element = previous;
  }
});

test("focused Cancel, tag buttons and links keep native keyboard activation", () => {
  class Control {
    constructor(tag) {
      this.tag = tag;
    }
    closest(selector) {
      return selector.split(", ").includes(this.tag) ? this : null;
    }
  }
  const previous = global.Element;
  global.Element = Control;
  try {
    for (const [scope, tag] of [
      ["dialog", "button"],
      ["inbox", "button"],
      ["inbox", "a"],
      ["inbox", "select"],
    ]) {
      assert.equal(
        inboxKey(enter, scope, isControl(new Control(tag)), false),
        undefined,
      );
    }
  } finally {
    if (previous === undefined) delete global.Element;
    else global.Element = previous;
  }
});

test("approval and removal shortcuts are scoped to the active surface", () => {
  assert.equal(inboxKey(enter, "inbox", false, false), "approve");
  assert.equal(inboxKey(enter, "outside", false, false), undefined);
  assert.equal(inboxKey({ key: "Delete" }, "inbox", false, false), "ask");
  assert.equal(inboxKey(enter, "dialog", false, false), "confirm");
  assert.equal(inboxKey({ key: "Escape" }, "dialog", true, false), "cancel");
  assert.equal(inboxKey({ key: "Delete" }, "dialog", false, false), undefined);
});

test("pending, handled, modified, composing and repeated events never resubmit", () => {
  for (const scope of ["inbox", "dialog"]) {
    assert.equal(inboxKey(enter, scope, false, true), undefined);
    for (const flag of [
      "defaultPrevented",
      "repeat",
      "ctrlKey",
      "shiftKey",
      "altKey",
      "metaKey",
      "isComposing",
    ]) {
      assert.equal(
        inboxKey({ ...enter, [flag]: true }, scope, false, false),
        undefined,
      );
    }
  }
});

const { buildCollections, visibleChapter } = load(
  "src/features/gallery/collections.ts",
);
const { visibleIndex } = load("src/lib/contentSafety.ts");
function chapterData(category = "artist") {
  return {
    wallpapers: ["a", "b"].map((id) => ({
      id,
      title: id,
      tags: [],
      mainImageUrl: id + ".jpg",
      variants: [],
    })),
    tags: [
      { id: "series", name: "Coast", category: { type: category } },
      {
        id: "restricted",
        name: "Restricted",
        isSensitive: true,
        category: { type: "descriptory" },
      },
    ],
    tagAssignments: [
      ...["a", "b"].map((wallpaperId) => ({
        wallpaperId,
        tagId: "series",
        sourceChapter: "one",
        subDistributionType: "none",
      })),
      { wallpaperId: "a", tagId: "restricted" },
    ],
  };
}
const page = (wallpaperId) => ({
  tagId: "series",
  chapterId: "one",
  wallpaperId,
});
test("Inbox assignments form collections for artists and every supported tag category", () => {
  for (const kind of ["artist", "fictionalCharacter", "descriptory"]) {
    const data = chapterData(kind);
    assert.equal(buildCollections(data)[0].totalPages, 2);
    data.tagAssignments[0].sourceChapter = " ";
    assert.equal(buildCollections(data)[0].totalPages, 1);
  }
});
test("locking a mixed chapter closes a restricted page and reindexes the ordinary page by identity", () => {
  const data = chapterData();
  const open = buildCollections(visibleIndex(data, false));
  const locked = buildCollections(visibleIndex(data, true));
  assert.equal(visibleChapter(open, page("a")).index, 0);
  assert.equal(visibleChapter(open, page("b")).index, 1);
  assert.equal(visibleChapter(locked, page("a")), null);
  const reader = visibleChapter(locked, page("b"));
  assert.equal(reader.index, 0);
  assert.deepEqual(
    reader.pages.map((p) => p.wallpaper.mainImageUrl),
    ["b.jpg"],
  );
});
test("a missing owner, missing chapter or empty visible collection closes the reader", () => {
  const data = chapterData();
  assert.equal(visibleChapter(buildCollections(data), page("absent")), null);
  assert.equal(
    visibleChapter(buildCollections(data), { ...page("a"), chapterId: "gone" }),
    null,
  );
  data.tagAssignments.push({ wallpaperId: "b", tagId: "restricted" });
  assert.equal(
    visibleChapter(buildCollections(visibleIndex(data, true)), page("b")),
    null,
  );
});

const { createSafetyController } = load("src/lib/safeMode.ts");
function safetyHarness(timeout) {
  const calls = [],
    phases = [];
  const controller = createSafetyController(
    (enabled, expected) =>
      new Promise((resolve, reject) =>
        calls.push({ enabled, expected, resolve, reject }),
      ),
    (phase) => phases.push(phase),
    timeout,
  );
  return { controller, calls, phases };
}
const check = (enabled, revision) => ({ id: 1, safety: { enabled, revision } });
const flush = () => new Promise((resolve) => setImmediate(resolve));
async function lockedSession() {
  const session = safetyHarness();
  session.controller.lock();
  assert.equal(session.controller.permits(check(true, 1)), false);
  session.calls[0].resolve(check(true, 1).safety);
  await flush();
  assert.equal(session.controller.permits(check(true, 1)), true);
  return session;
}
test("failed unlock keeps visibility restricted and withdraws rotation confirmation", async () => {
  const { controller, calls, phases } = await lockedSession();
  controller.unlock();
  controller.unlock();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].expected, 1);
  assert.equal(controller.permits(check(true, 1)), false);
  calls[1].reject(new Error("IPC unavailable"));
  await flush();
  assert.deepEqual(phases, ["locking", "locked", "unlocking", "failed"]);
  assert.equal(controller.permits(check(false, 2)), false);
  controller.unlock();
  assert.equal(calls.length, 2);
});
test("failed re-lock cannot authorize the previous unlocked revision and retry needs a fresh receipt", async () => {
  const { controller, calls, phases } = await lockedSession();
  controller.unlock();
  calls[1].resolve(check(false, 2).safety);
  await flush();
  assert.equal(controller.permits(check(false, 2)), true);
  controller.lock();
  assert.equal(controller.permits(check(false, 2)), false);
  calls[2].reject(new Error("lost response"));
  await flush();
  assert.equal(phases.at(-1), "failed");
  assert.equal(controller.permits(check(false, 2)), false);
  controller.lock();
  calls[3].resolve(check(true, 3).safety);
  await flush();
  assert.equal(controller.permits(check(true, 3)), true);
  assert.equal(controller.permits(check(false, 3)), false);
  assert.equal(controller.permits(check(true, 1)), false);
});
const trayLock = (revision, prompt = false) => ({
  safety: check(true, revision).safety,
  prompt,
});

test("native tray lock preempts an in-flight unlock without another lock IPC", async () => {
  const { controller, calls, phases } = await lockedSession();
  assert.equal(controller.tray(trayLock(2, true)), true);
  controller.unlock();
  assert.equal(calls[1].expected, 2);
  assert.equal(controller.tray(trayLock(4)), false);
  calls[1].resolve(check(false, 3).safety);
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(phases.at(-1), "locked");
  assert.ok(!phases.includes("unlocked"));
  assert.equal(controller.permits(check(true, 4)), true);
  assert.equal(controller.tray(trayLock(3, true)), false);
  assert.equal(controller.permits(check(true, 4)), true);
});

test("a tray action on an unlocked session never opens the password prompt", async () => {
  const { controller, calls, phases } = await lockedSession();
  controller.unlock();
  calls[1].resolve(check(false, 2).safety);
  await flush();
  assert.equal(controller.tray(trayLock(3)), false);
  assert.equal(phases.at(-1), "locked");
  assert.equal(controller.permits(check(false, 2)), false);
  assert.equal(controller.tray(null), false);
  assert.equal(phases.at(-1), "failed");
  assert.equal(controller.permits(check(true, 3)), false);
});

test("a timed-out older lock executing after retry and unlock reconciles by revision", async () => {
  for (const lateUnlockReply of [false, true]) {
    const { controller, calls, phases } = safetyHarness(10);
    controller.lock();
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(phases.at(-1), "failed");
    controller.lock();
    calls[1].resolve(check(true, 1).safety);
    await flush();
    controller.unlock();
    if (!lateUnlockReply) {
      calls[2].resolve(check(false, 2).safety);
      await flush();
      assert.equal(phases.at(-1), "unlocked");
    }
    calls[0].resolve(check(true, 3).safety);
    await flush();
    if (lateUnlockReply) calls[2].resolve(check(false, 2).safety);
    await flush();
    assert.equal(phases.at(-1), "locked");
    assert.equal(controller.permits(check(true, 3)), true);
    assert.equal(controller.permits(check(false, 2)), false);
  }
});

test("focus readback recovers a missed native lock and cannot grant an unlock", async () => {
  const { controller, calls, phases } = await lockedSession();
  controller.unlock();
  calls[1].resolve(check(false, 2).safety);
  await flush();
  controller.refresh(async () => check(true, 3).safety);
  await flush();
  assert.equal(phases.at(-1), "locked");
  assert.equal(controller.permits(check(true, 3)), true);
  controller.refresh(async () => check(false, 4).safety);
  await flush();
  assert.equal(phases.at(-1), "failed");
  assert.equal(controller.permits(check(false, 4)), false);
});

test("a newer tray result defeats stale reads and a failed status read restricts visibility", async () => {
  const { controller, phases } = await lockedSession();
  let stale;
  controller.refresh(
    () =>
      new Promise((resolve) => {
        stale = resolve;
      }),
  );
  controller.tray(trayLock(3));
  stale(check(false, 2).safety);
  await flush();
  assert.equal(controller.permits(check(true, 3)), true);
  controller.refresh(async () => {
    throw new Error("offline");
  });
  await flush();
  assert.equal(phases.at(-1), "failed");
  assert.equal(controller.permits(check(true, 3)), false);
});

test("wrong state, obsolete receipts and newer native revisions fail closed", async () => {
  for (const invalid of [check(true, 2), check(false, 1)]) {
    const { controller, calls, phases } = await lockedSession();
    controller.unlock();
    calls[1].resolve(invalid.safety);
    await flush();
    assert.equal(phases.at(-1), "failed");
    assert.equal(controller.permits(invalid), false);
  }
  const { controller, phases } = await lockedSession();
  assert.equal(controller.permits(check(false, 2)), false);
  assert.equal(phases.at(-1), "failed");
});
test("timeout invalidates late acknowledgements", async () => {
  const { controller, calls, phases } = safetyHarness(5);
  controller.lock();
  await new Promise((resolve) => setTimeout(resolve, 20));
  calls[0].resolve(check(true, 1).safety);
  await flush();
  assert.equal(phases.at(-1), "failed");
  assert.equal(controller.permits(check(true, 1)), false);
});
