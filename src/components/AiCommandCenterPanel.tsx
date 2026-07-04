"use client";

import { useCallback, useMemo, useState } from "react";
import {
  acceptAiCommandVariation,
  applyAiCommandVariation,
  compareAiCommandVariation,
  generateMultipleVariations,
  previewAiCommand,
  rejectAiCommandVariation,
  undoAiCommand,
} from "@/lib/aiCommandCenter";
import {
  closeAiCommandCenter,
  selectAiCommandVariation,
} from "@/lib/aiCommandCenterStore";
import { useAiCommandCenter } from "@/hooks/useAiCommandCenter";
import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";
import {
  AI_COMMAND_BY_ID,
  AI_COMMAND_CATEGORY_LABELS,
  AI_COMMAND_CATEGORIES,
  commandsByCategory,
  type AiCommandId,
} from "@/types/aiCommandCenter";

function ActionBtn({
  label,
  onClick,
  tone = "neutral",
  disabled,
}: {
  label: string;
  onClick: () => void;
  tone?: "neutral" | "primary" | "success" | "danger" | "ai";
  disabled?: boolean;
}) {
  const tones = {
    neutral: "border-[#333] text-[#aaa] hover:border-[#555]",
    primary: "border-[#5b9cf5] text-[#5b9cf5]",
    success: "border-[#7ddf7d] text-[#7ddf7d]",
    danger: "border-[#ff6b6b] text-[#ff6b6b]",
    ai: "border-[#b794f6] text-[#b794f6]",
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded border px-2 py-0.5 text-[9px] font-semibold disabled:opacity-40 ${tones[tone]}`}
    >
      {label}
    </button>
  );
}

export function AiCommandCenterPanel() {
  const session = useAiCommandCenter();
  const grouped = useMemo(() => commandsByCategory(), []);
  const [search, setSearch] = useState("");

  const activeCommand = session.activeCommandId
    ? AI_COMMAND_BY_ID[session.activeCommandId]
    : null;

  const selectedVariation = session.variations.find(
    (v) => v.id === session.selectedVariationId
  );

  const runCommand = useCallback(async (id: AiCommandId) => {
    await previewAiCommand(id, 1);
  }, []);

  const filteredCategories = AI_COMMAND_CATEGORIES.map((cat) => ({
    cat,
    commands: grouped[cat].filter(
      (cmd) =>
        !search.trim() ||
        cmd.label.toLowerCase().includes(search.toLowerCase()) ||
        cmd.hint.toLowerCase().includes(search.toLowerCase())
    ),
  })).filter((g) => g.commands.length > 0);

  if (!session.open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4">
      <div
        className="flex h-[min(88vh,720px)] w-[min(96vw,920px)] flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{
          borderColor: `${ACCENT.ai}44`,
          background: "linear-gradient(180deg, #1c1528 0%, #0e0c12 100%)",
        }}
      >
        <header
          className="flex shrink-0 items-center justify-between border-b px-4 py-3"
          style={{ borderColor: `${ACCENT.ai}33` }}
        >
          <div>
            <h2 className="text-sm font-bold text-white">AI Command Center</h2>
            <p className="text-[10px] text-[#888]">
              Preview · Apply · Undo · Compare · Accept · Reject · Variations
            </p>
          </div>
          <button
            type="button"
            onClick={() => closeAiCommandCenter()}
            className="rounded border border-[#333] px-2 py-1 text-[10px] text-[#aaa] hover:text-white"
          >
            Close
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-[#2a2438]">
            <div className="shrink-0 border-b border-[#2a2438] p-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search commands…"
                className="w-full rounded border border-[#333] bg-[#141018] px-2 py-1.5 text-[11px] text-[#ddd] outline-none focus:border-[#b794f6]"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {filteredCategories.map(({ cat, commands }) => (
                <div key={cat} className="mb-3">
                  <p className="mb-1 px-1 text-[9px] font-bold uppercase tracking-widest text-[#666]">
                    {AI_COMMAND_CATEGORY_LABELS[cat]}
                  </p>
                  <ul className="space-y-0.5">
                    {commands.map((cmd) => (
                      <li key={cmd.id}>
                        <button
                          type="button"
                          onClick={() => runCommand(cmd.id)}
                          className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] ${
                            session.activeCommandId === cmd.id
                              ? "bg-[#2a2438] text-white"
                              : "text-[#bbb] hover:bg-[#1a1520]"
                          }`}
                        >
                          <span className="w-5 text-center text-[12px]">{cmd.icon}</span>
                          <span className="min-w-0 truncate font-medium">{cmd.label}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </aside>

          <main className="flex min-w-0 flex-1 flex-col">
            {!session.activeCommandId && (
              <div className="flex flex-1 items-center justify-center text-[12px] text-[#666]">
                Select a command from the list
              </div>
            )}

            {session.activeCommandId && (
              <>
                <div className="shrink-0 border-b border-[#2a2438] px-4 py-3">
                  <p className="text-[10px] uppercase tracking-widest text-[#666]">
                    {activeCommand?.label ?? session.activeCommandId}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#999]">{activeCommand?.hint}</p>

                  <div className="mt-2 flex flex-wrap gap-1">
                    <ActionBtn
                      label={session.phase === "generating" ? "Generating…" : "Preview"}
                      tone="primary"
                      disabled={session.phase === "generating"}
                      onClick={() =>
                        session.activeCommandId &&
                        previewAiCommand(session.activeCommandId, 1)
                      }
                    />
                    <ActionBtn
                      label="×3 Variations"
                      tone="ai"
                      disabled={session.phase === "generating"}
                      onClick={() =>
                        session.activeCommandId &&
                        generateMultipleVariations(session.activeCommandId, 3)
                      }
                    />
                    {session.hasUndoBaseline && (
                      <ActionBtn label="Undo" tone="danger" onClick={undoAiCommand} />
                    )}
                  </div>

                  {session.error && (
                    <p className="mt-2 text-[10px] text-[#ff6b6b]">{session.error}</p>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  {session.phase === "generating" && (
                    <p className="text-[11px] text-[#888]">Generating variations…</p>
                  )}

                  {session.variations.length > 0 && (
                    <ul className="space-y-3">
                      {session.variations.map((variation) => {
                        const selected = variation.id === session.selectedVariationId;
                        return (
                          <li
                            key={variation.id}
                            className={`rounded-lg border p-3 ${
                              selected
                                ? "border-[#b794f6] bg-[#1f1a2e]"
                                : "border-[#2a2a2a] bg-[#141018]"
                            }`}
                          >
                            <p className="text-[12px] font-semibold text-[#eee]">
                              {variation.label}
                            </p>
                            <p className="mt-1 text-[10px] text-[#999]">{variation.preview}</p>
                            <p className="mt-1 text-[10px] leading-snug text-[#777]">
                              {variation.explain}
                            </p>

                            <div className="mt-3 flex flex-wrap gap-1">
                              <ActionBtn
                                label="Preview"
                                tone="primary"
                                onClick={() => selectAiCommandVariation(variation.id)}
                              />
                              <ActionBtn
                                label="Compare"
                                onClick={() =>
                                  session.activeCommandId &&
                                  compareAiCommandVariation(
                                    session.activeCommandId,
                                    variation.id
                                  )
                                }
                              />
                              <ActionBtn
                                label="Apply"
                                tone="success"
                                onClick={() => applyAiCommandVariation(variation.id)}
                              />
                              <ActionBtn
                                label="Accept"
                                tone="success"
                                onClick={() => acceptAiCommandVariation(variation.id)}
                              />
                              <ActionBtn
                                label="Reject"
                                tone="danger"
                                onClick={rejectAiCommandVariation}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {session.compareSnapshot && (
                    <div className="mt-4 rounded-lg border border-[#333] bg-[#0f0f12] p-3">
                      <p className="text-[9px] font-bold uppercase tracking-widest text-[#666]">
                        Compare · {session.compareSnapshot.title}
                      </p>
                      <p className="mt-1 text-[11px] text-[#ccc]">
                        {session.compareSnapshot.preview}
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[10px]">
                        <div>
                          <p className="text-[#666]">Before</p>
                          <p className="text-[#aaa]">
                            str {session.compareSnapshot.noteCountsBefore.strings} · ww{" "}
                            {session.compareSnapshot.noteCountsBefore.woodwinds} · br{" "}
                            {session.compareSnapshot.noteCountsBefore.brass}
                          </p>
                        </div>
                        <div>
                          <p style={{ color: ACCENT_MUTED.ai }}>After</p>
                          <p className="text-[#ddd]">
                            str {session.compareSnapshot.noteCountsAfter.strings} · ww{" "}
                            {session.compareSnapshot.noteCountsAfter.woodwinds} · br{" "}
                            {session.compareSnapshot.noteCountsAfter.brass}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {selectedVariation && session.phase !== "generating" && (
                  <div
                    className="shrink-0 border-t px-4 py-2 text-[10px] text-[#777]"
                    style={{ borderColor: `${ACCENT.ai}22` }}
                  >
                    Selected: {selectedVariation.summary}
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
