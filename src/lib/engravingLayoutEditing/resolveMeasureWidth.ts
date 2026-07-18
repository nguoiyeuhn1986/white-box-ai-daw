/**
 * Phase 3J.5 — Resolve semantic measure width / horizontal spacing.
 *
 * Precedence:
 * 1. explicit measure override
 * 2. explicit measure-range override
 * 3. profile horizontal policy (affects automatic / stretch)
 * 4. canonical automatic width calculation
 *
 * Never persists x-coordinates. Never mutates note timing / Rational positions.
 */

import type { Note, Tracks } from "@/types/music";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type {
  LayoutProfileId,
  MeasureId,
} from "@/types/orchestralScore";
import type {
  EngravingDirective,
  HorizontalSpacingPolicy,
  HorizontalSpacingPolicyPayload,
  MeasureRangeSpacingOverridePayload,
  MeasureWidthOverridePayload,
  MeasureWidthPolicy,
} from "./types";
import { engravingUnitToStaffSpace } from "./resolveVerticalSpacing";

/** Canonical automatic base width in staff-space (semantic). */
export const CANONICAL_MEASURE_WIDTH_DEFAULTS: Readonly<{
  basePerBeat: number;
  perNote: number;
  accidentalPad: number;
  clefKeyMeterPad: number;
  dynamicTextPad: number;
  annotationPad: number;
  barlinePad: number;
  absoluteFloor: number;
  absoluteCeiling: number;
}> = Object.freeze({
  basePerBeat: 3,
  perNote: 0.75,
  accidentalPad: 0.5,
  clefKeyMeterPad: 2,
  dynamicTextPad: 1,
  annotationPad: 0.75,
  barlinePad: 0.25,
  absoluteFloor: 4,
  absoluteCeiling: 64,
});

export type MeasureWidthContentHints = {
  noteCount?: number;
  accidentalCount?: number;
  hasClefChange?: boolean;
  hasKeyChange?: boolean;
  hasMeterChange?: boolean;
  hasDynamicsOrText?: boolean;
  hasAnnotations?: boolean;
  barlineWeight?: number;
  beats?: number;
};

export type MeasureWidthStateSlices = {
  tracks?: Tracks;
  scoreEvents?: ScoreEventsState;
  expressiveMarks?: ExpressiveMarkState;
  timeline?: ScoreTimeline;
};

export type ResolvedMeasureWidth = {
  measureId: MeasureId;
  widthStaffSpace: number;
  /** Safe minimum derived from content — never clips notation. */
  safeMinimumStaffSpace: number;
  automaticStaffSpace: number;
  source:
    | "measureOverride"
    | "measureRangeOverride"
    | "horizontalPolicy"
    | "automatic";
  expandedToFit: boolean;
  policyType: MeasureWidthPolicy["type"] | "automatic";
};

function isMeasureWidthPayload(
  payload: EngravingDirective["payload"]
): payload is MeasureWidthOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "measureId" in payload &&
    "policy" in payload &&
    !("startMeasureId" in payload)
  );
}

function isMeasureRangeSpacingPayload(
  payload: EngravingDirective["payload"]
): payload is MeasureRangeSpacingOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "startMeasureId" in payload &&
    "endMeasureId" in payload &&
    "policy" in payload
  );
}

function isHorizontalSpacingPayload(
  payload: EngravingDirective["payload"]
): payload is HorizontalSpacingPolicyPayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "policy" in payload &&
    !("measureId" in payload) &&
    !("startMeasureId" in payload) &&
    typeof (payload as HorizontalSpacingPolicyPayload).policy === "object" &&
    !("mode" in (payload as HorizontalSpacingPolicyPayload).policy) &&
    !("betweenSystems" in (payload as HorizontalSpacingPolicyPayload).policy) &&
    !("hideEmptyStaves" in (payload as { policy?: object }).policy!)
  );
}

export function isMeasureWidthDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: MeasureWidthOverridePayload } {
  return d.family === "measureWidth" && isMeasureWidthPayload(d.payload);
}

export function isMeasureRangeSpacingDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: MeasureRangeSpacingOverridePayload } {
  return (
    d.family === "measureRangeSpacing" &&
    isMeasureRangeSpacingPayload(d.payload)
  );
}

export function isHorizontalSpacingPolicyDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: HorizontalSpacingPolicyPayload } {
  return (
    d.family === "horizontalSpacing" && isHorizontalSpacingPayload(d.payload)
  );
}

function collectNotes(tracks: Tracks | undefined): Note[] {
  if (!tracks) return [];
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function measureBeatBounds(
  timeline: ScoreTimeline | undefined
): Map<string, { start: number; end: number; beats: number; order: number }> {
  const map = new Map<
    string,
    { start: number; end: number; beats: number; order: number }
  >();
  const measures = [...(timeline?.measures ?? [])].sort(
    (a, b) => a.order - b.order
  );
  let cursor = 0;
  for (const m of measures) {
    const beats =
      m.timeSignature?.numerator && m.timeSignature.numerator > 0
        ? m.timeSignature.numerator
        : 4;
    map.set(String(m.id), {
      start: cursor,
      end: cursor + beats,
      beats,
      order: m.order,
    });
    cursor += beats;
  }
  return map;
}

/**
 * Derive content hints for automatic width — pure semantic, not glyph counts.
 */
export function deriveMeasureWidthContentHints(input: {
  measureId: MeasureId;
  state: MeasureWidthStateSlices;
}): MeasureWidthContentHints {
  const bounds = measureBeatBounds(input.state.timeline);
  const span = bounds.get(String(input.measureId));
  const hints: MeasureWidthContentHints = {
    beats: span?.beats ?? 4,
    noteCount: 0,
    accidentalCount: 0,
  };
  if (!span) return hints;

  for (const note of collectNotes(input.state.tracks)) {
    if (note.velocity === 0) continue;
    if (note.time < span.start || note.time >= span.end) continue;
    hints.noteCount = (hints.noteCount ?? 0) + 1;
    if (
      typeof note.pitch === "string" &&
      (note.pitch.includes("#") ||
        note.pitch.includes("b") ||
        note.pitch.includes("♯") ||
        note.pitch.includes("♭"))
    ) {
      hints.accidentalCount = (hints.accidentalCount ?? 0) + 1;
    }
  }

  const events = input.state.scoreEvents;
  if (events) {
    for (const e of events.clefEvents ?? []) {
      if (String(e.position?.measureId) === String(input.measureId)) {
        hints.hasClefChange = true;
      }
    }
    for (const e of events.keySignatureEvents ?? []) {
      if (String(e.position?.measureId) === String(input.measureId)) {
        hints.hasKeyChange = true;
      }
    }
    for (const e of events.timeSignatureEvents ?? []) {
      if (String(e.position?.measureId) === String(input.measureId)) {
        hints.hasMeterChange = true;
      }
    }
    for (const e of events.annotationEvents ?? []) {
      if (String(e.position?.measureId) === String(input.measureId)) {
        hints.hasAnnotations = true;
      }
    }
  }

  const expressive = input.state.expressiveMarks;
  if (expressive) {
    for (const mark of Object.values(expressive.dynamics ?? {})) {
      if (String(mark.anchor.measureId) === String(input.measureId)) {
        hints.hasDynamicsOrText = true;
        break;
      }
    }
    if (!hints.hasDynamicsOrText) {
      for (const mark of Object.values(expressive.expressionTexts ?? {})) {
        if (String(mark.anchor.measureId) === String(input.measureId)) {
          hints.hasDynamicsOrText = true;
          break;
        }
      }
    }
  }

  return hints;
}

export function computeAutomaticMeasureWidthStaffSpace(
  hints: MeasureWidthContentHints,
  policy?: HorizontalSpacingPolicy | null
): { automatic: number; safeMinimum: number } {
  const d = CANONICAL_MEASURE_WIDTH_DEFAULTS;
  const beats = hints.beats ?? 4;
  let width = d.basePerBeat * beats;
  width += (hints.noteCount ?? 0) * d.perNote;
  width += (hints.accidentalCount ?? 0) * d.accidentalPad;
  if (hints.hasClefChange || hints.hasKeyChange || hints.hasMeterChange) {
    width += d.clefKeyMeterPad;
  }
  if (hints.hasDynamicsOrText) width += d.dynamicTextPad;
  if (hints.hasAnnotations) width += d.annotationPad;
  width += (hints.barlineWeight ?? 1) * d.barlinePad;

  if (policy?.accidentalPadding) {
    width +=
      (hints.accidentalCount ?? 0) *
      engravingUnitToStaffSpace(policy.accidentalPadding);
  }
  if (policy?.minimumNoteDistance && (hints.noteCount ?? 0) > 1) {
    width +=
      ((hints.noteCount ?? 1) - 1) *
      engravingUnitToStaffSpace(policy.minimumNoteDistance);
  }
  if (policy?.lyricPadding) {
    width += engravingUnitToStaffSpace(policy.lyricPadding);
  }
  if (policy?.interMeasurePadding) {
    width += engravingUnitToStaffSpace(policy.interMeasurePadding);
  }

  const safeMinimum = Math.max(
    d.absoluteFloor,
    d.basePerBeat * Math.min(beats, 2) +
      (hints.noteCount ?? 0) * d.perNote * 0.5 +
      (hints.accidentalCount ?? 0) * d.accidentalPad
  );
  const automatic = Math.min(
    d.absoluteCeiling,
    Math.max(safeMinimum, width)
  );
  return { automatic, safeMinimum };
}

export function resolveHorizontalSpacingPolicyForProfile(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
}): HorizontalSpacingPolicy | null {
  const matches = input.directives.filter(
    (d) =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId) &&
      isHorizontalSpacingPolicyDirective(d)
  );
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1]!;
  return isHorizontalSpacingPolicyDirective(last) ? last.payload.policy : null;
}

