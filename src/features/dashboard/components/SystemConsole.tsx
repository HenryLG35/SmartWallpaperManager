import { useEffect, useRef } from "react";
import { Icon } from "@/components/ui/Icon";
import type { ConsoleLog } from "@/hooks/useDashboardState";

interface SystemConsoleProps {
  logs: ConsoleLog[];
}

const LEVEL_COLOR: Record<ConsoleLog["level"], string> = {
  INFO: "text-primary",
  WARN: "text-amber-500",
  SYNC: "text-emerald-500",
  SYS: "text-primary",
};

const ROW_DIM: Record<ConsoleLog["level"], string> = {
  INFO: "opacity-60",
  WARN: "",
  SYNC: "",
  SYS: "",
};

const MSG_COLOR: Record<ConsoleLog["level"], string> = {
  INFO: "text-slate-400",
  WARN: "text-amber-500",
  SYNC: "text-white",
  SYS: "text-white",
};

export function SystemConsole({ logs }: SystemConsoleProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const pane = endRef.current?.parentElement;
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [logs]);

  return (
    <div className="lg:col-span-7">
      <div className="flex items-center justify-between mb-4 border-b border-slate-800 pb-4">
        <h2 className="text-sm font-bold tracking-widest text-white flex items-center gap-2 uppercase">
          <Icon name="terminal" className="text-primary text-[20px]" />
          System Console
        </h2>
        <span className="text-[10px] font-mono text-emerald-500 uppercase tracking-widest">
          This session
        </span>
      </div>

      <div className="bg-slate-950/50 backdrop-blur-sm border border-slate-800 p-4 rounded h-64 font-mono text-[11px] overflow-y-auto scrollbar-thin scrollbar-thumb-surface-container-highest/50 hover:scrollbar-thumb-primary/50 scrollbar-track-transparent leading-relaxed">
        {logs.map((log, i) => (
          <div key={i} className={`flex gap-3 mb-1 ${ROW_DIM[log.level]}`}>
            <span className="text-slate-600 shrink-0">[{log.time}]</span>
            <span className={`font-bold shrink-0 ${LEVEL_COLOR[log.level]}`}>
              {log.level}
            </span>
            <span className={MSG_COLOR[log.level]}>{log.message}</span>
          </div>
        ))}
        {!logs.length && (
          <p className="text-slate-400">No activity yet this session.</p>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}
