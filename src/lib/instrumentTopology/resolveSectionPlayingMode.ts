/**
 * Phase 4.4 — Pure section-playing / divisi mode resolution.
 *
 * Labels are derived — never persist rendered text bounds or system fragments.
 * Cross-system fragments share one canonical span ID.
 */

import type { InstrumentId, MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import {
  compareScorePositionAnchors,
  isSplittingSectionMode,
  normalizeSectionPlayingMode,
  type DivisiStructure,
  type SectionLabelPolicy,
  type SectionPlayingMode,
  type ScorePositionAnchor,
} from "./divisiTypes";
import { toSectionModeSpan, type SectionModeSpan } from "./sectionPlayingViews";

export type SectionModeDisplayLabel =
  | "div."
  | "unis."
  | "solo"
  | "tutti"
  | "a2"
  | "a3"
  | "a4"
  | string;

export function resolveSectionModeDisplayLabel(
  mode: SectionPlayingMode | DivisiStructure["mode"],
  labelPolicy?: SectionLabelPolicy | null
): SectionModeDisplayLabel {
  if (labelPolicy?.customLabel?.trim()) {
    return labelPolicy.customLabel.trim();
  }
  const normalized = normalizeSectionPlayingMode(
    mode as DivisiStructure["mode"]
  );
  const abbreviate = labelPolicy?.abbreviation !== false;
  switch (normalized) {
    case "divisi":
      return abbreviate ? "div." : "divisi";
    case "unison":
      return abbreviate ? "unis." : "unison";
    case "solo":
      return "solo";
    case "tutti":
      return "tutti";
    case "a2":
      return "a2";
    case "a3":
      return "a3";
    case "a4":
      return "a4";
    default:
      return String(normalized);
  }
}

function anchorAtOrAfter(
  query: ScorePositionAnchor,
  start: ScorePositionAnchor,
  end: ScorePositionAnchor | undefined,
  measureOrder?: ReadonlyMap<string, number>
): boolean {
  if (compareScorePositionAnchors(query, start, measureOrder) < 0) {
    return false;
  }
  if (!end) return true;
  return compareScorePositionAnchors(query, end, measureOrder) < 0;
}

/** Active section-mode span for an instrument at a score position (if any). */
export function resolveEffectiveSectionModeAtPosition(input: {
  instrumentId: InstrumentId | string;
  structures: readonly DivisiStructure[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): SectionModeSpan | null {
  const query: ScorePositionAnchor = {
    measureId: input.measureId,
    position: input.position,
  };
  const owned = input.structures.filter(
    (s) => String(s.instrumentId) === String(input.instrumentId)
  );
  let active: DivisiStructure | null = null;
  for (const structure of owned) {
    if (
      anchorAtOrAfter(
        query,
        structure.start,
        structure.end,
        input.measureOrder
      )
    ) {
      active = structure;
    }
  }
  return active ? toSectionModeSpan(active) : null;
}

export function resolveSectionModeSequence(input: {
  instrumentId: InstrumentId | string;
  structures: readonly DivisiStructure[];
  measureOrder?: ReadonlyMap<string, number>;
}): SectionModeSpan[] {
  return input.structures
    .filter((s) => String(s.instrumentId) === String(input.instrumentId))
    .slice()
    .sort((a, b) =>
      compareScorePositionAnchors(a.start, b.start, input.measureOrder)
    )
    .map(toSectionModeSpan);
}

/**
 * Cross-system fragments for one span — derived only; same canonical ID.
 * Does not persist fragment bounds.
 */
export function resolveSectionModeFragments(input: {
  span: SectionModeSpan | DivisiStructure;
  systemMeasureIdRanges: readonly {
    systemIndex: number;
    measureIds: readonly MeasureId[];
  }[];
  measureOrder?: ReadonlyMap<string, number>;
}): Array<{
  spanId: string;
  systemIndex: number;
  displayLabel: SectionModeDisplayLabel;
}> {
  const span =
    "semanticsOnly" in input.span && "staffIds" in input.span
      ? (input.span as SectionModeSpan)
      : toSectionModeSpan(input.span as DivisiStructure);
  const label = resolveSectionModeDisplayLabel(span.mode, span.labelPolicy);
  const startOrd =
    input.measureOrder?.get(String(span.start.measureId)) ??
    Number.MAX_SAFE_INTEGER;
  const endOrd = span.end
    ? (input.measureOrder?.get(String(span.end.measureId)) ?? startOrd)
    : Number.MAX_SAFE_INTEGER;

  const fragments: Array<{
    spanId: string;
    systemIndex: number;
    displayLabel: SectionModeDisplayLabel;
  }> = [];

  for (const system of input.systemMeasureIdRanges) {
    const systemOrds = system.measureIds.map(
      (id) => input.measureOrder?.get(String(id)) ?? -1
    );
    const sysMin = Math.min(...systemOrds);
    const sysMax = Math.max(...systemOrds);
    if (sysMax < startOrd || sysMin > endOrd) continue;
    fragments.push({
      spanId: String(span.id),
      systemIndex: system.systemIndex,
      displayLabel: label,
    });
  }
  return fragments;
}

/**
 * Condensing eligibility under active section mode.
 * Splitting modes (divisi / a2–a4) suppress condensing; unison/solo/tutti allow.
 * Does not mutate layout profiles.
 */
export function resolveSectionModeCondensingEligibility(input: {
  instrumentSupportsCondensing: boolean;
  effectiveMode: SectionPlayingMode | null;
}): boolean {
  if (!input.instrumentSupportsCondensing) return false;
  if (!input.effectiveMode) return true;
  return !isSplittingSectionMode(input.effectiveMode);
}

export function globalPositionFromAnchor(
  anchor: ScorePositionAnchor
): GlobalRationalPosition {
  return {
    measureId: anchor.measureId,
    position: {
      numerator: anchor.position.numerator,
      denominator: anchor.position.denominator,
    },
  };
}
