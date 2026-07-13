/**
 * Phase 2F.5A — Deterministic expressive mark IDs.
 * Chord note IDs are sorted before hashing. Selection order never participates.
 */

import { stableHash } from "@/lib/orchestralScore/id/hashIds";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  asArticulationId,
  asDynamicMarkId,
  asExpressionTextId,
  asHairpinId,
  normalizeArticulationTarget,
  type ArticulationId,
  type ArticulationKind,
  type ArticulationTarget,
  type DynamicKind,
  type DynamicMarkId,
  type ExpressionTextCategory,
  type ExpressionTextId,
  type HairpinId,
  type HairpinKind,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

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

export function buildStableArticulationId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  target: ArticulationTarget,
  kind: ArticulationKind
): ArticulationId {
  const normalized = normalizeArticulationTarget(target);
  const noteIds =
    normalized.type === "note"
      ? [String(normalized.noteId)]
      : sortedNoteIdStrings(normalized.noteIds);
  return asArticulationId(
    stableHash(
      String(instrumentId),
      String(voiceId),
      "expressive-articulation",
      kind,
      normalized.type,
      ...noteIds
    )
  );
}

export function buildStableDynamicMarkId(
  instrumentId: InstrumentId | string,
  staffId: StaffId | string,
  measureId: MeasureId | string,
  position: Rational,
  kind: DynamicKind
): DynamicMarkId {
  return asDynamicMarkId(
    stableHash(
      "expressive-dynamic",
      kind,
      anchorKey({ instrumentId, staffId, measureId, position })
    )
  );
}

export function buildStableHairpinId(
  instrumentId: InstrumentId | string,
  staffId: StaffId | string,
  startMeasureId: MeasureId | string,
  startPosition: Rational,
  endMeasureId: MeasureId | string,
  endPosition: Rational,
  kind: HairpinKind
): HairpinId {
  return asHairpinId(
    stableHash(
      "expressive-hairpin",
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

export function buildStableExpressionTextId(
  instrumentId: InstrumentId | string,
  staffId: StaffId | string,
  measureId: MeasureId | string,
  position: Rational,
  category: ExpressionTextCategory,
  text: string,
  placement: MarkPlacement = "auto"
): ExpressionTextId {
  return asExpressionTextId(
    stableHash(
      "expressive-text",
      category,
      text.trim(),
      placement,
      anchorKey({ instrumentId, staffId, measureId, position })
    )
  );
}
