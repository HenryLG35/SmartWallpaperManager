import { Outlet } from "react-router-dom";
import { Sidebar } from "@/app/layout/Sidebar";
import { Header } from "@/app/layout/Header";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { WallpaperContextMenu } from "@/components/ui/ContextMenu";
import { GhostModeOverlay } from "@/components/ui/GhostModeOverlay";
import { SafeModeUnlockModal } from "@/components/ui/SafeModeUnlockModal";
import {
  DashboardStateProvider,
  useDashboardState,
} from "@/hooks/useDashboardState";
import {
  WallpaperIndexProvider,
  useWallpaperIndex,
} from "@/hooks/useWallpaperIndex";
import { ContextMenuProvider } from "@/hooks/useContextMenu";

function AppLayoutInner() {
  const {
    engineStatusError,
    isGhostMode,
    safetyPhase,
    trayStatus,
    trayPrompt,
    closeTrayPrompt,
    toggleSafeMode,
  } = useDashboardState();
  const { persistenceError, refreshFromDisk } = useWallpaperIndex();
  const status =
    safetyPhase === "failed" ? (
      <div
        role="alert"
        className="relative z-[1100] bg-red-950 p-3 text-sm text-red-100"
      >
        Safe Mode unconfirmed. Sensitive items are hidden here. New automatic
        rotations require confirmation.
        <button className="ml-3 underline" onClick={toggleSafeMode}>
          Retry lock
        </button>
      </div>
    ) : safetyPhase === "locking" || safetyPhase === "unlocking" ? (
      <div
        role="status"
        className="relative z-[1100] bg-amber-950 p-2 text-sm text-amber-100"
      >
        {safetyPhase === "locking"
          ? "Locking Safe Mode…"
          : "Unlocking Safe Mode…"}{" "}
        Waiting for native confirmation.
      </div>
    ) : null;
  const unlockModal =
    trayPrompt && trayStatus === "ready" && safetyPhase === "locked" ? (
      <SafeModeUnlockModal onClose={closeTrayPrompt} />
    ) : null;

  if (isGhostMode) {
    return (
      <>
        <GhostModeOverlay />
        {status}
        {unlockModal}
      </>
    );
  }

  return (
    <div
      className="flex h-screen overflow-hidden"
      style={{ backgroundColor: "#0c0e16" }}
    >
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header />
        {trayStatus === "unavailable" && (
          <div role="alert" className="bg-amber-950 p-2 text-sm">
            Tray notifications unavailable. Restart the preview to enable
            unlocking.
          </div>
        )}
        {status}
        {engineStatusError && (
          <div role="status" className="bg-amber-950 p-2 text-sm text-white">
            {engineStatusError}
          </div>
        )}
        {persistenceError && (
          <div
            role="alert"
            className="border border-red-500 bg-red-950 p-3 text-sm text-white"
          >
            Library operation failed: {persistenceError}
            <button
              className="ml-3 underline"
              onClick={() => {
                void refreshFromDisk();
              }}
            >
              Reload library
            </button>
          </div>
        )}
        <main className="flex-1 overflow-y-auto px-6 py-6 scrollbar-thin scrollbar-thumb-surface-container-highest/50 hover:scrollbar-thumb-primary/50 scrollbar-track-transparent">
          <Outlet />
        </main>
      </div>

      <CommandPalette />
      <WallpaperContextMenu />
      {unlockModal}
    </div>
  );
}

export function AppLayout() {
  return (
    <DashboardStateProvider>
      <WallpaperIndexProvider>
        <ContextMenuProvider>
          <AppLayoutInner />
        </ContextMenuProvider>
      </WallpaperIndexProvider>
    </DashboardStateProvider>
  );
}
