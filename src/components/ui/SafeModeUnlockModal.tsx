/**
 * Password gate opened from the system tray (`tray-safe-mode`).
 * The password gates the request. Rust confirms the transition.
 */
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useDashboardState } from "@/hooks/useDashboardState";

interface SafeModeUnlockModalProps {
  onClose: () => void;
}

export function SafeModeUnlockModal({ onClose }: SafeModeUnlockModalProps) {
  const {
    isSafeModeEnabled,
    hasSafeModePassword,
    setSafeModePassword,
    attemptDisableSafeMode,
    toggleSafeMode,
  } = useDashboardState();

  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSetPassword() {
    setError(null);
    if (!setSafeModePassword(password)) {
      setError("Password must be at least 4 characters.");
      return;
    }
    setPassword("");
  }

  function handleUnlock() {
    setError(null);
    if (!attemptDisableSafeMode(password)) {
      setError(
        hasSafeModePassword
          ? "Incorrect master password."
          : "Set a master password before disabling Safe Mode.",
      );
      return;
    }
    onClose();
  }

  function handleLockNow() {
    toggleSafeMode();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safe-mode-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-surface-container-lowest p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-amber-400">
              <Icon name="lock" className="text-[16px]" />
              Safe Mode
            </p>
            <h2
              id="safe-mode-modal-title"
              className="mt-1 text-base font-bold text-on-surface"
            >
              {isSafeModeEnabled ? "Unlock Safe Mode" : "Safe Mode is off"}
            </h2>
            <p className="mt-1 text-[12px] text-slate-500">
              {isSafeModeEnabled
                ? "Enter the session password to reveal sensitive media. Automatic rotation always excludes it."
                : "Re-enable at any time — no password required to lock."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:text-white"
            aria-label="Close"
          >
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>

        {!isSafeModeEnabled ? (
          <button
            type="button"
            onClick={handleLockNow}
            className="w-full rounded-md bg-amber-700/80 px-3 py-2 text-xs font-bold uppercase tracking-widest text-white hover:bg-amber-600"
          >
            Lock now
          </button>
        ) : !hasSafeModePassword ? (
          <div className="space-y-3">
            <p className="text-[12px] text-slate-400">
              Set a master password for this session, then unlock.
            </p>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSetPassword()}
              placeholder="Minimum 4 characters"
              autoComplete="new-password"
              autoFocus
              className="w-full rounded border border-slate-700 bg-surface-container px-3 py-2 text-sm text-on-surface placeholder:text-slate-600 focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSetPassword}
              disabled={password.trim().length === 0}
              className="w-full rounded-md bg-primary-container px-3 py-2 text-xs font-bold uppercase tracking-widest text-white disabled:opacity-40"
            >
              Set password
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
              placeholder="Master password"
              autoComplete="current-password"
              autoFocus
              className="w-full rounded border border-slate-700 bg-surface-container px-3 py-2 text-sm text-on-surface placeholder:text-slate-600 focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={handleUnlock}
              disabled={password.length === 0}
              className="w-full rounded-md bg-primary-container px-3 py-2 text-xs font-bold uppercase tracking-widest text-white disabled:opacity-40"
            >
              Unlock
            </button>
          </div>
        )}

        {error && (
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-red-400">
            <Icon name="error" className="text-[14px]" />
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
