export interface SafetyStatus {
  enabled: boolean;
  revision: number;
}

export interface TrayLock {
  safety: SafetyStatus;
  prompt: boolean;
}

export type SafetyPhase =
  "locking" | "unlocking" | "locked" | "unlocked" | "failed";
export interface RotationCheck {
  id: number;
  safety: SafetyStatus;
}

/** A transition immediately withdraws permission for new rotation checks.
 * React renders a restricted projection until Rust acknowledges the request.
 */
export function createSafetyController(
  request: (enabled: boolean, expected: number | null) => Promise<SafetyStatus>,
  publish: (phase: SafetyPhase) => void,
  timeoutMs = 5000,
) {
  let confirmed: SafetyStatus | undefined;
  let sequence = 0;
  let latestRevision = -1;
  let pending: "lock" | "unlock" | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function invalidate() {
    sequence++;
    clearTimeout(timer);
    confirmed = undefined;
    pending = undefined;
  }

  function failClosed() {
    invalidate();
    publish("failed");
  }

  function accept(state: SafetyStatus) {
    invalidate();
    confirmed = state;
    latestRevision = state.revision;
    publish(state.enabled ? "locked" : "unlocked");
  }

  // A delayed lock may have executed after a successful retry and unlock.
  // Only an explicit, current unlock response can ever reveal media.
  function newerLock(state: SafetyStatus) {
    return (
      state.enabled === true &&
      Number.isSafeInteger(state.revision) &&
      state.revision > latestRevision
    );
  }

  function transition(enabled: boolean) {
    if (enabled && pending === "lock") return;
    if (!enabled && !confirmed?.enabled) return;
    const expected = enabled ? null : confirmed!.revision;
    invalidate();
    pending = enabled ? "lock" : "unlock";
    const token = sequence;
    publish(enabled ? "locking" : "unlocking");
    function fail() {
      if (sequence !== token) return;
      failClosed();
    }
    timer = setTimeout(fail, timeoutMs);
    void request(enabled, expected)
      .then((state) => {
        if (sequence !== token) {
          if (
            enabled &&
            (confirmed || pending === "unlock") &&
            newerLock(state)
          )
            accept(state);
          return;
        }
        if (
          state.enabled !== enabled ||
          !Number.isSafeInteger(state.revision) ||
          state.revision <= latestRevision
        ) {
          fail();
          return;
        }
        accept(state);
      })
      .catch(fail);
  }

  return {
    lock: () => transition(true),
    unlock: () => transition(false),
    tray(event: TrayLock | null) {
      if (
        !event?.safety ||
        event.safety.enabled !== true ||
        !Number.isSafeInteger(event.safety.revision)
      ) {
        failClosed();
        return false;
      }
      const { safety, prompt } = event;
      if (safety.revision < latestRevision) return false;
      // A focus read can see the same native revision before the event.
      const openPassword = prompt && confirmed?.enabled === true;
      if (newerLock(safety)) accept(safety);
      return openPassword;
    },
    // Reconcile a missed notification on restore without polling. A read
    // cannot replace a password-authorized unlock or override a newer request.
    refresh(read: () => Promise<SafetyStatus>) {
      if (!confirmed) return;
      const token = ++sequence;
      clearTimeout(timer);
      function fail() {
        if (token === sequence) failClosed();
      }
      timer = setTimeout(fail, timeoutMs);
      void read()
        .then((state) => {
          if (token !== sequence) return;
          clearTimeout(timer);
          if (newerLock(state)) accept(state);
          else if (
            state.revision !== latestRevision ||
            state.enabled !== confirmed?.enabled
          )
            fail();
        })
        .catch(fail);
    },
    permits(check: RotationCheck) {
      if (confirmed && check.safety.revision > confirmed.revision) {
        failClosed();
      }
      return (
        !!confirmed &&
        confirmed.revision === check.safety.revision &&
        confirmed.enabled === check.safety.enabled
      );
    },
    invalidate,
  };
}
