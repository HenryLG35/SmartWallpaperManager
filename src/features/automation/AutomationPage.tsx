import { useEffect, useState } from "react";
import {
  loadAutomationRules,
  saveAutomationRules,
  type AutomationRulePayload as Rule,
} from "@/lib/tauri/desktop";
import { useDashboardState } from "@/hooks/useDashboardState";

function summary(trigger: Rule["trigger"]) {
  switch (trigger.type) {
    case "ProcessRunning":
      return "While running · " + trigger.process_name;
    case "TimeRange":
      return "Hours " + trigger.start_hour + " through " + trigger.end_hour;
    case "Interval":
      return "Every " + trigger.minutes + " minutes";
    case "Daily":
      return (
        "Daily at " +
        Math.floor(trigger.minute / 60) +
        ":" +
        String(trigger.minute % 60).padStart(2, "0")
      );
  }
}

export function AutomationPage() {
  const { enginePaused, toggleEngine } = useDashboardState();
  const [rules, setRules] = useState<Rule[]>([]);
  const [mode, setMode] = useState("Interval");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void loadAutomationRules()
      .then((items) => {
        setRules(items);
        setReady(true);
      })
      .catch((e) => setError(String(e)));
  }, []);

  async function save(next: Rule[]) {
    setSaving(true);
    try {
      await saveAutomationRules(next);
      setRules(next);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  const input =
    "rounded border border-slate-700 bg-surface-container-low px-3 py-2";

  return (
    <div className="mx-auto max-w-4xl space-y-5 text-sm">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Wallpaper rotation</h1>
        <button className={input} onClick={toggleEngine}>
          {enginePaused ? "Resume" : "Pause"} rotation
        </button>
      </div>
      <p className="text-slate-400">
        The background worker checks enabled rules once a minute. Intervals
        align to the local clock. Matching rules combine their tags across
        displays. Exclusions take priority.
      </p>
      {error && (
        <p role="alert" className="text-red-300">
          {error}
        </p>
      )}
      {!ready && !error && <p>Loading rules…</p>}
      <fieldset disabled={!ready || saving} className="space-y-4">
        {rules.map((rule) => (
          <div
            key={rule.id}
            className="flex items-center gap-4 rounded-xl bg-surface-container p-4"
          >
            <div className="min-w-0 flex-1 break-words">
              <strong>{summary(rule.trigger)}</strong>
              <p className="text-xs text-slate-400">
                Include{" "}
                {rule.action.included.join(", ") || "all approved images"} ·
                Exclude {rule.action.excluded.join(", ") || "none"}
              </p>
            </div>
            <button
              className="text-primary"
              onClick={() =>
                void save(
                  rules.map((r) =>
                    r === rule ? { ...r, enabled: !r.enabled } : r,
                  ),
                )
              }
            >
              {rule.enabled ? "Disable" : "Enable"}
            </button>
            <button onClick={() => void save(rules.filter((r) => r !== rule))}>
              Remove
            </button>
          </div>
        ))}
        <form
          className="space-y-4 rounded-xl border border-slate-800 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const field = (name: string) => String(data.get(name) ?? "").trim();
            const tags = (key: string) =>
              field(key)
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
            const [hour, minute] = field("time").split(":").map(Number);
            const trigger: Rule["trigger"] =
              mode === "Interval"
                ? { type: "Interval", minutes: Number(field("interval")) }
                : mode === "Daily"
                  ? { type: "Daily", minute: hour * 60 + minute }
                  : mode === "TimeRange"
                    ? {
                        type: "TimeRange",
                        start_hour: Number(field("start")),
                        end_hour: Number(field("end")),
                      }
                    : {
                        type: "ProcessRunning",
                        process_name: field("process"),
                      };
            void save([
              ...rules,
              {
                id: crypto.randomUUID(),
                enabled: false,
                trigger,
                action: {
                  type: "SetTags",
                  included: tags("include"),
                  excluded: tags("exclude"),
                },
              },
            ]);
          }}
        >
          <h2 className="font-semibold">New rule</h2>
          <div className="flex flex-wrap items-center gap-3">
            <select
              className={input}
              aria-label="Trigger"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="Interval">Interval</option>
              <option value="Daily">Daily</option>
              <option value="TimeRange">Hour range</option>
              <option value="ProcessRunning">Running application</option>
            </select>
            {mode === "Interval" && (
              <select className={input} name="interval" aria-label="Interval">
                {[5, 15, 30, 60, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            )}
            {mode === "Daily" && (
              <input
                className={input}
                name="time"
                type="time"
                required
                aria-label="Time"
              />
            )}
            {mode === "TimeRange" &&
              ["start", "end"].map((name) => (
                <label key={name}>
                  {name}{" "}
                  <input
                    className={input}
                    type="number"
                    min="0"
                    max="23"
                    name={name}
                    required
                  />
                </label>
              ))}
            {mode === "ProcessRunning" && (
              <input
                className={input}
                name="process"
                required
                placeholder="Application name"
              />
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <input
              className={input}
              name="include"
              placeholder="Include tags, comma separated"
            />
            <input
              className={input}
              name="exclude"
              placeholder="Exclude tags, comma separated"
            />
          </div>
          <button className="rounded bg-primary-container px-4 py-2 text-white">
            Save disabled rule
          </button>
          <p className="text-xs text-slate-400">
            Enabling a rule can change your desktop. Saved rules resume on
            launch. Pause applies to this session.
          </p>
        </form>
      </fieldset>
    </div>
  );
}
