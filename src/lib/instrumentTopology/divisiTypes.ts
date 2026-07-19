/**
 * Phase 3H.5 / 4.4 — Explicit divisi / unison / section-playing structure model.
 * Voice identity never implies divisi; structures are explicit only.
 * Phase 4.4 adds section-playing modes and semantics-only spans (no auto redistribution).
 */

import type { Rational } from "@/types/scorePosition";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";

export type DivisiStructureId = string & {
  readonly __brand: "DivisiStructureId";
};

export function asDivisiStructureId(id: string): DivisiStructureId {
  return id as DivisiStructureId;
}

/**
 * Temporal score anchor (measure + rational position).
 * Same shape as GlobalRationalPosition — reuse for section spans.
 */
export type ScorePositionAnchor = {
  measureId: MeasureId;
  position: Rational;
};

/** Phase 4.4 — Canonical section-playing vocabulary. */
export type SectionPlayingMode =
  | "unison"
  | "divisi"
  | "solo"
  | "tutti"
  | "a2"
  | "a3"
  | "a4";

/**
 * Persisted mode on DivisiStructure.
 * Includes legacy `unis` / `soloTutti` plus Phase 4.4 SectionPlayingMode.
 */
export type DivisiMode =
  | SectionPlayingMode
  | "unis"
  | "soloTutti";

export type SectionLabelPolicy = {
  /** Prefer abbreviated engraving labels (div. / unis.). */
  abbreviation?: boolean;
  customLabel?: string;
  showAtSystemStart?: boolean;
};

export type DivisiAssignmentLane = {
  laneId: string;
  staffId?: StaffId;
  voiceIds?: VoiceId[];
  label?: string;
};

/** Explicit desk/section lane assignment — never inferred from pitch. */
export type DivisiAssignment = {
  lanes: DivisiAssignmentLane[];
};

/**
 * Canonical explicit divisi / section-mode topology record.
 * Never create permanent duplicate instruments for ordinary divisi.
 *
 * Phase 4.4 `semanticsOnly`: span is a notation directive only —
 * no staff minting, no note redistribution.
 */
export type DivisiStructure = {
  id: DivisiStructureId;
  instrumentId: InstrumentId;
  start: ScorePositionAnchor;
  /** Absent = open-ended until return-to-unison / end set. */
  end?: ScorePositionAnchor;
  sourceStaffId: StaffId;
  divisionStaffIds: StaffId[];
  /** Semantic text labels (not instrument IDs). */
  labels: string[];
  mode: DivisiMode;
  /** Phase 4.4 — explicit lane assignment. */
  assignment?: DivisiAssignment;
  labelPolicy?: SectionLabelPolicy;
  /**
   * Phase 4.4 — semantic section-mode span (no staff create/delete,
   * no automatic note movement).
   */
  semanticsOnly?: boolean;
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

export function cloneDivisiAssignment(
  assignment: DivisiAssignment
): DivisiAssignment {
  return {
    lanes: assignment.lanes.map((lane) => ({
      laneId: lane.laneId,
      staffId: lane.staffId,
      voiceIds: lane.voiceIds ? [...lane.voiceIds] : undefined,
      label: lane.label,
    })),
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
    assignment: structure.assignment
      ? cloneDivisiAssignment(structure.assignment)
      : undefined,
    labelPolicy: structure.labelPolicy
      ? {
          abbreviation: structure.labelPolicy.abbreviation,
          customLabel: structure.labelPolicy.customLabel,
          showAtSystemStart: structure.labelPolicy.showAtSystemStart,
        }
      : undefined,
    semanticsOnly: structure.semanticsOnly,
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
  const bEndsAfterAStart =
    !bEnd || compareScorePositionAnchors(aStart, bEnd, measureOrder) < 0;
  const aEndsAfterBStart =
    !aEnd || compareScorePositionAnchors(bStart, aEnd, measureOrder) < 0;
  return bEndsAfterAStart && aEndsAfterBStart;
}

export function normalizeSectionPlayingMode(
  mode: DivisiMode
): SectionPlayingMode {
  if (mode === "unis") return "unison";
  if (mode === "soloTutti") return "solo";
  return mode;
}

export function toPersistedDivisiMode(mode: SectionPlayingMode): DivisiMode {
  return mode === "unison" ? "unis" : mode;
}

export function isSectionPlayingMode(mode: string): mode is SectionPlayingMode {
  return (
    mode === "unison" ||
    mode === "divisi" ||
    mode === "solo" ||
    mode === "tutti" ||
    mode === "a2" ||
    mode === "a3" ||
    mode === "a4"
  );
}

export function defaultDivisiLabels(
  mode: Exclude<DivisiMode, "unis" | "unison">,
  count: number
): string[] {
  if (mode === "soloTutti") return ["solo", "tutti"];
  if (mode === "solo") return ["solo"];
  if (mode === "tutti") return ["tutti"];
  if (mode === "a2") return ["div. I", "div. II"];
  if (mode === "a3") return ["div. I", "div. II", "div. III"];
  if (mode === "a4") return ["div. I", "div. II", "div. III", "div. IV"];
  return Array.from({ length: count }, (_, i) => `div. ${i + 1}`);
}

export function divisionStaffCountForMode(
  mode: Exclude<DivisiMode, "unis" | "unison">,
  divisiCount?: number
): number | null {
  if (mode === "a2") return 2;
  if (mode === "a3") return 3;
  if (mode === "a4") return 4;
  if (mode === "soloTutti") return 2;
  if (mode === "solo" || mode === "tutti") return 1;
  if (divisiCount === undefined || divisiCount < 2) return null;
  return divisiCount;
}

/** Modes that split the section across lanes (affects condensing). */
export function isSplittingSectionMode(mode: DivisiMode): boolean {
  const normalized = normalizeSectionPlayingMode(mode);
  return (
    normalized === "divisi" ||
    normalized === "a2" ||
    normalized === "a3" ||
    normalized === "a4"
  );
}

export function staffIdsForDivisiStructure(
  structure: DivisiStructure
): StaffId[] {
  const ids = [structure.sourceStaffId, ...structure.divisionStaffIds];
  const seen = new Set<string>();
  const out: StaffId[] = [];
  for (const id of ids) {
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }
  return out;
}

export function scoreAnchorFromGlobal(
  position: GlobalRationalPosition
): ScorePositionAnchor {
  return cloneScorePositionAnchor(position);
}
