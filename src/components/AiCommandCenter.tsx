"use client";

import { openAiCommandCenter } from "@/lib/aiCommandCenterStore";
import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";
import { useAiCommandCenter } from "@/hooks/useAiCommandCenter";
import { AiCommandCenterPanel } from "@/components/AiCommandCenterPanel";

export function AiCommandCenter() {
  const session = useAiCommandCenter();

  return (
    <>
      <button
        type="button"
        onClick={() => openAiCommandCenter()}
        className="flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold transition-colors hover:opacity-90"
        style={{
          borderColor: `${ACCENT.ai}55`,
          background: session.open
            ? `linear-gradient(135deg, ${ACCENT.ai}33, #1a1528)`
            : `linear-gradient(135deg, ${ACCENT.ai}22, #16141f)`,
          color: ACCENT_MUTED.ai,
        }}
        title="AI Command Center — dedicated composition commands"
      >
        <span aria-hidden className="text-[12px]">
          ✦
        </span>
        <span className="hidden sm:inline">Command Center</span>
      </button>

      <AiCommandCenterPanel />
    </>
  );
}
