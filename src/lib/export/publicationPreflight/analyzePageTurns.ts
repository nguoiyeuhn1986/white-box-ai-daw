/**
 * Phase 7.6 — Part page-turn quality analysis (musical time, not playback).
 */

import type { CanonicalExportSnapshot } from "@/lib/export/types";
import type { PdfPageProjection } from "@/lib/export/pdf/types";
import { pageMeasureBeatRanges } from "./preflightContext";
import type { PageTurnQuality, PublicationPreflightPolicy } from "./types";

export type PageTurnAnalysis = {
  readonly pageNumber: number;
  readonly quality: PageTurnQuality;
  readonly silenceBeforeBeats: number;
  readonly silenceAfterBeats: number;
  readonly sustainedNoteCrossing: boolean;
  readonly pedalSpanCrossing: boolean;
  readonly ottavaSpanCrossing: boolean;
  readonly cueNearTurn: boolean;
  readonly instrumentChangeNearTurn: boolean;
};

function notesInBeatRange(
  snapshot: CanonicalExportSnapshot,
  startBeat: number,
  endBeat: number
): boolean {
  return snapshot.notation.notes.some(
    (note) => note.time >= startBeat - 1e-9 && note.time < endBeat - 1e-9
  );
}

function sustainedNoteCrosses(
  snapshot: CanonicalExportSnapshot,
  boundaryBeat: number
): boolean {
  return snapshot.notation.notes.some(
    (note) =>
      note.time < boundaryBeat - 1e-9 &&
      note.time + note.duration > boundaryBeat + 1e-9
  );
}

function spanCrossesPageBoundary(
  snapshot: CanonicalExportSnapshot,
  currentMeasureIds: readonly string[],
  nextMeasureIds: readonly string[]
): { pedal: boolean; ottava: boolean } {
  const current = new Set(currentMeasureIds.map(String));
  const next = new Set(nextMeasureIds.map(String));
  const pedals = Object.values(snapshot.notation.performanceMarks?.pedals ?? {});
  const ottavas = Object.values(snapshot.notation.performanceMarks?.ottavas ?? {});
  const pedal = pedals.some((mark) => {
    const start = String(mark.start.measureId);
    const end = String(mark.end.measureId);
    return current.has(start) && (next.has(end) || !current.has(end));
  });
  const ottava = ottavas.some((mark) => {
    const start = String(mark.start.measureId);
    const end = String(mark.end.measureId);
    return current.has(start) && (next.has(end) || !current.has(end));
  });
  return { pedal, ottava };
}

export function analyzePageTurns(input: {
  snapshot: CanonicalExportSnapshot;
  pages: readonly PdfPageProjection[];
  policy: PublicationPreflightPolicy;
  surface: "fullScore" | "currentPart";
}): readonly PageTurnAnalysis[] {
  if (input.surface !== "currentPart" || input.pages.length < 2) {
    return Object.freeze([]);
  }

  const ranges = pageMeasureBeatRanges(input.pages, input.snapshot);
  const minBefore = input.policy.minSilenceBeforePageTurnBeats ?? 2;
  const minAfter = input.policy.minSilenceAfterPageTurnBeats ?? 2;
  const analyses: PageTurnAnalysis[] = [];

  for (let i = 0; i < ranges.length - 1; i += 1) {
    const current = ranges[i]!;
    const next = ranges[i + 1]!;
    const boundaryBeat = current.endBeat;
    const silenceBefore = notesInBeatRange(
      input.snapshot,
      boundaryBeat - minBefore,
      boundaryBeat
    )
      ? 0
      : minBefore;
    const silenceAfter = notesInBeatRange(
      input.snapshot,
      boundaryBeat,
      boundaryBeat + minAfter
    )
      ? 0
      : minAfter;
    const sustained = sustainedNoteCrosses(input.snapshot, boundaryBeat);
    const crossingDuration = input.snapshot.notation.notes
      .filter(
        (note) =>
          note.time < boundaryBeat - 1e-9 &&
          note.time + note.duration > boundaryBeat + 1e-9
      )
      .reduce((max, note) => Math.max(max, note.duration), 0);
    const spans = spanCrossesPageBoundary(
      input.snapshot,
      current.measureIds,
      next.measureIds
    );
    const pedal = spans.pedal;
    const ottava = spans.ottava;

    const cueNearTurn = (input.snapshot.orchestralSemantics.cueDirectives ?? []).some(
      (cue) => {
        const measureId = String(cue.destinationRange.start.measureId);
        return (
          current.measureIds.includes(measureId) ||
          next.measureIds.includes(measureId)
        );
      }
    );

    const instrumentChangeNearTurn = (
      input.snapshot.orchestralSemantics.instrumentChanges ?? []
    ).some((change) => {
      const measureId = String(change.measureId);
      return (
        current.measureIds.includes(measureId) ||
        next.measureIds.includes(measureId)
      );
    });

    let quality: PageTurnQuality = "safe";
    if (
      sustained &&
      silenceBefore < minBefore &&
      silenceAfter < minAfter
    ) {
      quality = "impossible";
    } else if (sustained && crossingDuration >= minBefore + minAfter) {
      quality = "impossible";
    } else if (
      sustained ||
      pedal ||
      ottava ||
      silenceBefore < minBefore ||
      silenceAfter < minAfter
    ) {
      quality = "risky";
    } else if (cueNearTurn || instrumentChangeNearTurn) {
      quality = "acceptable";
    }

    analyses.push(
      Object.freeze({
        pageNumber: current.pageNumber,
        quality,
        silenceBeforeBeats: silenceBefore,
        silenceAfterBeats: silenceAfter,
        sustainedNoteCrossing: sustained,
        pedalSpanCrossing: pedal,
        ottavaSpanCrossing: ottava,
        cueNearTurn,
        instrumentChangeNearTurn,
      })
    );
  }

  return Object.freeze(analyses);
}
