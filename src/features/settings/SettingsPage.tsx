import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import {
  THEATER_OVERLAY_OPTIONS,
  useDashboardState,
  type TheaterOverlayFilter,
} from "@/hooks/useDashboardState";

type TabId = "general" | "security";

interface Tab {
  id: TabId;
  label: string;
  icon: string;
}

const TABS: Tab[] = [
  { id: "general", label: "General", icon: "tune" },
  { id: "security", label: "Security & Privacy", icon: "lock" },
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-bold tracking-widest text-slate-500 uppercase mb-3">
      {children}
    </p>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-surface-container-lowest border border-slate-800 rounded divide-y divide-slate-800">
      {children}
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      {children}
    </div>
  );
}

function RowLabel({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <p className="text-sm text-on-surface">{title}</p>
      {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      onClick={onChange}
      role="switch"
      aria-checked={checked}
      className={`relative w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none ${
        checked ? "bg-primary-container" : "bg-slate-700"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function GeneralTab() {
  const {
    hwAccelEffectsEnabled,
    toggleHwAccelEffects,
    theaterOverlayFilter,
    setTheaterOverlayFilter,
    startHiddenOnBoot,
    toggleStartHiddenOnBoot,
  } = useDashboardState();

  return (
    <div className="space-y-7">
      <div>
        <SectionLabel>Application Behavior</SectionLabel>
        <Card>
          <Row>
            <RowLabel
              title="Launch Smart Wallpaper Manager on Windows Startup"
              sub="Registers with the OS. Boot launches go straight to the tray (--minimized)."
            />
            <Toggle
              checked={startHiddenOnBoot}
              onChange={toggleStartHiddenOnBoot}
            />
          </Row>
        </Card>
      </div>

      <div>
        <SectionLabel>Rendering & Performance</SectionLabel>
        <Card>
          <Row>
            <RowLabel
              title="Enable Hardware-Accelerated Effects"
              sub="CSS parallax depth and Theater Mode shader overlays (no WebGL)."
            />
            <Toggle
              checked={hwAccelEffectsEnabled}
              onChange={toggleHwAccelEffects}
            />
          </Row>
          <Row>
            <RowLabel
              title="Theater Overlay Filter"
              sub="Applied over Theater Mode when hardware effects are on."
            />
            <select
              value={theaterOverlayFilter}
              disabled={!hwAccelEffectsEnabled}
              onChange={(e) =>
                setTheaterOverlayFilter(e.target.value as TheaterOverlayFilter)
              }
              className="bg-surface-container border border-slate-800 text-on-surface text-sm rounded px-3 py-1.5 focus:outline-none focus:border-primary-container transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            >
              {THEATER_OVERLAY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Row>
        </Card>
      </div>
    </div>
  );
}

function SecurityTab() {
  const {
    isSafeModeEnabled,
    safetyPhase,
    trayStatus,
    toggleSafeMode,
    hasSafeModePassword,
    setSafeModePassword,
    attemptDisableSafeMode,
  } = useDashboardState();

  const [newPassword, setNewPassword] = useState("");
  const [unlockPassword, setUnlockPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const confirmed = safetyPhase === "locked" || safetyPhase === "unlocked";
  function handleSetPassword() {
    setError(null);
    if (!setSafeModePassword(newPassword)) {
      setError("Password must be at least 4 characters.");
      return;
    }
    setNewPassword("");
  }

  function handleUnlock() {
    setError(null);
    if (!attemptDisableSafeMode(unlockPassword)) {
      setError("Incorrect master password.");
      return;
    }
    setUnlockPassword("");
  }

  return (
    <div className="space-y-8">
      <div>
        <SectionLabel>Safe Mode</SectionLabel>
        <Card>
          <Row>
            <RowLabel
              title={
                !confirmed
                  ? "Awaiting native confirmation"
                  : isSafeModeEnabled
                    ? "Safe Mode is ON"
                    : "Safe Mode is OFF"
              }
              sub={
                isSafeModeEnabled
                  ? "Media tagged sensitive is hidden from the gallery, collections, triage queue and search."
                  : "All media is visible, including anything tagged sensitive."
              }
            />
            <span
              className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${
                isSafeModeEnabled
                  ? "bg-amber-950/40 text-amber-400 ring-1 ring-amber-800/50"
                  : "bg-slate-800 text-slate-400"
              }`}
            >
              {!confirmed
                ? safetyPhase === "failed"
                  ? "Unconfirmed"
                  : "Pending"
                : isSafeModeEnabled
                  ? "Locked"
                  : "Unlocked"}
            </span>
          </Row>

          {!isSafeModeEnabled && (
            <Row>
              <RowLabel
                title="Re-enable Safe Mode"
                sub="No password required. Wait for native confirmation."
              />
              <button
                type="button"
                onClick={toggleSafeMode}
                className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-amber-700 hover:text-amber-400"
              >
                Lock now
              </button>
            </Row>
          )}
        </Card>
      </div>

      <div>
        <SectionLabel>Master Password</SectionLabel>
        <Card>
          {!confirmed ? (
            <p className="p-4 text-xs">Unlock requires a confirmed lock.</p>
          ) : trayStatus !== "ready" ? (
            <p className="p-4 text-xs">
              Unlock requires a connection to tray notifications.
            </p>
          ) : !hasSafeModePassword ? (
            <div className="px-4 py-3">
              <RowLabel
                title="Set a master password"
                sub="Required before Safe Mode can be switched off."
              />
              <div className="mt-3 flex gap-2">
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSetPassword()}
                  placeholder="Minimum 4 characters"
                  autoComplete="new-password"
                  className="flex-1 rounded border border-slate-700 bg-surface-container px-3 py-1.5 text-sm text-on-surface placeholder:text-slate-600 focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSetPassword}
                  disabled={newPassword.trim().length === 0}
                  className="rounded bg-primary-container px-3 py-1.5 text-xs font-semibold text-primary transition-opacity disabled:opacity-40"
                >
                  Set password
                </button>
              </div>
            </div>
          ) : isSafeModeEnabled ? (
            <div className="px-4 py-3">
              <RowLabel
                title="Unlock to disable Safe Mode"
                sub="Enter your master password to reveal sensitive media."
              />
              <div className="mt-3 flex gap-2">
                <input
                  type="password"
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
                  placeholder="Master password"
                  autoComplete="current-password"
                  className="flex-1 rounded border border-slate-700 bg-surface-container px-3 py-1.5 text-sm text-on-surface placeholder:text-slate-600 focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleUnlock}
                  disabled={unlockPassword.length === 0}
                  className="rounded bg-primary-container px-3 py-1.5 text-xs font-semibold text-primary transition-opacity disabled:opacity-40"
                >
                  Unlock
                </button>
              </div>
            </div>
          ) : (
            <Row>
              <RowLabel
                title="Master password is set"
                sub="Safe Mode is currently unlocked for this session."
              />
              <Icon
                name="verified"
                className="text-[18px] text-emerald-500/80"
              />
            </Row>
          )}

          {error && (
            <div className="px-4 py-2">
              <p className="flex items-center gap-1.5 text-[11px] text-red-400">
                <Icon name="error" className="text-[14px]" />
                {error}
              </p>
            </div>
          )}
        </Card>
      </div>

      <div>
        <SectionLabel>Scope</SectionLabel>
        <div className="rounded border border-amber-900/40 bg-amber-950/20 px-4 py-3">
          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-amber-300/90">
            <Icon name="warning" className="mt-0.5 shrink-0 text-[14px]" />
            <span>
              Safe Mode hides sensitive items and blocks you from setting them
              manually, while automatic rotation always excludes them. The
              session password only locks the interface, so thumbnails, active
              desktop copies and the local <code>.key</code> file remain on
              disk.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const [activeTab, setActiveTab] = useState<TabId>("general");

  return (
    <div className="max-w-3xl">
      <div className="mb-8">
        <h1 className="text-xl font-bold text-white tracking-tight">
          Settings
        </h1>
        <p className="text-slate-500 text-sm mt-1">
          Configure your Smart Wallpaper Manager preferences.
        </p>
      </div>

      <div className="flex gap-1 border-b border-slate-800 mb-8">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
              activeTab === tab.id
                ? "border-primary-container text-primary"
                : "border-transparent text-slate-500 hover:text-on-surface"
            }`}
          >
            <Icon name={tab.icon} className="text-[18px]" />
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "general" && <GeneralTab />}
      {activeTab === "security" && <SecurityTab />}
    </div>
  );
}
