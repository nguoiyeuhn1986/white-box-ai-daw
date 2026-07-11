"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OrchestralRendererHostState } from "@/components/notation/orchestralRendererHostState";
import {
  collectAllRenderNotes,
  planOrchestralPages,
  renderOrchestralScorePage,
  totalOrchestralPages,
} from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { parseTimeSignature } from "@/lib/notationUtils";
import { logOrchestralDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { ORCHESTRAL_SYSTEM_GAP } from "@/lib/engraving/pageViewLayout";

type OrchestralScoreRendererProps = {
  hostState: Extract<OrchestralRendererHostState, { mode: "orchestral" }>;
  onRenderFailure?: (diagnostic?: import("@/lib/engraving/vexflow/vexflowDiagnostics").OrchestralRenderDiagnostic) => void;
};

export function OrchestralScoreRenderer({
  hostState,
  onRenderFailure,
}: OrchestralScoreRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const { model, document, notesByStaff } = hostState;

  const timeSignature = useMemo(() => {
    for (const entry of model.scoreEvents) {
      if (entry.event.type === "timeSignature") {
        return `${entry.event.payload.numerator}/${entry.event.payload.denominator}`;
      }
    }
    return "4/4";
  }, [model.scoreEvents]);

  const { measureBeats } = useMemo(
    () => parseTimeSignature(timeSignature),
    [timeSignature]
  );

  const pagePlans = useMemo(() => {
    const measureCount = Math.max(1, document.timeline.measures.length);
    const allNotes = collectAllRenderNotes(notesByStaff);
    return planOrchestralPages({
      measureCount,
      measures: document.timeline.measures,
      allNotes,
      measureBeats,
      staffCount: model.staves.length,
      staffFamilies: model.staves.map((staff) => staff.family),
      systemSpacing: ORCHESTRAL_SYSTEM_GAP,
    });
  }, [document, measureBeats, model.staves, notesByStaff]);

  const pageCount = totalOrchestralPages(pagePlans);
  const safePage = Math.min(page, Math.max(0, pageCount - 1));

  const renderPage = useCallback(() => {
    if (!containerRef.current) return;
    const pagePlan = pagePlans[safePage];
    if (!pagePlan) return;

    const diagnostic = renderOrchestralScorePage({
      pagePlan,
      model,
      groups: document.groups,
      notesByStaff,
      container: containerRef.current,
      documentMeasures: document.timeline.measures,
      systemSpacing: ORCHESTRAL_SYSTEM_GAP,
      pageMargins: document.layoutSettings.pageMargins,
      title: document.title,
      composer: document.composer,
    });

    if (diagnostic) {
      logOrchestralDiagnostic({
        ...diagnostic,
        eligibilityReason: diagnostic.eligibilityReason ?? diagnostic.code,
        category: diagnostic.category,
      });
      onRenderFailure?.(diagnostic);
    }
  }, [document, model, notesByStaff, onRenderFailure, pagePlans, safePage]);

  useEffect(() => {
    renderPage();
  }, [renderPage]);

  return (
    <div
      className="flex h-full min-h-[200px] flex-col bg-[#faf6ef]"
      data-renderer="orchestral-score-renderer"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#e0dbd2] bg-[#f5f0e8] px-3 py-2">
        <div className="min-w-0">
          <h2 className="text-xs font-bold tracking-wide text-[#3d3830]">
            Orchestral Full Score — {timeSignature}
          </h2>
          <p className="truncate text-[10px] text-[#777]">
            {model.staves.length} staves • Page View • read-only
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 0}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
          >
            ←
          </button>
          <span className="min-w-[2.5rem] text-center text-[10px] text-[#666]">
            {safePage + 1}/{pageCount}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
          >
            →
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 justify-center overflow-auto p-3">
        <div ref={containerRef} className="mx-auto bg-white shadow-sm" />
      </div>
    </div>
  );
}
