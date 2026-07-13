/**
 * Phase 2F.6A — Deterministic performance-mark IDs.
 * Chord / arpeggio note IDs are sorted before hashing.
 * Selection order never participates.
 */

import { stableHash } from "@/lib/orchestralScore/id/hashIds";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import { normalizeArticulationTarget } from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
  asTremoloId,
  normalizeArpeggioNoteIds,
  type ArpeggioDirection,
  type ArpeggioId,
  type ArpeggioStyle,
  type GlissandoId,
  type GlissandoKind,
  type GlissandoLineStyle,
  type OttavaKind,
  type OttavaSpanId,
  type PedalKind,
  type PedalSpanId,
  type PedalStyle,
  type PitchedEventTarget,
  type TremoloId,
  type TremoloStrokes,
} from "@/types/performanceMarks";

function sortedNoteIdStrings(
  noteIds: readonly (NoteId | string)[]
): string[] {
  return [...noteIds].map(String).sort();
}

function rationalKey(position: Rational): string {
  const n = normalizeRational(position);
  return `${n.numerator}/${n.denominator}`;
}

function anchorKey(input: {
  instrumentId: InstrumentId | string;
  staffId: StaffId | string;
  measureId: MeasureId | string;
  position: Rational;
}): string {
  return [
    String(input.instrumentId),
    String(input.staffId),
    String(input.measureId),
    rationalKey(input.position),
  ].join(":");
}

function targetKey(target: PitchedEventTarget): string {
  const normalized = normalizeArticulationTarget(target);
  if (normalized.type === "note") {
    return `note:${String(normalized.noteId)}`;
  }
  return `chord:${sortedNoteIdStrings(normalized.noteIds).join(",")}`;
}

export function buildStablePedalSpanId(
  instrumentId: InstrumentId | string,
  staffId: StaffId | string,
  startMeasureId: MeasureId | string,
  startPosition: Rational,
  endMeasureId: MeasureId | string,
  endPosition: Rational,
  kind: PedalKind,
  style: PedalStyle = "line"
): PedalSpanId {
  return asPedalSpanId(
    stableHash(
      "performance-pedal",
      kind,
      style,
      String(instrumentId),
      String(staffId),
      anchorKey({
        instrumentId,
        staffId,
        measureId: startMeasureId,
        position: startPosition,
      }),
      anchorKey({
        instrumentId,
        staffId,
        measureId: endMeasureId,
        position: endPosition,
      })
    )
  );
}

export function buildStableOttavaSpanId(
  instrumentId: InstrumentId | string,
  staffId: StaffId | string,
  startMeasureId: MeasureId | string,
  startPosition: Rational,
  endMeasureId: MeasureId | string,
  endPosition: Rational,
  kind: OttavaKind
): OttavaSpanId {
  return asOttavaSpanId(
    stableHash(
      "performance-ottava",
      kind,
      String(instrumentId),
      String(staffId),
      anchorKey({
        instrumentId,
        staffId,
        measureId: startMeasureId,
        position: startPosition,
      }),
      anchorKey({
        instrumentId,
        staffId,
        measureId: endMeasureId,
        position: endPosition,
      })
    )
  );
}

export function buildStableSingleTremoloId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  target: PitchedEventTarget,
  strokes: TremoloStrokes
): TremoloId {
  return asTremoloId(
    stableHash(
      "performance-tremolo-single",
      String(instrumentId),
      String(voiceId),
      String(strokes),
      targetKey(target)
    )
  );
}

export function buildStableBetweenTremoloId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  firstTarget: PitchedEventTarget,
  secondTarget: PitchedEventTarget,
  strokes: TremoloStrokes
): TremoloId {
  return asTremoloId(
    stableHash(
      "performance-tremolo-between",
      String(instrumentId),
      String(voiceId),
      String(strokes),
      targetKey(firstTarget),
      targetKey(secondTarget)
    )
  );
}

export function buildStableArpeggioId(
  instrumentId: InstrumentId | string,
  targetNoteIds: readonly (NoteId | string)[],
  direction: ArpeggioDirection,
  style: ArpeggioStyle,
  spansStaves: boolean
): ArpeggioId {
  const sorted = normalizeArpeggioNoteIds(targetNoteIds);
  return asArpeggioId(
    stableHash(
      "performance-arpeggio",
      String(instrumentId),
      direction,
      style,
      spansStaves ? "cross" : "single",
      ...sorted.map(String)
    )
  );
}

export function buildStableGlissandoId(
  instrumentId: InstrumentId | string,
  fromNoteId: NoteId | string,
  toNoteId: NoteId | string,
  kind: GlissandoKind,
  lineStyle: GlissandoLineStyle = "wavy"
): GlissandoId {
  return asGlissandoId(
    stableHash(
      "performance-glissando",
      kind,
      lineStyle,
      String(instrumentId),
      String(fromNoteId),
      String(toNoteId)
    )
  );
}
