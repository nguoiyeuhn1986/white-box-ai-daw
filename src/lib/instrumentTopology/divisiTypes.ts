/**
 * Phase 3H.5 — Explicit divisi / unison structure model.
 * Voice identity never implies divisi; structures are explicit only.
 */

import type { Rational } from "@/types/scorePosition";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";

export type DivisiStructureId = string & {
  readonly __brand: "DivisiStructureId";
};

export function asDivisiStructureId(id: string): DivisiStructureId {
  return id as DivisiStructureId;
}

/**
 * Temporal score anchor (measure + rational position).
 * Reuses existing MeasureId / Rational — no staff/instrument here
 * (those live on DivisiStructure).
 */
export type ScorePositionAnchor = {
  measureId: MeasureId;
  position: Rational;
};

export type DivisiMode =
  | "divisi"
  | "a2"
  | "a3"
  | "soloTutti"
  | "unis";

/**
 * Canonical explicit divisi topology record.
 * Never create permanent duplicate instruments for ordinary divisi.
 */
export type DivisiStructure = {
  id: DivisiStructureId;
  instrumentId: InstrumentId;
  start: ScorePositionAnchor;
  /** Absent = open-ended until return-to-unison. */
  end?: ScorePositionAnchor;
  sourceStaffId: StaffId;
  divisionStaffIds: StaffId[];
  /** Semantic text labels (not instrument IDs). */
  labels: string[];
  mode: DivisiMode;
};

export type DivisiVoiceToStaffMapping = {
  voiceId: VoiceId;
  /** Index into divisionStaffIds (0-based). */
  divisionStaffIndex: number;
};

export type DivisiNoteDistributionPolicy =
  | { kind: "createEmptyDivisionStaves" }
  | {
      kind: "mapSelectedVoicesToDivisionStaves";
      voiceToStaffMapping: readonly DivisiVoiceToStaffMapping[];
    };

export type ReturnToUnisonContentPolicy =
  | "requireEmptyDivisionStaves"
  | "mapDivisionStavesToSource"
  | "keepDivisionStavesHidden";

export type RemoveDivisiContentPolicy =
  | "requireEmpty"
  | "mapToSource"
  | "deleteContents";

export function cloneScorePositionAnchor(
  anchor: ScorePositionAnchor
): ScorePositionAnchor {
  return {
    measureId: anchor.measureId,
    position: {
      numerator: anchor.position.numerator,
      denominator: anchor.position.denominator,
    },
  };
}

export function cloneDivisiStructure(
  structure: DivisiStructure
): DivisiStructure {
  return {
    id: structure.id,
    instrumentId: structure.instrumentId,
    start: cloneScorePositionAnchor(structure.start),
    end: structure.end
      ? cloneScorePositionAnchor(structure.end)
      : undefined,
    sourceStaffId: structure.sourceStaffId,
    divisionStaffIds: [...structure.divisionStaffIds],
    labels: [...structure.labels],
    mode: structure.mode,
  };
}

/** Compare two rationals: negative if a < b. */
export function compareRational(
  a: Rational,
  b: Rational
): number {
  const left = a.numerator * b.denominator;
  const right = b.numerator * a.denominator;
  return left === right ? 0 : left < right ? -1 : 1;
}

/**
 * Compare temporal anchors. Optional measureOrder maps measureId → ordinal.
 * Falls back to lexicographic measureId when order is omitted.
 */
export function compareScorePositionAnchors(
  a: ScorePositionAnchor,
  b: ScorePositionAnchor,
  measureOrder?: ReadonlyMap<string, number>
): number {
  const aOrd = measureOrder?.get(String(a.measureId));
  const bOrd = measureOrder?.get(String(b.measureId));
  if (aOrd !== undefined && bOrd !== undefined && aOrd !== bOrd) {
    return aOrd < bOrd ? -1 : 1;
  }
  const byMeasure = String(a.measureId).localeCompare(String(b.measureId));
  if (byMeasure !== 0) return byMeasure;
  return compareRational(a.position, b.position);
}

/**
 * True when [start, end) ranges overlap incompatibly (half-open end).
 * Open-ended (no end) extends to +∞.
 */
export function divisiRangesOverlap(input: {
  aStart: ScorePositionAnchor;
  aEnd?: ScorePositionAnchor;
  bStart: ScorePositionAnchor;
  bEnd?: ScorePositionAnchor;
  measureOrder?: ReadonlyMap<string, number>;
}): boolean {
  const { aStart, aEnd, bStart, bEnd, measureOrder } = input;
  // a starts before b ends AND b starts before a ends
  const bEndsAfterAStart =
    !bEnd || compareScorePositionAnchors(aStart, bEnd, measureOrder) < 0;
  const aEndsAfterBStart =
    !aEnd || compareScorePositionAnchors(bStart, aEnd, measureOrder) < 0;
  return bEndsAfterAStart && aEndsAfterBStart;
}

export function defaultDivisiLabels(
  mode: Exclude<DivisiMode, "unis">,
  count: number
): string[] {
  if (mode === "soloTutti") return ["solo", "tutti"];
  if (mode === "a2") return ["div. I", "div. II"];
  if (mode === "a3") return ["div. I", "div. II", "div. III"];
  return Array.from({ length: count }, (_, i) => `div. ${i + 1}`);
}

export function divisionStaffCountForMode(
  mode: Exclude<DivisiMode, "unis">,
  divisiCount?: number
): number | null {
  if (mode === "a2") return 2;
  if (mode === "a3") return 3;
  if (mode === "soloTutti") return 2;
  if (divisiCount === undefined || divisiCount < 2) return null;
  return divisiCount;
}
