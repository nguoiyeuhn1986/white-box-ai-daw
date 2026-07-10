"use client";

import { useMemo } from "react";
import { resolveEditScope } from "@/lib/workstation/editScope";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";

/**
 * Top workstation scope/breadcrumb. Must stay in sync with the Score Editor
 * header (`ScoreEditorHeader.tsx`): both call the same `resolveEditScope()`
 * formatter and pass the same `layoutMode`, so Full Score vs. Current Part
 * summaries never diverge.
 */
export function EditScopeBanner() {
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);
  const { layoutMode } = useScoreEditorView();

  const scope = useMemo(
    () =>
      resolveEditScope({
        projectTree,
        selectedProjectNodeId,
        activeInstrument,
        layoutMode,
      }),
    [projectTree, selectedProjectNodeId, activeInstrument, layoutMode]
  );

  return (
    <div className="flex h-7 shrink-0 items-center gap-3 border-b border-[#2a2a2a] bg-[#121218] px-3">
      <span className="text-[9px] font-bold uppercase tracking-widest text-[#666]">
        Scope
      </span>
      <span className="truncate font-mono text-[10px] text-[#ccc]">
        {scope.summary}
      </span>
      {scope.nodeId && (
        <button
          type="button"
          onClick={() => jumpToMeasure(scope.measureStart)}
          className="ml-auto shrink-0 rounded px-2 py-0.5 text-[9px] font-semibold hover:bg-[#1f1f1f]"
          style={{ color: ACCENT.control }}
        >
          Jump m{scope.measureStart + 1}
        </button>
      )}
    </div>
  );
}
