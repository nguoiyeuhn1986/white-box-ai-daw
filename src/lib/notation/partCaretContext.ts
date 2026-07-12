import type { ClefType, MeasureId, StaffId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ScoreInputCaret, ScoreInputClef, ScoreVoice } from "@/types/scoreEditMode";
import type { LegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { pitchFromStaffLine } from "@/lib/notationUtils";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";

/**
 * Phase 2F.2D — physical staff identity for Current Part caret.
 * Clef may change without changing staffId / staffIndex.
 */
export type PartCaretContext = {
  instrumentId: string;
  staffId: StaffId;
  staffIndex: number;
  clef: ClefType;
  measureId?: MeasureId;
  beat?: Rational;
};

export type PartCaretDocument = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings" | "timeline"
>;

export function beatToRational(beatInMeasure: number): Rational {
  // Quarter-grid beats → /4 whole-note units (beat 1 = 1/4).
  const quarters = Math.round(beatInMeasure * 4);
  return { numerator: quarters, denominator: 16 };
}

export function primaryPartCaretContext(
  instrumentId: string,
  layout: LegacyPartStaffLayout,
  document: PartCaretDocument | null
): PartCaretContext | null {
  const primary = layout.staves[0];
  if (!primary) return null;
  const staffId = document
    ? findStaffForLegacyInstrument(document, instrumentId, primary.staffIndex)
    : undefined;
  if (!staffId) return null;
  return {
    instrumentId,
    staffId,
    staffIndex: primary.staffIndex,
    clef: primary.clef,
  };
}

export function partCaretFromStaffHit(input: {
  instrumentId: string;
  staffId: StaffId;
  staffIndex: number;
  clef: ClefType;
  measureIndex: number;
  beatInMeasure: number;
  document?: PartCaretDocument | null;
}): PartCaretContext {
  const measureId = input.document?.timeline.measures.find(
    (measure) => measure.order === input.measureIndex
  )?.id;
  return {
    instrumentId: input.instrumentId,
    staffId: input.staffId,
    staffIndex: input.staffIndex,
    clef: input.clef,
    measureId,
    beat: beatToRational(input.beatInMeasure),
  };
}

/** Clef change updates clef only — staff identity stays put. */
export function partCaretWithClef(
  caret: PartCaretContext,
  clef: ClefType
): PartCaretContext {
  return { ...caret, clef };
}

export function partCaretWithStaff(
  caret: PartCaretContext,
  staff: { staffId: StaffId; staffIndex: number; clef: ClefType }
): PartCaretContext {
  return {
    ...caret,
    staffId: staff.staffId,
    staffIndex: staff.staffIndex,
    clef: staff.clef,
  };
}

export function scoreInputCaretFromPartContext(
  context: PartCaretContext,
  extras: {
    measure: number;
    beatInMeasure: number;
    pitch: string;
    voice?: ScoreVoice;
  }
): ScoreInputCaret {
  return {
    measure: extras.measure,
    beatInMeasure: extras.beatInMeasure,
    clef: context.clef as ScoreInputClef,
    pitch: extras.pitch,
    voice: extras.voice ?? 1,
    staffId: context.staffId,
    staffIndex: context.staffIndex,
    instrumentId: context.instrumentId,
  };
}

export function defaultScoreInputCaretForPart(
  instrumentId: string,
  layout: LegacyPartStaffLayout,
  document: PartCaretDocument | null
): ScoreInputCaret {
  const primary = layout.staves[0];
  const clef = (primary?.clef ?? "treble") as ScoreInputClef;
  const staffIndex = primary?.staffIndex ?? 0;
  const staffId = document
    ? findStaffForLegacyInstrument(document, instrumentId, staffIndex)
    : undefined;
  return {
    measure: 0,
    beatInMeasure: 0,
    clef,
    pitch: pitchFromStaffLine(2, clef),
    voice: 1,
    staffId,
    staffIndex,
    instrumentId,
  };
}