function measureOrder(
  timeline: ScoreTimeline | undefined,
  measureId: MeasureId
): number | undefined {
  return timeline?.measures.find((m) => String(m.id) === String(measureId))
    ?.order;
}

function rangeCoversMeasure(
  startMeasureId: MeasureId,
  endMeasureId: MeasureId,
  measureId: MeasureId,
  timeline: ScoreTimeline | undefined
): boolean {
  const start = measureOrder(timeline, startMeasureId);
  const end = measureOrder(timeline, endMeasureId);
  const mid = measureOrder(timeline, measureId);
  if (start === undefined || end === undefined || mid === undefined) {
    return false;
  }
  return mid >= Math.min(start, end) && mid <= Math.max(start, end);
}

function applyPolicyToAutomatic(input: {
  policy: MeasureWidthPolicy;
  automatic: number;
  safeMinimum: number;
}):
  | {
      ok: true;
      width: number;
      expandedToFit: boolean;
      policyType: MeasureWidthPolicy["type"];
    }
  | {
      ok: false;
      reason: "overflow" | "invalid";
    } {
  const { policy, automatic, safeMinimum } = input;
  switch (policy.type) {
    case "automatic":
      return {
        ok: true,
        width: automatic,
        expandedToFit: false,
        policyType: "automatic",
      };
    case "minimum": {
      const w = engravingUnitToStaffSpace(policy.width);
      return {
        ok: true,
        width: Math.max(w, automatic, safeMinimum),
        expandedToFit: false,
        policyType: "minimum",
      };
    }
    case "preferred": {
      const w = engravingUnitToStaffSpace(policy.width);
      return {
        ok: true,
        width: Math.max(w, safeMinimum),
        expandedToFit: false,
        policyType: "preferred",
      };
    }
    case "fixed": {
      const w = engravingUnitToStaffSpace(policy.width);
      if (w < safeMinimum) {
        if (policy.overflowPolicy === "expandToFit") {
          return {
            ok: true,
            width: safeMinimum,
            expandedToFit: true,
            policyType: "fixed",
          };
        }
        return { ok: false, reason: "overflow" };
      }
      return {
        ok: true,
        width: w,
        expandedToFit: false,
        policyType: "fixed",
      };
    }
    case "scale": {
      if (!Number.isFinite(policy.factor) || policy.factor <= 0) {
        return { ok: false, reason: "invalid" };
      }
      return {
        ok: true,
        width: Math.max(safeMinimum, automatic * policy.factor),
        expandedToFit: false,
        policyType: "scale",
      };
    }
  }
}

/**
 * Resolve semantic width for one measure. Does not mutate notes.
 */
