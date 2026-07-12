"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AI_STYLE_PRESETS,
  type AiStylePreset,
} from "@/types/aiComposer";
import {
  AI_CHAT_PLACEHOLDER,
  AI_QUICK_ACTION_HINTS,
  AI_QUICK_ACTION_IDS,
  AI_QUICK_ACTION_LABELS,
} from "@/types/aiComposerChat";
import { runAiQuickAction, submitAiChatMessage } from "@/lib/aiComposerActions";
import {
  getAiChatServerSnapshot,
  getAiChatSnapshot,
  getChatPendingServerSnapshot,
  getChatPendingSnapshot,
  hydrateAiChatFromStorage,
  subscribeAiChat,
} from "@/lib/aiComposerChatStore";
import { useMusicStore } from "@/store/useMusicStore";

function SliderRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-0.5 flex justify-between text-[9px] text-[#888]">
        <span>{label}</span>
        <span className="font-mono text-[#ff764d]">{value}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#7c3aed]"
      />
    </div>
  );
}

function ChatBubble({
  role,
  content,
  source,
}: {
  role: "user" | "assistant" | "system";
  content: string;
  source?: "openai" | "local";
}) {
  const isUser = role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[92%] rounded-lg px-2.5 py-1.5 text-[11px] leading-snug ${
          isUser
            ? "bg-[#7c3aed]/25 text-[#e9d5ff] ring-1 ring-[#7c3aed]/30"
            : "bg-[#1f1f1f] text-[#ccc] ring-1 ring-[#333]"
        }`}
      >
        {!isUser && (
          <div className="mb-0.5 flex items-center gap-1.5">
            <span className="text-[8px] font-bold uppercase tracking-wider text-[#7ddf7d]">
              Copilot
            </span>
            {source && (
              <span className="rounded bg-[#2a2a2a] px-1 text-[7px] uppercase text-[#666]">
                {source}
              </span>
            )}
          </div>
        )}
        <p className="whitespace-pre-wrap">{content}</p>
      </div>
    </div>
  );
}

export function AIComposerPanel() {
  const [draft, setDraft] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const messages = useSyncExternalStore(
    subscribeAiChat,
    getAiChatSnapshot,
    getAiChatServerSnapshot
  );

  const chatPending = useSyncExternalStore(
    subscribeAiChat,
    getChatPendingSnapshot,
    getChatPendingServerSnapshot
  );

  useEffect(() => {
    hydrateAiChatFromStorage();
  }, []);

  const settings = useMusicStore((s) => s.aiComposerSettings);
  const isGenerating = useMusicStore((s) => s.isGenerating);
  const busy = chatPending || isGenerating;
  const setAiComposerSettings = useMusicStore((s) => s.setAiComposerSettings);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages.length, busy]);

  const handleSubmit = useCallback(async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    await submitAiChatMessage(text);
  }, [draft, busy]);

  const handleQuickAction = useCallback(
    async (actionId: (typeof AI_QUICK_ACTION_IDS)[number]) => {
      if (busy) return;
      await runAiQuickAction(actionId);
    },
    [busy]
  );

  return (
    <div className="border-b border-[#333] bg-gradient-to-b from-[#1c1a24] to-[#141414] p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            AI Composer
          </h2>
          <p className="text-[9px] text-[#777]">Copilot · Chat + Quick Actions</p>
        </div>
        <span className="rounded bg-[#2a2438] px-1.5 py-0.5 text-[8px] font-medium text-[#b794f6]">
          ✦ Copilot
        </span>
      </div>

      <section className="mb-3">
        <div className="mb-1.5 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-widest text-[#888]">
          <span>💬</span>
          <span>Chat</span>
        </div>

        <div
          ref={scrollRef}
          className="mb-2 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-[#2a2a2a] bg-[#0d0d0d] p-2"
        >
          {messages.length === 0 ? (
            <p className="px-1 py-2 text-center text-[10px] text-[#555]">
              Hội thoại với AI — mô tả ý tưởng hoặc dùng Quick Actions bên dưới.
            </p>
          ) : (
            messages.map((msg) => (
              <ChatBubble
                key={msg.id}
                role={msg.role}
                content={msg.content}
                source={msg.source}
              />
            ))
          )}
          {busy && (
            <p className="text-center text-[10px] text-[#7c3aed] animate-pulse">
              {chatPending ? "Copilot thinking…" : "Composing…"}
            </p>
          )}
        </div>

        <div className="flex gap-1.5">
          <div className="relative min-w-0 flex-1">
            <span className="pointer-events-none absolute left-2 top-2 text-[11px] text-[#555]">
              &gt;
            </span>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={AI_CHAT_PLACEHOLDER}
              rows={2}
              disabled={busy}
              className="w-full resize-none rounded-lg border border-[#333] bg-[#0f0f0f] py-1.5 pl-5 pr-2 text-[11px] text-white placeholder-[#555] focus:border-[#7c3aed] focus:outline-none disabled:opacity-50"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={busy || !draft.trim()}
            className="shrink-0 self-end rounded-lg bg-[#7c3aed] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#6d28d9] disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </section>

      <div className="mb-2 h-px bg-[#2a2a2a]" />

      <section className="mb-2">
        <p className="mb-1.5 text-[9px] font-bold uppercase tracking-widest text-[#888]">
          Quick Actions
        </p>
        <div className="grid grid-cols-2 gap-1">
          {AI_QUICK_ACTION_IDS.map((actionId) => (
            <button
              key={actionId}
              type="button"
              title={AI_QUICK_ACTION_HINTS[actionId]}
              disabled={busy}
              onClick={() => void handleQuickAction(actionId)}
              className="rounded-lg border border-[#333] bg-[#1a1a1a] px-2 py-1.5 text-left text-[10px] font-medium text-[#ccc] transition-colors hover:border-[#7c3aed]/50 hover:bg-[#221a30] hover:text-white disabled:opacity-40"
            >
              {AI_QUICK_ACTION_LABELS[actionId]}
            </button>
          ))}
        </div>
      </section>

      <div className="rounded border border-[#2a2a2a] bg-[#111]">
        <button
          type="button"
          onClick={() => setAdvancedOpen((o) => !o)}
          className="flex w-full items-center justify-between px-2 py-1.5 text-[9px] font-bold uppercase tracking-wide text-[#888]"
        >
          Advanced Settings
          <span className="text-[#666]">{advancedOpen ? "▲" : "▼"}</span>
        </button>
        {advancedOpen && (
          <div className="space-y-2 border-t border-[#222] px-2 py-2">
            <SliderRow
              label="Creativity"
              value={settings.creativity}
              onChange={(creativity) => setAiComposerSettings({ creativity })}
            />
            <SliderRow
              label="Similarity to motif"
              value={settings.similarityToMotif}
              onChange={(similarityToMotif) =>
                setAiComposerSettings({ similarityToMotif })
              }
            />
            <SliderRow
              label="Complexity"
              value={settings.complexity}
              onChange={(complexity) => setAiComposerSettings({ complexity })}
            />
            <SliderRow
              label="Instrument density"
              value={settings.instrumentDensity}
              onChange={(instrumentDensity) =>
                setAiComposerSettings({ instrumentDensity })
              }
            />
            <div>
              <label className="mb-0.5 block text-[9px] text-[#888]">Style</label>
              <select
                value={settings.style}
                onChange={(e) =>
                  setAiComposerSettings({ style: e.target.value as AiStylePreset })
                }
                className="w-full rounded border border-[#333] bg-[#0a0a0a] px-2 py-1 text-[10px] text-white"
              >
                {AI_STYLE_PRESETS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
