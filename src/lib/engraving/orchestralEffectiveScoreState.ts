import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreEventsState } from "@/types/scoreEvents";
import { legacyGlobalsFromScoreEvents } from "@/lib/scoreEvents";
import { resolveScoreEventsForRender } from "@/lib/engraving/renderScoreEventResolver";
import { resolveEffectiveScoreEventsForMeasure } from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import type { OrchestralRenderSource } from "@/lib/engraving/orchestralToolbarCommandPolicy";

export type EffectiveScoreLevelState = {
  key: string;
  tempo: number;
  timeSignature: string;
  tempoText?: string;
};

/**
 * Effective measure-0 score-level state from live legacy score events
 * (canonical store plane for Key / Tempo / Meter).
 */
export function effectiveScoreLevelFromLegacyEvents(
  scoreEvents: ScoreEventsState
): EffectiveScoreLevelState {
  const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
  return {
    key: legacy.key,
    tempo: legacy.tempo,
    timeSignature: legacy.timeSignature,
    tempoText: legacy.tempoText,
  };
}

/**
 * Effective measure-0 score-level state from an orchestral document's
 * materialized score events (used for fixture override + render plane).
 */
export function effectiveScoreLevelFromDocument(
  document: OrchestralScoreDocument | null | undefined
): EffectiveScoreLevelState | null {
  if (!document) return null;
  const measures = document.timeline.measures;
  if (measures.length === 0) {
    return { key: "C", tempo: 120, timeSignature: "4/4" };
  }
  const renderEvents = resolveScoreEventsForRender(document);
  const firstOrder = [...measures].sort((a, b) => a.order - b.order)[0]?.order ?? 0;
  const effective = resolveEffectiveScoreEventsForMeasure(
    renderEvents,
    firstOrder,
    measures
  );

  let tempoBpm = 120;
  for (const entry of renderEvents) {
    const measure = measures.find((m) => m.id === entry.effectiveAtMeasureId);
    if (!measure || measure.order > firstOrder) continue;
    if (entry.event.type === "tempo") {
      const bpm = entry.event.payload.bpm;
      if (typeof bpm === "number" && Number.isFinite(bpm)) {
        tempoBpm = bpm;
      }
    }
  }

  return {
    key: effective.keySignature ?? "C",
    tempo: tempoBpm,
    timeSignature: effective.timeSignature ?? "4/4",
    tempoText:
      effective.tempoText && !/^\d+$/.test(effective.tempoText)
        ? effective.tempoText
        : undefined,
  };
}

/**
 * Single source of truth for what the Key / Tempo / Meter UI must display
 * when the orchestral Full Score surface is active.
 */
export function resolveToolbarEffectiveScoreState(input: {
  renderSource: OrchestralRenderSource;
  liveScoreEvents: ScoreEventsState;
  renderDocument: OrchestralScoreDocument | null | undefined;
}): EffectiveScoreLevelState {
  if (input.renderSource === "fixture-override") {
    return (
      effectiveScoreLevelFromDocument(input.renderDocument) ??
      effectiveScoreLevelFromLegacyEvents(input.liveScoreEvents)
    );
  }
  return effectiveScoreLevelFromLegacyEvents(input.liveScoreEvents);
}
