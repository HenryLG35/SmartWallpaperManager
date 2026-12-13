import { NavLink } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { useTriageQueue } from "@/hooks/useTriageQueue";

const navItems = [
  { to: "/", label: "Home", icon: "home", activeFill: true, end: true },
  {
    to: "/gallery",
    label: "Gallery",
    icon: "grid_view",
    activeFill: false,
    end: false,
  },
  { to: "/tags", label: "Tags", icon: "sell", activeFill: false, end: false },
  {
    to: "/upload",
    label: "Import",
    icon: "upload_file",
    activeFill: false,
    end: false,
  },
  {
    to: "/automations",
    label: "Automations",
    icon: "auto_mode",
    activeFill: false,
    end: false,
  },
  {
    to: "/queue",
    label: "Inbox",
    icon: "inbox",
    activeFill: false,
    end: false,
  },
] as const;

const activeClass =
  "flex items-center gap-3 px-3 py-2 rounded bg-primary-container/10 text-primary font-medium border-l-2 border-primary-container transition-all";
const inactiveClass =
  "flex items-center gap-3 px-3 py-2 rounded text-slate-400 hover:text-white hover:bg-slate-900/50 transition-all";

export function Sidebar() {
  const { count: inboxCount } = useTriageQueue();

  return (
    <aside
      className="w-48 xl:w-60 shrink-0 overflow-y-auto border-r border-slate-800 flex flex-col py-6 px-4"
      style={{ backgroundColor: "#020617" }}
    >
      <div className="mb-8 px-2">
        <h1 className="text-lg font-bold tracking-tighter text-white">
          Smart Wallpaper
        </h1>
        <p className="text-[10px] font-mono text-primary/70 uppercase tracking-widest">
          Manager · Preview
        </p>
      </div>

      <nav className="flex-1 space-y-1">
        {navItems.map(({ to, label, icon, activeFill, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              isActive ? activeClass : inactiveClass
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  name={icon}
                  fill={isActive && activeFill}
                  className="text-[20px]"
                />
                <span className="text-sm flex-1">{label}</span>
                {to === "/queue" && inboxCount > 0 && (
                  <span className="rounded-full bg-primary-container/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-primary">
                    {inboxCount}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto pt-4 border-t border-slate-800">
        <NavLink
          to="/settings"
          className={({ isActive }) => (isActive ? activeClass : inactiveClass)}
        >
          {({ isActive }) => (
            <>
              <Icon name="settings" fill={isActive} className="text-[20px]" />
              <span className="text-sm">Settings</span>
            </>
          )}
        </NavLink>
      </div>
    </aside>
  );
}
