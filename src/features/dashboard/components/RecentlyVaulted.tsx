import { mediaDateTime } from "@/lib/mediaPresentation";
import { Link } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { toDisplaySrc, wallpaperGridSrc } from "@/lib/displaySrc";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";

export function RecentlyVaulted() {
  const { databaseState } = useWallpaperIndex();
  const recent = [...databaseState.wallpapers]
    .sort((a, b) => mediaDateTime(b.dateAdded) - mediaDateTime(a.dateAdded))
    .slice(0, 5);

  return (
    <div className="lg:col-span-5">
      <div className="flex items-center justify-between mb-4 border-b border-slate-800 pb-4">
        <h2 className="text-sm font-bold tracking-widest text-white flex items-center gap-2 uppercase">
          <Icon name="history" className="text-primary text-[20px]" />
          Recent imports
        </h2>
        <Link
          to="/gallery"
          className="text-[10px] font-bold text-slate-500 hover:text-primary uppercase tracking-widest transition-colors"
        >
          Explorer
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {recent.map((w) => (
          <Link
            key={w.id}
            to={`/gallery/${w.id}`}
            className="aspect-square bg-slate-900 rounded overflow-hidden border border-transparent hover:border-primary-container transition-all"
          >
            <img
              className="w-full h-full object-cover"
              src={toDisplaySrc(wallpaperGridSrc(w))}
              alt={w.title}
            />
          </Link>
        ))}
        <Link
          to="/upload"
          className="aspect-square bg-slate-900 border border-slate-800 rounded flex items-center justify-center group hover:bg-slate-800 transition-all"
        >
          <Icon
            name="add_circle"
            className="text-slate-500 group-hover:text-primary group-hover:scale-110 transition-all text-[28px]"
          />
        </Link>
      </div>
      {recent.length === 0 && (
        <p className="mt-3 text-[11px] text-slate-600">
          Choose Import to add your first images.
        </p>
      )}
    </div>
  );
}
