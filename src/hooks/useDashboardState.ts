import {
  createSafetyController,
  type RotationCheck,
  type SafetyPhase,
  type TrayLock,
} from "@/lib/safeMode";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  getAutomationStatus,
  setAutomationPaused,
  type AutomationStatus,
} from "@/lib/tauri/automation";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from "react";
import {
  getSafeModeState,
  setSafeModeState,
  confirmRotationCheck,
  enableAutostart,
  disableAutostart,
  isAutostartEnabled,
} from "@/lib/tauri/desktop";

export interface ConsoleLog {
  time: string;
  level: "INFO" | "WARN" | "SYNC" | "SYS";
  message: string;
}

function nowTime(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

const INITIAL_LOGS: ConsoleLog[] = [];

/** Theater Mode CSS overlay shaders (no WebGL / canvas). */
export type TheaterOverlayFilter = "none" | "crt" | "vhs" | "vignette";

export const THEATER_OVERLAY_OPTIONS: {
  value: TheaterOverlayFilter;
  label: string;
}[] = [
  { value: "none", label: "None" },
  { value: "crt", label: "CRT Scanlines" },
  { value: "vhs", label: "VHS Bleed" },
  { value: "vignette", label: "Vignette" },
];

interface DashboardStateValue {
  enginePaused: boolean;
  engineStatusError: string | null;
  logs: ConsoleLog[];
  pushLog: (level: ConsoleLog["level"], message: string) => void;
  toggleEngine: () => void;
  /** Conservative visibility flag. Use the phase for displayed status. */
  isSafeModeEnabled: boolean;
  safetyPhase: SafetyPhase;
  toggleSafeMode: () => void;
  trayStatus: "connecting" | "ready" | "unavailable";
  trayPrompt: boolean;
  closeTrayPrompt: () => void;
  /** True once a master password has been set this session. */
  hasSafeModePassword: boolean;
  setSafeModePassword: (password: string) => boolean;
  /** True accepts the password for an unlock request. Rust confirms separately. */
  attemptDisableSafeMode: (password: string) => boolean;
  /** GPU-friendly CSS effects (parallax + theater overlays). */
  hwAccelEffectsEnabled: boolean;
  toggleHwAccelEffects: () => void;
  theaterOverlayFilter: TheaterOverlayFilter;
  setTheaterOverlayFilter: (filter: TheaterOverlayFilter) => void;
  /* System Tray & Ghost Mode */
  startHiddenOnBoot: boolean;
  toggleStartHiddenOnBoot: () => void;
  /** Hide the main window while the worker runs. */
  isGhostMode: boolean;
  enterGhostMode: () => void;
  exitGhostMode: () => void;
}

const DashboardStateContext = createContext<DashboardStateValue | null>(null);

export function DashboardStateProvider({ children }: { children: ReactNode }) {
  const [trayStatus, setTrayStatus] =
    useState<DashboardStateValue["trayStatus"]>("connecting");
  const [trayPrompt, setTrayPrompt] = useState(false);
  const [rotationUnavailable, setRotationUnavailable] = useState(false);
  const [enginePaused, setEnginePaused] = useState(true);
  const [engineStatusError, setEngineStatusError] = useState<string | null>(
    "Reading native automation status...",
  );
  const engineRevision = useRef(-1);
  const engineRequest = useRef(false);
  const [logs, setLogs] = useState<ConsoleLog[]>(INITIAL_LOGS);
  const [safetyPhase, setSafetyPhase] = useState<SafetyPhase>("locking");
  const safety = useMemo(
    () => createSafetyController(setSafeModeState, setSafetyPhase),
    [],
  );
  const isSafeModeEnabled = safetyPhase !== "unlocked";
  const [hwAccelEffectsEnabled, setHwAccelEffectsEnabled] = useState(true);
  const [theaterOverlayFilter, setTheaterOverlayFilterState] =
    useState<TheaterOverlayFilter>("none");
  const [startHiddenOnBoot, setStartHiddenOnBoot] = useState(false);
  const [isGhostMode, setIsGhostMode] = useState(false);

  const pushLog = useCallback((level: ConsoleLog["level"], message: string) => {
    setLogs((prev) => [
      ...prev.slice(-199),
      { time: nowTime(), level, message },
    ]);
  }, []);

  useEffect(() => {
    void isAutostartEnabled()
      .then((on) => setStartHiddenOnBoot(on))
      .catch(() => {
        /* Keep autostart off if the plugin is unavailable. */
      });
  }, []);

  useEffect(() => {
    let active = true;
    let off: (() => void) | undefined;
    safety.lock();
    void listen<RotationCheck>("rotation-safety-check", ({ payload }) => {
      if (!active || !safety.permits(payload)) return;
      void confirmRotationCheck(payload.id, payload.safety.revision).catch(
        () => {
          if (active) pushLog("WARN", "Native rotation check expired.");
        },
      );
    })
      .then((stop) => {
        if (active) off = stop;
        else stop();
      })
      .catch(() => {
        if (active) setRotationUnavailable(true);
      });
    return () => {
      active = false;
      safety.invalidate();
      off?.();
    };
  }, [safety, pushLog]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let off: (() => void) | undefined;
    const refresh = () => {
      if (!document.hidden) safety.refresh(getSafeModeState);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    void listen<TrayLock | null>("tray-safe-mode", ({ payload }) => {
      if (active) setTrayPrompt(safety.tray(payload));
    })
      .then((stop) => {
        if (!active) return stop();
        off = stop;
        setTrayStatus("ready");
        refresh();
      })
      .catch(() => {
        if (active) {
          setTrayStatus("unavailable");
          safety.lock();
        }
      });
    return () => {
      active = false;
      off?.();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [safety]);

  // A tray lock may have overtaken an unlock response while focus changed.
  useEffect(() => {
    if (safetyPhase === "unlocked") safety.refresh(getSafeModeState);
  }, [safety, safetyPhase]);

  const applyEngineStatus = useCallback((status: AutomationStatus) => {
    if (status.revision < engineRevision.current) return;
    engineRevision.current = status.revision;
    setEnginePaused(status.paused);
    setEngineStatusError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        if (isTauri()) {
          const off = await listen<AutomationStatus>(
            "automation-status-changed",
            ({ payload }) => {
              if (!cancelled) applyEngineStatus(payload);
            },
          );
          if (cancelled) {
            off();
            return;
          }
          unlisten = off;
        }
        const status = await getAutomationStatus();
        if (!cancelled) applyEngineStatus(status);
      } catch (err) {
        if (!cancelled)
          setEngineStatusError(
            `Native automation status unavailable: ${String(err)}`,
          );
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [applyEngineStatus]);

  const toggleEngine = useCallback(() => {
    if (engineRequest.current) return;
    engineRequest.current = true;
    void (async () => {
      try {
        const current = await getAutomationStatus();
        const status = await setAutomationPaused(!current.paused);
        applyEngineStatus(status);
        pushLog(
          "SYS",
          status.paused
            ? "Native automation paused."
            : "Native automation resumed.",
        );
      } catch (err) {
        setEngineStatusError(
          `Native automation command failed: ${String(err)}`,
        );
        pushLog("WARN", `Native automation command failed: ${String(err)}`);
      } finally {
        engineRequest.current = false;
      }
    })();
  }, [applyEngineStatus, pushLog]);

  const toggleSafeMode = useCallback(() => {
    if (safetyPhase === "locked") {
      pushLog("INFO", "Unlock Safe Mode in Settings → Security & Privacy.");
    } else {
      safety.lock();
    }
  }, [pushLog, safety, safetyPhase]);

  // The password only gates the UI for this session. It never encrypts media.
  const [safeModePassword, setSafeModePasswordState] = useState<string | null>(
    null,
  );

  const setSafeModePassword = useCallback((password: string) => {
    const trimmed = password.trim();
    if (trimmed.length < 4) {
      setLogs((l) => [
        ...l.slice(-199),
        {
          time: nowTime(),
          level: "WARN",
          message: "Master password rejected — minimum 4 characters.",
        },
      ]);
      return false;
    }
    setSafeModePasswordState(trimmed);
    setLogs((l) => [
      ...l.slice(-199),
      {
        time: nowTime(),
        level: "SYS",
        message: "Safe Mode master password set for this session.",
      },
    ]);
    return true;
  }, []);

  const attemptDisableSafeMode = useCallback(
    (password: string) => {
      if (safeModePassword === null) {
        setLogs((l) => [
          ...l.slice(-199),
          {
            time: nowTime(),
            level: "WARN",
            message: "Set a master password before disabling Safe Mode.",
          },
        ]);
        return false;
      }
      if (password !== safeModePassword) {
        setLogs((l) => [
          ...l.slice(-199),
          {
            time: nowTime(),
            level: "WARN",
            message: "Safe Mode unlock failed — incorrect master password.",
          },
        ]);
        return false;
      }
      if (safetyPhase !== "locked" || trayStatus !== "ready") return false;
      safety.unlock();
      return true;
    },
    [safeModePassword, safetyPhase, safety, trayStatus],
  );

  const toggleHwAccelEffects = useCallback(() => {
    setHwAccelEffectsEnabled((prev) => {
      const next = !prev;
      setLogs((l) => [
        ...l.slice(-199),
        {
          time: nowTime(),
          level: "SYS",
          message: next
            ? "Hardware-accelerated effects enabled (parallax + theater shaders)."
            : "Hardware-accelerated effects disabled.",
        },
      ]);
      return next;
    });
  }, []);

  const setTheaterOverlayFilter = useCallback(
    (filter: TheaterOverlayFilter) => {
      setTheaterOverlayFilterState(filter);
      const label =
        THEATER_OVERLAY_OPTIONS.find((o) => o.value === filter)?.label ??
        filter;
      setLogs((l) => [
        ...l.slice(-199),
        {
          time: nowTime(),
          level: "SYS",
          message: `Theater overlay filter → ${label}.`,
        },
      ]);
    },
    [],
  );

  const toggleStartHiddenOnBoot = useCallback(() => {
    setStartHiddenOnBoot((prev) => {
      const next = !prev;
      void (next ? enableAutostart() : disableAutostart())
        .then(() => {
          setLogs((l) => [
            ...l.slice(-199),
            {
              time: nowTime(),
              level: "SYS",
              message: next
                ? "Launch on Windows startup enabled — boot opens in the tray (--minimized)."
                : "Launch on Windows startup disabled.",
            },
          ]);
        })
        .catch((err) => {
          setStartHiddenOnBoot(prev);
          setLogs((l) => [
            ...l.slice(-199),
            {
              time: nowTime(),
              level: "WARN",
              message: `Autostart update failed — ${String(err)}`,
            },
          ]);
        });
      return next;
    });
  }, []);

  const enterGhostMode = useCallback(() => {
    setIsGhostMode(true);
    setLogs((l) => [
      ...l.slice(-199),
      {
        time: nowTime(),
        level: "SYS",
        message:
          "Ghost Mode enabled — UI hidden; Wallpaper Manager running quietly in background.",
      },
    ]);
  }, []);

  const exitGhostMode = useCallback(() => {
    setIsGhostMode(false);
    setLogs((l) => [
      ...l.slice(-199),
      {
        time: nowTime(),
        level: "SYS",
        message: "Ghost Mode disabled — main window restored.",
      },
    ]);
  }, []);

  const value = useMemo<DashboardStateValue>(
    () => ({
      enginePaused,
      engineStatusError: rotationUnavailable
        ? "Rotation checks unavailable. Restart the preview to reconnect."
        : engineStatusError,
      logs,
      pushLog,
      toggleEngine,
      isSafeModeEnabled,
      safetyPhase,
      trayStatus,
      trayPrompt,
      closeTrayPrompt: () => setTrayPrompt(false),
      toggleSafeMode,
      hasSafeModePassword: safeModePassword !== null,
      setSafeModePassword,
      attemptDisableSafeMode,
      hwAccelEffectsEnabled,
      toggleHwAccelEffects,
      theaterOverlayFilter,
      setTheaterOverlayFilter,
      startHiddenOnBoot,
      toggleStartHiddenOnBoot,
      isGhostMode,
      enterGhostMode,
      exitGhostMode,
    }),
    [
      enginePaused,
      engineStatusError,
      rotationUnavailable,
      trayStatus,
      trayPrompt,
      safety,
      safetyPhase,
      logs,
      pushLog,
      toggleEngine,
      isSafeModeEnabled,
      toggleSafeMode,
      safeModePassword,
      setSafeModePassword,
      attemptDisableSafeMode,
      hwAccelEffectsEnabled,
      toggleHwAccelEffects,
      theaterOverlayFilter,
      setTheaterOverlayFilter,
      startHiddenOnBoot,
      toggleStartHiddenOnBoot,
      isGhostMode,
      enterGhostMode,
      exitGhostMode,
    ],
  );

  return createElement(DashboardStateContext.Provider, { value }, children);
}

export function useDashboardState(): DashboardStateValue {
  const ctx = useContext(DashboardStateContext);
  if (!ctx)
    throw new Error(
      "useDashboardState must be used within <DashboardStateProvider>",
    );
  return ctx;
}
