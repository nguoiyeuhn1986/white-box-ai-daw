/**
 * Phase 6.3 — Performance mark interpretation (pedal, ottava, tremolo, arpeggio, glissando).
 */

import type { NoteId } from "@/types/orchestralScore";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import { displaceCanonicalPitchOctave } from "@/lib/fullScoreGeneration/registerPitchMath";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type {
  OttavaKind,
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

export function ottavaOctaveDisplacement(kind: OttavaKind): number {
  switch (kind) {
    case "8va":
      return 1;
    case "8vb":
      return -1;
    case "15ma":
      return 2;
    case "15mb":
      return -2;
  }
}

export function ottavaSemitoneShift(kind: OttavaKind): number {
  return ottavaOctaveDisplacement(kind) * 12;
}

export function applyOttavaToPitch(
  pitch: CanonicalPitch,
  ottava: InterpretedOttavaParams
): CanonicalPitch {
  const displacement = ottavaOctaveDisplacement(ottava.kind);
  if (displacement === 0) return pitch;
  return displaceCanonicalPitchOctave(pitch, displacement);
}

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
      return Object.freeze({
        kind: ottava.kind,
        semitoneShift: ottavaSemitoneShift(ottava.kind),
      });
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
      return Object.freeze({
        kind: ottava.kind,
        semitoneShift: ottavaSemitoneShift(ottava.kind),
      });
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
  for (const mark of Object.values(performanceMarks.tremolos) as TremoloMark[]) {
    if (mark.mark === "singleTremolo" && noteInTarget(noteId, mark.target)) {
      return Object.freeze({
        strokes: mark.strokes,
        rateHz: policy.tremoloRateHz,
      });
    }
    if (
      mark.mark === "betweenTremolo" &&
      (noteInTarget(noteId, mark.firstTarget) ||
        noteInTarget(noteId, mark.secondTarget))
    ) {
      return Object.freeze({
        strokes: mark.strokes,
        rateHz: policy.tremoloRateHz,
      });
    }
  }
  return undefined;
}

export function resolveArpeggioForNote(
  performanceMarks: PerformanceMarkState | undefined,
  noteId: NoteId,
  policy: PlaybackOrnamentPolicy
): InterpretedArpeggioParams | undefined {
  if (!performanceMarks) return undefined;
  for (const arp of Object.values(performanceMarks.arpeggios)) {
    if (arp.targetNoteIds.some((id) => String(id) === String(noteId))) {
      return Object.freeze({
        direction: arp.direction,
        spreadMs: policy.arpeggioSpreadMs,
      });
    }
  }
  return undefined;
}

export function resolveGlissandoForNote(
  performanceMarks: PerformanceMarkState | undefined,
  noteId: NoteId,
  notePitchById: ReadonlyMap<string, CanonicalPitch>,
  policy: PlaybackOrnamentPolicy
): InterpretedGlissandoParams | undefined {
  if (!performanceMarks) return undefined;
  for (const gliss of Object.values(performanceMarks.glissandos)) {
    const from = String(gliss.fromNoteId);
    const to = String(gliss.toNoteId);
    if (from !== String(noteId) && to !== String(noteId)) continue;
    const targetId = from === String(noteId) ? to : from;
    const targetPitch = notePitchById.get(targetId);
    if (!targetPitch) continue;
    return Object.freeze({
      kind: gliss.kind,
      targetPitch,
      curve: policy.glissandoCurve,
    });
  }
  return undefined;
}