export function resolveMeasureWidth(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  measureId: MeasureId;
  state: MeasureWidthStateSlices;
  contentHints?: MeasureWidthContentHints;
}): ResolvedMeasureWidth | { rejected: true; reason: "overflow" | "invalid" } {
  const hints =
    input.contentHints ??
    deriveMeasureWidthContentHints({
      measureId: input.measureId,
      state: input.state,
    });
  const horizontal = resolveHorizontalSpacingPolicyForProfile({
    layoutProfileId: input.layoutProfileId,
    directives: input.directives,
  });
  const { automatic, safeMinimum } = computeAutomaticMeasureWidthStaffSpace(
    hints,
    horizontal
  );

  const profileDirs = input.directives.filter(
    (d) =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId)
  );

  // 1. Explicit measure override
  for (let i = profileDirs.length - 1; i >= 0; i--) {
    const d = profileDirs[i]!;
    if (!isMeasureWidthDirective(d)) continue;
    if (String(d.payload.measureId) !== String(input.measureId)) continue;
    const applied = applyPolicyToAutomatic({
      policy: d.payload.policy,
      automatic,
      safeMinimum,
    });
    if (!applied.ok) {
      return { rejected: true, reason: applied.reason };
    }
    return {
      measureId: input.measureId,
      widthStaffSpace: applied.width,
      safeMinimumStaffSpace: safeMinimum,
      automaticStaffSpace: automatic,
      source: "measureOverride",
      expandedToFit: applied.expandedToFit,
      policyType: applied.policyType,
    };
  }

  // 2. Measure-range override
  for (let i = profileDirs.length - 1; i >= 0; i--) {
    const d = profileDirs[i]!;
    if (!isMeasureRangeSpacingDirective(d)) continue;
    if (
      !rangeCoversMeasure(
        d.payload.startMeasureId,
        d.payload.endMeasureId,
        input.measureId,
        input.state.timeline
      )
    ) {
      continue;
    }
    const applied = applyPolicyToAutomatic({
      policy: d.payload.policy,
      automatic,
      safeMinimum,
    });
    if (!applied.ok) {
      return { rejected: true, reason: applied.reason };
    }
    return {
      measureId: input.measureId,
      widthStaffSpace: applied.width,
      safeMinimumStaffSpace: safeMinimum,
      automaticStaffSpace: automatic,
      source: "measureRangeOverride",
      expandedToFit: applied.expandedToFit,
      policyType: applied.policyType,
    };
  }

  // 3–4. Horizontal policy may stretch; otherwise automatic.
  if (horizontal?.stretchToSystemWidth) {
    return {
      measureId: input.measureId,
      widthStaffSpace: automatic,
      safeMinimumStaffSpace: safeMinimum,
      automaticStaffSpace: automatic,
      source: "horizontalPolicy",
      expandedToFit: false,
      policyType: "automatic",
    };
  }

  return {
    measureId: input.measureId,
    widthStaffSpace: automatic,
    safeMinimumStaffSpace: safeMinimum,
    automaticStaffSpace: automatic,
    source: "automatic",
    expandedToFit: false,
    policyType: "automatic",
  };
}

export type PackedSystemMembership = {
  systemIndex: number;
  measureIds: MeasureId[];
  totalWidthStaffSpace: number;
};

/**
 * Pack measures into systems from resolved widths + break / keep-together.
 * Break directives remain authoritative; keep-together validated separately.
 */
