"use client";

import { useComposerFocus } from "@/hooks/useComposerFocus";

export function ComposerFocusToggle({ compact = false }: { compact?: boolean }) {
  const { active, toggle } = useComposerFocus();

  return (
    <button
      type="button"
      onClick={toggle}
      title={
        active
          ? "Thoát Focus Score Mode (F11)"
          : "Focus Score Mode (F11) — khuông nhạc toàn màn hình"
      }
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        active
          ? "border-[#ffd166] bg-[#3d3520] text-[#ffd166] shadow-[0_0_12px_rgba(255,209,102,0.15)]"
          : "border-[#444] bg-[#2a2a2a] text-[#aaa] hover:border-[#666] hover:text-white"
      }`}
    >
      <span aria-hidden>{active ? "◉" : "◎"}</span>
      {compact ? (
        <span>Focus Score</span>
      ) : (
        <span>Focus Score Mode</span>
      )}
    </button>
  );
}
