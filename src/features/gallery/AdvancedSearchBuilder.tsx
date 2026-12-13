import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { TagDefinition } from "@/types";
import {
  CATEGORY_OPTIONS,
  OPERATORS_BY_TYPE,
  RATING_OPTIONS,
  SOURCE_OPTIONS,
  TYPE_LABELS,
  formatFilterLabel,
  isExcludeFilter,
  type QueryFilter,
  type QueryFilterOperator,
  type QueryFilterType,
} from "./queryFilters";

interface AdvancedSearchBuilderProps {
  /** Tags available in the filter dropdown. */
  availableTags: TagDefinition[];
  filters: QueryFilter[];
  onFiltersChange: (filters: QueryFilter[]) => void;
}

let filterIdCounter = 0;
function nextFilterId(): string {
  filterIdCounter += 1;
  return `qf-${filterIdCounter}`;
}

const DEFAULT_DRAFT = {
  type: "tag" as QueryFilterType,
  operator: "includes" as QueryFilterOperator,
  value: "",
};

export function AdvancedSearchBuilder({
  availableTags,
  filters,
  onFiltersChange,
}: AdvancedSearchBuilderProps) {
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [draftType, setDraftType] = useState<QueryFilterType>(
    DEFAULT_DRAFT.type,
  );
  const [draftOperator, setDraftOperator] = useState<QueryFilterOperator>(
    DEFAULT_DRAFT.operator,
  );
  const [draftValue, setDraftValue] = useState("");
  const popoverRef = useRef<HTMLDivElement>(null);

  const operators = OPERATORS_BY_TYPE[draftType];

  /* Reset operator when type changes if current operator is invalid */
  useEffect(() => {
    if (!operators.includes(draftOperator)) {
      setDraftOperator(operators[0]);
    }
  }, [draftType, draftOperator, operators]);

  /* Close popover on outside click */
  useEffect(() => {
    if (!isAddOpen) return;
    function handlePointerDown(e: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setIsAddOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isAddOpen]);

  const removeFilter = useCallback(
    (id: string) => onFiltersChange(filters.filter((f) => f.id !== id)),
    [filters, onFiltersChange],
  );

  const clearAll = useCallback(() => onFiltersChange([]), [onFiltersChange]);

  function resetDraft() {
    setDraftType(DEFAULT_DRAFT.type);
    setDraftOperator(DEFAULT_DRAFT.operator);
    setDraftValue("");
  }

  function handleAddFilter() {
    const trimmed = draftValue.trim();
    if (!trimmed) return;

    const next: QueryFilter = {
      id: nextFilterId(),
      type: draftType,
      operator: draftOperator,
      value: trimmed,
    };
    onFiltersChange([...filters, next]);
    resetDraft();
    setIsAddOpen(false);
  }

  function handleTypeChange(type: QueryFilterType) {
    setDraftType(type);
    setDraftValue("");
  }

  const canAdd = draftValue.trim().length > 0;

  return (
    <div className="flex flex-col gap-2">
      {/* Active filter pills + add control */}
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((filter) => {
          const exclude = isExcludeFilter(filter);
          return (
            <span
              key={filter.id}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                exclude
                  ? "border-red-900/50 bg-red-950/40 text-red-300"
                  : "border-emerald-900/50 bg-emerald-950/40 text-emerald-300"
              }`}
            >
              <Icon
                name={exclude ? "block" : "check_circle"}
                className={`text-[13px] ${exclude ? "text-red-400" : "text-emerald-400"}`}
              />
              {formatFilterLabel(filter)}
              <button
                type="button"
                onClick={() => removeFilter(filter.id)}
                aria-label={`Remove filter ${formatFilterLabel(filter)}`}
                className="ml-0.5 rounded-full p-0.5 opacity-60 transition-opacity hover:opacity-100"
              >
                <Icon name="close" className="text-[14px]" />
              </button>
            </span>
          );
        })}

        {/* Add-filter popover trigger */}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setIsAddOpen((o) => !o)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              isAddOpen
                ? "border-primary-container/60 bg-primary-container/20 text-primary"
                : "border-slate-800 bg-surface-container text-slate-400 hover:border-slate-700 hover:text-white"
            }`}
          >
            <Icon name="add" className="text-[14px]" />
            Add filter
          </button>

          {isAddOpen && (
            <div className="absolute left-0 top-full z-30 mt-2 w-72 rounded-lg border border-slate-800 bg-surface-container-high p-3 shadow-xl">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                New filter
              </p>

              {/* Type */}
              <label className="mb-1 block text-[10px] text-slate-500">
                Type
              </label>
              <select
                value={draftType}
                onChange={(e) =>
                  handleTypeChange(e.target.value as QueryFilterType)
                }
                className="mb-3 w-full rounded border border-slate-800 bg-surface-container px-2 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
              >
                {(Object.keys(TYPE_LABELS) as QueryFilterType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>

              {/* Operator */}
              <label className="mb-1 block text-[10px] text-slate-500">
                Operator
              </label>
              <select
                value={draftOperator}
                onChange={(e) =>
                  setDraftOperator(e.target.value as QueryFilterOperator)
                }
                className="mb-3 w-full rounded border border-slate-800 bg-surface-container px-2 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
              >
                {operators.map((op) => (
                  <option key={op} value={op}>
                    {op === "includes"
                      ? "Includes"
                      : op === "excludes"
                        ? "Excludes"
                        : op}
                  </option>
                ))}
              </select>

              {/* Value */}
              <label className="mb-1 block text-[10px] text-slate-500">
                Value
              </label>
              {draftType === "tag" && (
                <select
                  value={draftValue}
                  onChange={(e) => setDraftValue(e.target.value)}
                  className="mb-3 w-full rounded border border-slate-800 bg-surface-container px-2 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
                >
                  <option value="">Select tag…</option>
                  {availableTags.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
              {draftType === "category" && (
                <select
                  value={draftValue}
                  onChange={(e) => setDraftValue(e.target.value)}
                  className="mb-3 w-full rounded border border-slate-800 bg-surface-container px-2 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
                >
                  <option value="">Select category…</option>
                  {CATEGORY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
              {draftType === "source" && (
                <select
                  value={draftValue}
                  onChange={(e) => setDraftValue(e.target.value)}
                  className="mb-3 w-full rounded border border-slate-800 bg-surface-container px-2 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
                >
                  <option value="">Select source…</option>
                  {SOURCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
              {draftType === "rating" && (
                <select
                  value={draftValue}
                  onChange={(e) => setDraftValue(e.target.value)}
                  className="mb-3 w-full rounded border border-slate-800 bg-surface-container px-2 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
                >
                  <option value="">Select rating…</option>
                  {RATING_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r} star{r !== "1" ? "s" : ""}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetDraft();
                    setIsAddOpen(false);
                  }}
                  className="rounded border border-slate-800 px-3 py-1 text-[11px] text-slate-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddFilter}
                  disabled={!canAdd}
                  className="rounded bg-primary-container px-3 py-1 text-[11px] font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40 hover:brightness-110"
                >
                  Add
                </button>
              </div>
            </div>
          )}
        </div>

        {filters.length > 0 && (
          <button
            type="button"
            onClick={clearAll}
            className="text-[10px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline transition-colors"
          >
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}