export function packMeasuresIntoSystemsFromWidths(input: {
  orderedMeasureIds: readonly MeasureId[];
  widths: ReadonlyMap<string, number>;
  systemCapacityStaffSpace: number;
  /** Measure ids that force a system break before them. */
  systemBreakBeforeIds?: ReadonlySet<string>;
  /** Required keep-together ranges as inclusive measure-id pairs. */
  requiredKeepTogether?: readonly {
    startMeasureId: MeasureId;
    endMeasureId: MeasureId;
  }[];
}): PackedSystemMembership[] {
  const systems: PackedSystemMembership[] = [];
  let current: MeasureId[] = [];
  let width = 0;
  let systemIndex = 0;

  const forceGroupEnd = new Map<string, string>();
  for (const g of input.requiredKeepTogether ?? []) {
    forceGroupEnd.set(String(g.startMeasureId), String(g.endMeasureId));
  }

  const flush = () => {
    if (current.length === 0) return;
    systems.push({
      systemIndex,
      measureIds: [...current],
      totalWidthStaffSpace: width,
    });
    systemIndex += 1;
    current = [];
    width = 0;
  };

  let i = 0;
  while (i < input.orderedMeasureIds.length) {
    const id = input.orderedMeasureIds[i]!;
    const key = String(id);
    if (
      current.length > 0 &&
      input.systemBreakBeforeIds?.has(key)
    ) {
      flush();
    }

    const groupEnd = forceGroupEnd.get(key);
    if (groupEnd) {
      const group: MeasureId[] = [];
      let groupWidth = 0;
      let j = i;
      while (j < input.orderedMeasureIds.length) {
        const mid = input.orderedMeasureIds[j]!;
        group.push(mid);
        groupWidth += input.widths.get(String(mid)) ?? 0;
        if (String(mid) === groupEnd) break;
        j += 1;
      }
      if (current.length > 0) flush();
      systems.push({
        systemIndex,
        measureIds: group,
        totalWidthStaffSpace: groupWidth,
      });
      systemIndex += 1;
      i = j + 1;
      continue;
    }

    const mw = input.widths.get(key) ?? 0;
    if (
      current.length > 0 &&
      width + mw > input.systemCapacityStaffSpace
    ) {
      flush();
    }
    current.push(id);
    width += mw;
    i += 1;
  }
  flush();
  return systems;
}

export function pageCountFromPackedSystems(
  systemCount: number,
  systemsPerPage: number
): number {
  if (systemCount <= 0) return 0;
  return Math.ceil(systemCount / Math.max(1, systemsPerPage));
}

/**
 * Cross-system relation fragment rebuild signal — pure membership delta.
 * Does not mutate relations; callers rebuild fragments when membership changes.
 */
export function crossSystemRelationFragmentRebuildRequired(input: {
  beforeMembership: readonly { measureIds: readonly MeasureId[] }[];
  afterMembership: readonly { measureIds: readonly MeasureId[] }[];
}): boolean {
  const serialize = (
    systems: readonly { measureIds: readonly MeasureId[] }[]
  ) =>
    systems
      .map((s) => s.measureIds.map(String).join(","))
      .join("|");
  return serialize(input.beforeMembership) !== serialize(input.afterMembership);
}

export function validateMeasureWidthPolicyUnit(
  policy: MeasureWidthPolicy
): { ok: true } | { ok: false; reason: "zeroOrNegative" | "invalidFactor" | "unit" } {
  if (policy.type === "automatic") return { ok: true };
  if (policy.type === "scale") {
    if (!Number.isFinite(policy.factor) || policy.factor <= 0) {
      return { ok: false, reason: "invalidFactor" };
    }
    return { ok: true };
  }
  const width = policy.width;
  if (!Number.isFinite(width.value) || width.value <= 0) {
    return { ok: false, reason: "zeroOrNegative" };
  }
  if (width.unit !== "staffSpace" && width.unit !== "millimeter") {
    return { ok: false, reason: "unit" };
  }
  return { ok: true };
}

export function validateHorizontalSpacingPolicy(
  policy: HorizontalSpacingPolicy
): { ok: true } | { ok: false } {
  if (
    policy.shortLastSystemThreshold !== undefined &&
    (!Number.isFinite(policy.shortLastSystemThreshold) ||
      policy.shortLastSystemThreshold < 0 ||
      policy.shortLastSystemThreshold > 1)
  ) {
    return { ok: false };
  }
  for (const key of [
    "minimumNoteDistance",
    "accidentalPadding",
    "lyricPadding",
    "interMeasurePadding",
  ] as const) {
    const unit = policy[key];
    if (!unit) continue;
    if (
      !Number.isFinite(unit.value) ||
      unit.value < 0 ||
      (unit.unit !== "staffSpace" && unit.unit !== "millimeter")
    ) {
      return { ok: false };
    }
  }
  if (
    policy.finalSystemJustification !== undefined &&
    policy.finalSystemJustification !== "none" &&
    policy.finalSystemJustification !== "stretch" &&
    policy.finalSystemJustification !== "left"
  ) {
    return { ok: false };
  }
  return { ok: true };
}
