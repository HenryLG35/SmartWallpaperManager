/**
 * Collapsible metadata panel for AI-generated wallpapers.
 * Shows positive/negative prompts, base model, seed, and LoRA chips.
 */
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useDashboardState } from "@/hooks/useDashboardState";
import type { GenerationMetadata } from "@/types";

interface PromptInspectorProps {
  metadata: GenerationMetadata;
  /** Optional wallpaper title for SYS copy logs. */
  wallpaperTitle?: string;
}

function PromptBlock({
  label,
  text,
  onCopy,
}: {
  label: string;
  text: string;
  onCopy: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          {label}
        </p>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 rounded border border-slate-800 bg-surface-container px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-slate-400 transition-colors hover:border-primary-container/40 hover:text-primary"
        >
          <Icon name="content_copy" className="text-[12px]" />
          Copy
        </button>
      </div>
      <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 scrollbar-thin scrollbar-thumb-surface-container-highest/50 scrollbar-track-transparent">
        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-300">
          {text || "—"}
        </pre>
      </div>
    </div>
  );
}

export function PromptInspector({
  metadata,
  wallpaperTitle,
}: PromptInspectorProps) {
  const { pushLog } = useDashboardState();
  const [open, setOpen] = useState(true);
  const [activeLora, setActiveLora] = useState<string | null>(null);

  function copyText(label: string, text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {
      /* clipboard may be denied */
    });
    pushLog(
      "SYS",
      `Copied ${label}${wallpaperTitle ? ` from "${wallpaperTitle}"` : ""}.`,
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-violet-500/25 bg-violet-500/5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-violet-500/10"
        aria-expanded={open}
      >
        <Icon name="auto_awesome" className="text-[18px] text-violet-300" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-widest text-violet-200">
            Prompt Inspector
          </p>
          <p className="truncate font-mono text-[10px] text-slate-500">
            {metadata.baseModel} · seed {metadata.seed}
          </p>
        </div>
        <Icon
          name={open ? "expand_less" : "expand_more"}
          className="text-[18px] text-slate-500"
        />
      </button>

      {open && (
        <div className="space-y-4 border-t border-violet-500/20 px-4 py-4">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-800 bg-surface-container px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
                Base Model
              </p>
              <p className="mt-1 truncate font-mono text-[11px] font-semibold text-on-surface">
                {metadata.baseModel}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-surface-container px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
                Seed
              </p>
              <p className="mt-1 font-mono text-[11px] font-semibold text-on-surface">
                {metadata.seed}
              </p>
            </div>
          </div>

          <PromptBlock
            label="Positive Prompt"
            text={metadata.positivePrompt}
            onCopy={() => copyText("positive prompt", metadata.positivePrompt)}
          />
          <PromptBlock
            label="Negative Prompt"
            text={metadata.negativePrompt}
            onCopy={() => copyText("negative prompt", metadata.negativePrompt)}
          />

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              LoRAs · {metadata.loras.length}
            </p>
            {metadata.loras.length === 0 ? (
              <p className="font-mono text-[10px] text-slate-600">
                No LoRAs recorded
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {metadata.loras.map((lora) => {
                  const active = activeLora === lora;
                  return (
                    <button
                      key={lora}
                      type="button"
                      onClick={() => {
                        setActiveLora(active ? null : lora);
                        copyText(`LoRA "${lora}"`, lora);
                      }}
                      className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-medium transition-colors ${
                        active
                          ? "border-violet-400/50 bg-violet-500/20 text-violet-200"
                          : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-violet-500/40 hover:text-violet-200"
                      }`}
                      title="Click to copy LoRA name"
                    >
                      {lora}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
