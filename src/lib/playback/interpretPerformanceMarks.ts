/**
 * Phase 6.3 — Performance mark interpretation (pedal, ottava, tremolo, arpeggio, glissando).
 */

import type { NoteId } from "@/types/orchestralScore";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type {
  ArpeggioDirection,
  PedalKind,
  TremoloMark,
} from "@/types/performanceMarks";
import type { MeasureId } from "@/types/orchestralScore";
import type {
  GlobalRationalPosition,
  TimelineDurationTopology,
} from "@/lib/structuralEditing/timelineTypes";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import { normalizeRational, compareRational } from "@/lib/orchestralScore/position/rational";
import { convertGlobalPositionToAbsoluteRational } from "@/lib/structuralEditing/timelineRemap";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import { createOttavaSemanticMarker } from "./ottavaInterpretation";
import type {
  PlaybackControlEvent,
  PlaybackPedalEvent,
  RationalScoreOffset,
} from "./types";
import type {
  InterpretedArpeggioParams,
  InterpretedGlissandoParams,
  InterpretedOttavaParams,
  InterpretedPedalParams,
  InterpretedTremoloParams,
  PlaybackOrnamentPolicy,
} from "./interpretationTypes";

function compareOffsets(a: RationalScoreOffset, b: RationalScoreOffset): number {
  return compareRational(normalizeRational(a), normalizeRational(b));
}

function spanOffset(
  anchor: { measureId: string; position: RationalScoreOffset },
  topology: TimelineDurationTopology
): RationalScoreOffset | null {
  const abs = convertGlobalPositionToAbsoluteRational(
    { measureId: anchor.measureId as import("@/types/orchestralScore").MeasureId, position: anchor.position },
    topology
  );
  return abs.ok ? normalizeRational(abs.absolute.absolute) : null;
}

export function resolvePedalFromControlEvents(
  controlEvents: readonly PlaybackControlEvent[],
  offset: RationalScoreOffset
): InterpretedPedalParams | undefined {
  for (const event of controlEvents) {
    if (event.controlKind !== "pedal") continue;
    const pedal = event as PlaybackPedalEvent;
    if (
      compareOffsets(offset, pedal.startOffset) >= 0 &&
      compareOffsets(offset, pedal.endOffset) <= 0
    ) {
      return Object.freeze({
        kind: pedal.kind,
        engaged: true,
      });
    }
  }
  return undefined;
}

export function resolvePedalAtOffset(
  performanceMarks: PerformanceMarkState | undefined,
  offset: RationalScoreOffset,
  topology: TimelineDurationTopology
): InterpretedPedalParams | undefined {
  if (!performanceMarks) return undefined;
  for (const pedal of Object.values(performanceMarks.pedals)) {
    const startOff = spanOffset(pedal.start, topology);
    const endOff = spanOffset(pedal.end, topology);
    if (!startOff || !endOff) continue;
    if (compareOffsets(offset, startOff) >= 0 && compareOffsets(offset, endOff) <= 0) {
      return Object.freeze({
        kind: pedal.kind as PedalKind,
        engaged: true,
      });
    }
  }
  return undefined;
}

export function resolveOttavaAtGlobalPosition(
  performanceMarks: PerformanceMarkState | undefined,
  position: GlobalRationalPosition,
  measureOrder: readonly MeasureId[]
): InterpretedOttavaParams | undefined {
  if (!performanceMarks) return undefined;
  for (const ottava of Object.values(performanceMarks.ottavas)) {
    const start: GlobalRationalPosition = {
      measureId: ottava.start.measureId,
      position: normalizeRational(ottava.start.position),
    };
    const end: GlobalRationalPosition = {
      measureId: ottava.end.measureId,
      position: normalizeRational(ottava.end.position),
    };
    const order = measureOrder.map(String);
    const startCmp = comparePositionsCanonical(position, start, order);
    const endCmp = comparePositionsCanonical(position, end, order);
    if (startCmp >= 0 && endCmp <= 0) {
      return createOttavaSemanticMarker(ottava.kind);
    }
  }
  return undefined;
}

export function resolveOttavaAtOffset(
  performanceMarks: PerformanceMarkState | undefined,
  offset: RationalScoreOffset,
  topology: TimelineDurationTopology
): InterpretedOttavaParams | undefined {
  if (!performanceMarks) return undefined;
  for (const ottava of Object.values(performanceMarks.ottavas)) {
    const startOff = spanOffset(ottava.start, topology);
    const endOff = spanOffset(ottava.end, topology);
    if (!startOff || !endOff) continue;
    if (compareOffsets(offset, startOff) >= 0 && compareOffsets(offset, endOff) <= 0) {
      return createOttavaSemanticMarker(ottava.kind);
    }
  }
  return undefined;
}

function noteInTarget(
  noteId: NoteId,
  target: { type: "note"; noteId: NoteId } | { type: "chord"; noteIds: NoteId[] }
): boolean {
  if (target.type === "note") return String(target.noteId) === String(noteId);
  return target.noteIds.some((id) => String(id) === String(noteId));
}

export function resolveTremoloForNote(
  performanceMarks: PerformanceMarkState | undefined,
  noteId: NoteId,
  policy: PlaybackOrnamentPolicy
): InterpretedTremoloParams | undefined {
  if (!performanceMarks) return undefined;
  const marks = Object.values(performanceMarks.tremolos) as TremoloMark[];

  for (const mark of marks) {
    if (
      mark.mark === "betweenTremolo" &&
      (noteInTarget(noteId, mark.firstTarget) ||
        noteInTarget(noteId, mark.secondTarget))
    ) {
      return Object.freeze({
        strokes: mark.strokes,
        rateHz: policy.tremoloRateHz,
        mode: "between" as const,
        measured: true,
      });
    }
  }

  for (const mark of marks) {
    if (mark.mark === "singleTremolo" && noteInTarget(noteId, mark.target)) {
      return Object.freeze({
        strokes: mark.strokes,
        rateHz: policy.tremoloRateHz,
        mode: "single" as const,
        measured: mark.strokes >= 2,
      });
    }
  }

  return undefined;
}

function buildArpeggioAttackOffsets(
  noteCount: number,
  spreadMs: number,
  direction: ArpeggioDirection
): readonly number[] {
  if (noteCount <= 1) return Object.freeze([0]);
  const offsets: number[] = [];
  for (let i = 0; i < noteCount; i += 1) {
    const t = noteCount === 1 ? 0 : i / (noteCount - 1);
    const ms =
      direction === "down"
        ? spreadMs * (1 - t)
        : direction === "up"
          ? spreadMs * t
          : spreadMs * t;
    offsets.push(Math.round(ms));
  }
  return Object.freeze(offsets);
}

export function resolveArpeggioForNote(
  performanceMarks: PerformanceMarkState | undefined,
  noteId: NoteId,
  policy: PlaybackOrnamentPolicy,
  diagnostics: PlaybackDiagnostic[]
): InterpretedArpeggioParams | undefined {
  if (!performanceMarks) return undefined;
  for (const arp of Object.values(performanceMarks.arpeggios)) {
    if (!arp.targetNoteIds.some((id) => String(id) === String(noteId))) {
      continue;
    }
    const spreadMs = Math.min(policy.arpeggioSpreadMs, policy.arpeggioMaxSpreadMs);
    if (spreadMs <= 0 || spreadMs > policy.arpeggioMaxSpreadMs) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ARPEGGIO_SPREAD_INVALID,
          "warning",
          `Arpeggio "${String(arp.id)}" spread invalid`,
          [String(arp.id)]
        )
      );
      return undefined;
    }
    const index = arp.targetNoteIds.findIndex(
      (id) => String(id) === String(noteId)
    );
    const attackOffsetsMs = buildArpeggioAttackOffsets(
      arp.targetNoteIds.length,
      spreadMs,
      arp.direction
    );
    return Object.freeze({
      direction: arp.direction,
      spreadMs,
      attackOffsetsMs,
      ...(index >= 0 ? {} : {}),
    });
  }
  return undefined;
}

export function resolveGlissandoForNote(
  performanceMarks: PerformanceMarkState | undefined,
  noteId: NoteId,
  notePitchById: ReadonlyMap<string, CanonicalPitch>,
  policy: PlaybackOrnamentPolicy,
  diagnostics: PlaybackDiagnostic[]
): InterpretedGlissandoParams | undefined {
  if (!performanceMarks) return undefined;
  for (const gliss of Object.values(performanceMarks.glissandos)) {
    const from = String(gliss.fromNoteId);
    const to = String(gliss.toNoteId);
    if (from !== String(noteId) && to !== String(noteId)) continue;
    const targetId = from === String(noteId) ? to : from;
    const targetPitch = notePitchById.get(targetId);
    if (!targetPitch) continue;

    if (!policy.glissandoSupported) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_GLISSANDO_UNSUPPORTED,
          "info",
          `Glissando "${String(gliss.id)}" unsupported by profile`,
          [String(gliss.id)]
        )
      );
      return Object.freeze({
        kind: gliss.kind,
        targetPitch,
        curve: policy.glissandoCurve,
        transitionIntent: "unsupported" as const,
      });
    }

    return Object.freeze({
      kind: gliss.kind,
      targetPitch,
      curve: policy.glissandoCurve,
      transitionIntent:
        gliss.kind === "portamento" ? ("continuous" as const) : ("stepped" as const),
    });
  }
  return undefined;
}
