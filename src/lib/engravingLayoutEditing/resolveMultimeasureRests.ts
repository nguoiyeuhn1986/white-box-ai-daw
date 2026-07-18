/**
 * Phase 3J.7 — Derived multimeasure rests (never canonical rest notes).
 * Profile/part-scoped; semantic emptiness only — no glyph counts / VexFlow / DOM.
 */

import type { Tracks, Note } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type {
  InstrumentId,
  LayoutProfileId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import { resolveBreakFlagsForProfile } from "./resolveBreakFlags";
import { resolveStaffSemanticEmptiness } from "./staffEmptiness";
import type {
  EngravingDirective,
  LayoutProfile,
  MultimeasureRestPolicy,
  MultimeasureRestRangeOverrideKind,
  MultimeasureRestRangeOverridePayload,
  MultimeasureRestSplitAt,
  PartLayoutDirectivePayload,
} from "./types";

export type MultimeasureRestStateSlices = {
  tracks?: Tracks;
  noteRouting?: NoteRoutingState;
  scoreEvents?: ScoreEventsState;
  expressiveMarks?: ExpressiveMarkState;
  performanceMarks?: PerformanceMarkState;
  timeline?: ScoreTimeline;
  scoreTopology?: {
    instruments?: readonly { id: InstrumentId; family?: string }[];
    staves?: readonly {
      id: StaffId;
      instrumentId: InstrumentId;
      staffIndex?: number;
      role?: string;
    }[];
    divisiStructures?: readonly {
      instrumentId: InstrumentId;
      sourceStaffId: StaffId;
      divisionStaffIds: readonly StaffId[];
      start: { measureId: MeasureId };
      end?: { measureId: MeasureId };
      mode?: string;
    }[];
    instrumentChanges?: readonly unknown[];
  };
  layoutProfiles?: readonly LayoutProfile[];
  engravingDirectives?: readonly EngravingDirective[];
};

export const DEFAULT_MULTIMEASURE_REST_SPLIT_AT: MultimeasureRestSplitAt =
  Object.freeze({
    rehearsalMarks: true,
    tempoChanges: true,
    keyChanges: true,
    meterChanges: true,
    navigationMarks: true,
    instrumentChanges: true,
    systemBreaks: true,
    pageBreaks: true,
  });

/** Full Score (and default) policy — MMR disabled unless explicitly enabled. */
export const DEFAULT_MULTIMEASURE_REST_POLICY: MultimeasureRestPolicy =
  Object.freeze({
    enabled: false,
    minimumMeasureCount: 2,
    splitAt: DEFAULT_MULTIMEASURE_REST_SPLIT_AT,
    showCount: true,
    countStyle: "number" as const,
  });

export type DerivedMultimeasureRestGroup = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  measureCount: number;
  /** Truthful displayed count (never invents measures). */
  displayedCount: number;
  countLabel: string | null;
  source: "automatic" | "forceCombine" | "customDisplayedCount";
};

export type ResolveMultimeasureRestsResult = {
  enabled: boolean;
  policy: MultimeasureRestPolicy;
  groups: readonly DerivedMultimeasureRestGroup[];
  canonicalRestNotesCreated: false;
  measuresDeleted: false;
  contentCopiedIntoProfile: false;
};

export function isMultimeasureRestPolicyDirective(
  d: EngravingDirective
): d is EngravingDirective & {
  payload: { policy: MultimeasureRestPolicy };
} {
  return (
    d.family === "multimeasureRestPolicy" &&
    !!d.payload &&
    typeof d.payload === "object" &&
    "policy" in d.payload
  );
}

export function isMultimeasureRestRangeOverrideDirective(
  d: EngravingDirective
): d is EngravingDirective & {
  payload: MultimeasureRestRangeOverridePayload;
} {
  return (
    d.family === "multimeasureRestRangeOverride" &&
    !!d.payload &&
    typeof d.payload === "object" &&
    "kind" in d.payload &&
    "startMeasureId" in d.payload &&
    "endMeasureId" in d.payload
  );
}

export function isPartLayoutDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: PartLayoutDirectivePayload } {
  return (
    d.family === "partLayoutDirective" &&
    !!d.payload &&
    typeof d.payload === "object" &&
    "projectInstrumentId" in d.payload
  );
}

function orderedMeasures(timeline: ScoreTimeline | undefined) {
  return [...(timeline?.measures ?? [])].sort((a, b) => a.order - b.order);
}

function measureOrderMap(
  timeline: ScoreTimeline | undefined
): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of timeline?.measures ?? []) {
    map.set(String(m.id), m.order);
  }
  return map;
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

function beatBounds(
  timeline: ScoreTimeline | undefined
): Map<string, { start: number; end: number }> {
  const map = new Map<string, { start: number; end: number }>();
  const measures = orderedMeasures(timeline);
  let cursor = 0;
  for (const m of measures) {
    const beats =
      m.timeSignature?.numerator && m.timeSignature.numerator > 0
        ? m.timeSignature.numerator
        : 4;
    map.set(String(m.id), { start: cursor, end: cursor + beats });
    cursor += beats;
  }
  return map;
}

function rangeInclusive(
  startMeasureId: MeasureId,
  endMeasureId: MeasureId,
  orders: Map<string, number>
): { min: number; max: number } | null {
  const start = orders.get(String(startMeasureId));
  const end = orders.get(String(endMeasureId));
  if (start === undefined || end === undefined) return null;
  return { min: Math.min(start, end), max: Math.max(start, end) };
}

function measureIdsInOrderRange(
  timeline: ScoreTimeline | undefined,
  min: number,
  max: number
): MeasureId[] {
  return orderedMeasures(timeline)
    .filter((m) => m.order >= min && m.order <= max)
    .map((m) => m.id);
}

export function resolvePartInstrumentIdForProfile(input: {
  layoutProfiles: readonly LayoutProfile[] | undefined;
  layoutProfileId: LayoutProfileId;
}): InstrumentId | null {
  const profile = (input.layoutProfiles ?? []).find(
    (p) => String(p.id) === String(input.layoutProfileId)
  );
  if (!profile) return null;
  if (profile.target.type === "part") {
    return profile.target.projectInstrumentId;
  }
  return null;
}

/**
 * Resolve effective MMR policy for a profile.
 * Full Score defaults to disabled. Part profiles may enable via policy
 * and/or part-layout `enableMultimeasureRests`.
 */
export function resolveMultimeasureRestPolicyForProfile(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  layoutProfiles?: readonly LayoutProfile[];
}): MultimeasureRestPolicy {
  const profile = (input.layoutProfiles ?? []).find(
    (p) => String(p.id) === String(input.layoutProfileId)
  );
  const isFullScore =
    !profile ||
    profile.kind === "fullScore" ||
    profile.target.type === "fullScore";

  let policy: MultimeasureRestPolicy = {
    ...DEFAULT_MULTIMEASURE_REST_POLICY,
    splitAt: { ...DEFAULT_MULTIMEASURE_REST_SPLIT_AT },
    enabled: false,
  };

  for (const d of input.directives) {
    if (!d.enabled) continue;
    if (String(d.layoutProfileId) !== String(input.layoutProfileId)) continue;
    if (!isMultimeasureRestPolicyDirective(d)) continue;
    const p = d.payload.policy;
    policy = {
      enabled: p.enabled === true,
      minimumMeasureCount: Math.max(1, Math.floor(p.minimumMeasureCount)),
      splitAt: { ...DEFAULT_MULTIMEASURE_REST_SPLIT_AT, ...p.splitAt },
      showCount: p.showCount !== false,
      countStyle: p.countStyle === "range" ? "range" : "number",
    };
  }

  if (!isFullScore) {
    for (const d of input.directives) {
      if (!d.enabled) continue;
      if (String(d.layoutProfileId) !== String(input.layoutProfileId)) continue;
      if (!isPartLayoutDirective(d)) continue;
      if (d.payload.enableMultimeasureRests === true) {
        policy = { ...policy, enabled: true };
      } else if (d.payload.enableMultimeasureRests === false) {
        policy = { ...policy, enabled: false };
      }
    }
  }

  return policy;
}

export type MeasureMmRestAnalysis = {
  measureId: MeasureId;
  empty: boolean;
  emptyReasons: string[];
  /** Barriers that split groups even when the measure is otherwise empty. */
  splitBarriers: string[];
  preventCombine: boolean;
};

/**
 * Semantic emptiness for one measure for the active part instrument
 * (or all staves when Full Score is explicitly enabled).
 */
export function analyzeMeasureForMultimeasureRest(input: {
  state: MultimeasureRestStateSlices;
  measureId: MeasureId;
  instrumentId: InstrumentId | null;
  splitAt: MultimeasureRestSplitAt;
  layoutProfileId: LayoutProfileId;
}): MeasureMmRestAnalysis {
  const emptyReasons: string[] = [];
  const splitBarriers: string[] = [];
  const measureKey = String(input.measureId);
  const bounds = beatBounds(input.state.timeline);
  const span = bounds.get(measureKey);

  const staves = (input.state.scoreTopology?.staves ?? []).filter((s) => {
    if (!input.instrumentId) return true;
    return String(s.instrumentId) === String(input.instrumentId);
  });

  for (const staff of staves) {
    const emptiness = resolveStaffSemanticEmptiness({
      state: input.state,
      staffId: staff.id,
      instrumentId: staff.instrumentId,
      range: {
        type: "measureRange",
        startMeasureId: input.measureId,
        endMeasureId: input.measureId,
      },
      showWhenContextEventPresent: false,
    });
    if (!emptiness.empty) {
      emptyReasons.push(...emptiness.reasons);
    }
  }

  // Full-score explicit enable: also treat any note in the measure as content.
  if (!input.instrumentId && span) {
    for (const note of collectNotes(input.state.tracks)) {
      if (note.time < span.start || note.time >= span.end) continue;
      emptyReasons.push(
        note.pitch === "rest" || note.velocity === 0 ? "rest" : "notes"
      );
    }
  }

  const events = input.state.scoreEvents;
  if (events) {
    if (input.splitAt.rehearsalMarks) {
      for (const reh of events.rehearsalMarkEvents ?? []) {
        if (String(reh.position?.measureId) === measureKey) {
          splitBarriers.push("rehearsalMark");
        }
      }
    }
    if (input.splitAt.tempoChanges) {
      for (const tempo of events.tempoEvents ?? []) {
        if (String(tempo.position?.measureId) === measureKey) {
          splitBarriers.push("tempoChange");
        }
      }
    }
    if (input.splitAt.keyChanges) {
      for (const key of events.keySignatureEvents ?? []) {
        if (String(key.position?.measureId) === measureKey) {
          splitBarriers.push("keyChange");
        }
      }
    }
    if (input.splitAt.meterChanges) {
      for (const meter of events.timeSignatureEvents ?? []) {
        if (String(meter.position?.measureId) === measureKey) {
          splitBarriers.push("meterChange");
        }
      }
    }
    if (input.splitAt.navigationMarks) {
      for (const nav of events.navigationMarkEvents ?? []) {
        if (String(nav.position?.measureId) === measureKey) {
          splitBarriers.push("navigationMark");
        }
      }
    }
  }

  if (input.splitAt.instrumentChanges) {
    for (const change of input.state.scoreTopology?.instrumentChanges ?? []) {
      const event = change as {
        instrumentId?: InstrumentId;
        projectInstrumentId?: InstrumentId;
        targetInstrumentId?: InstrumentId;
        position?: { measureId?: MeasureId };
        measureId?: MeasureId;
      };
      const changeInstrumentId =
        event.projectInstrumentId ??
        event.instrumentId ??
        event.targetInstrumentId;
      if (
        input.instrumentId &&
        changeInstrumentId &&
        String(changeInstrumentId) !== String(input.instrumentId)
      ) {
        continue;
      }
      const mid = event.measureId ?? event.position?.measureId;
      if (String(mid) !== measureKey) continue;
      splitBarriers.push("instrumentChange");
      emptyReasons.push("instrumentChange");
    }
  }

  // Clef on the part staff is content that must be engraved individually.
  if (events) {
    for (const clef of events.clefEvents ?? []) {
      if (String(clef.position?.measureId) !== measureKey) continue;
      if (input.instrumentId) {
        const onPart =
          (clef.instrumentId &&
            String(clef.instrumentId) === String(input.instrumentId)) ||
          (clef.staffId &&
            staves.some((s) => String(s.id) === String(clef.staffId)));
        if (!onPart) continue;
      }
      emptyReasons.push("clef");
    }
  }

  if (input.splitAt.systemBreaks || input.splitAt.pageBreaks) {
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: input.layoutProfileId,
      measures: input.state.timeline?.measures ?? [],
      directives: input.state.engravingDirectives ?? [],
    });
    const flag = flags.find((f) => String(f.measureId) === measureKey);
    if (flag) {
      if (input.splitAt.systemBreaks && flag.systemBreakBefore) {
        splitBarriers.push("systemBreak");
      }
      if (input.splitAt.pageBreaks && flag.pageBreakBefore) {
        splitBarriers.push("pageBreak");
      }
    }
  }

  // Local meter on a measure timeline differs from neighbors → unsafe combine barrier.
  const measures = orderedMeasures(input.state.timeline);
  const idx = measures.findIndex((m) => String(m.id) === measureKey);
  if (idx > 0) {
    const prev = measures[idx - 1]!;
    const cur = measures[idx]!;
    const prevTs = prev.timeSignature;
    const curTs = cur.timeSignature;
    if (
      prevTs &&
      curTs &&
      (prevTs.numerator !== curTs.numerator ||
        prevTs.denominator !== curTs.denominator)
    ) {
      // Timeline meter change at this measure — treat as content barrier when
      // not already covered by a score-event meter change.
      if (!splitBarriers.includes("meterChange")) {
        emptyReasons.push("localMeterContext");
      }
    }
  }

  const uniqueEmpty = [...new Set(emptyReasons)];
  const uniqueSplit = [...new Set(splitBarriers)];
  return {
    measureId: input.measureId,
    empty: uniqueEmpty.length === 0,
    emptyReasons: uniqueEmpty,
    splitBarriers: uniqueSplit,
    preventCombine: false,
  };
}

function formatCountLabel(
  policy: MultimeasureRestPolicy,
  startOrder: number,
  endOrder: number,
  measureCount: number,
  displayedCount: number
): string | null {
  if (!policy.showCount) return null;
  if (policy.countStyle === "range") {
    return `${startOrder + 1}–${endOrder + 1}`;
  }
  return String(displayedCount > 0 ? displayedCount : measureCount);
}

function applyRangeOverridesToAnalysis(
  analyses: MeasureMmRestAnalysis[],
  overrides: readonly (EngravingDirective & {
    payload: MultimeasureRestRangeOverridePayload;
  })[],
  orders: Map<string, number>
): MeasureMmRestAnalysis[] {
  const next = analyses.map((a) => ({ ...a, splitBarriers: [...a.splitBarriers] }));
  for (const ov of overrides) {
    if (!ov.enabled) continue;
    const range = rangeInclusive(
      ov.payload.startMeasureId,
      ov.payload.endMeasureId,
      orders
    );
    if (!range) continue;
    const kind: MultimeasureRestRangeOverrideKind = ov.payload.kind;
    for (const a of next) {
      const order = orders.get(String(a.measureId));
      if (order === undefined || order < range.min || order > range.max) {
        continue;
      }
      if (kind === "forceSplit") {
        a.splitBarriers.push("forceSplit");
      } else if (kind === "preventCombine") {
        a.preventCombine = true;
      }
    }
  }
  return next;
}

/**
 * Derive multimeasure-rest groups for a layout profile.
 * Never creates canonical rest notes or mutates measure topology.
 */
export function resolveMultimeasureRestsForProfile(input: {
  state: MultimeasureRestStateSlices;
  layoutProfileId: LayoutProfileId;
}): ResolveMultimeasureRestsResult {
  const directives = input.state.engravingDirectives ?? [];
  const policy = resolveMultimeasureRestPolicyForProfile({
    layoutProfileId: input.layoutProfileId,
    directives,
    layoutProfiles: input.state.layoutProfiles,
  });

  if (!policy.enabled) {
    return {
      enabled: false,
      policy,
      groups: Object.freeze([]),
      canonicalRestNotesCreated: false,
      measuresDeleted: false,
      contentCopiedIntoProfile: false,
    };
  }

  const instrumentId = resolvePartInstrumentIdForProfile({
    layoutProfiles: input.state.layoutProfiles,
    layoutProfileId: input.layoutProfileId,
  });

  const measures = orderedMeasures(input.state.timeline);
  const orders = measureOrderMap(input.state.timeline);
  let analyses = measures.map((m) =>
    analyzeMeasureForMultimeasureRest({
      state: input.state,
      measureId: m.id,
      instrumentId,
      splitAt: policy.splitAt,
      layoutProfileId: input.layoutProfileId,
    })
  );

  const rangeOverrides = directives.filter(
    (d): d is EngravingDirective & {
      payload: MultimeasureRestRangeOverridePayload;
    } =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId) &&
      isMultimeasureRestRangeOverrideDirective(d)
  );
  analyses = applyRangeOverridesToAnalysis(analyses, rangeOverrides, orders);

  const groups: DerivedMultimeasureRestGroup[] = [];

  // forceCombine ranges that are semantically safe become explicit groups.
  for (const ov of rangeOverrides) {
    if (ov.payload.kind !== "forceCombine") continue;
    const range = rangeInclusive(
      ov.payload.startMeasureId,
      ov.payload.endMeasureId,
      orders
    );
    if (!range) continue;
    const ids = measureIdsInOrderRange(input.state.timeline, range.min, range.max);
    const slice = analyses.filter((a) =>
      ids.some((id) => String(id) === String(a.measureId))
    );
    if (slice.length === 0) continue;
    if (slice.some((a) => !a.empty || a.preventCombine)) continue;
    // Mandatory display barriers inside the range (except first measure start) block.
    if (
      slice.slice(1).some((a) => a.splitBarriers.length > 0) ||
      slice.some((a) => a.emptyReasons.length > 0)
    ) {
      continue;
    }
    const start = slice[0]!;
    const end = slice[slice.length - 1]!;
    const measureCount = slice.length;
    if (measureCount < policy.minimumMeasureCount) continue;
    const startOrder = orders.get(String(start.measureId)) ?? 0;
    const endOrder = orders.get(String(end.measureId)) ?? 0;
    groups.push({
      startMeasureId: start.measureId,
      endMeasureId: end.measureId,
      measureCount,
      displayedCount: measureCount,
      countLabel: formatCountLabel(
        policy,
        startOrder,
        endOrder,
        measureCount,
        measureCount
      ),
      source: "forceCombine",
    });
  }

  const covered = new Set<string>();
  for (const g of groups) {
    const range = rangeInclusive(g.startMeasureId, g.endMeasureId, orders);
    if (!range) continue;
    for (const id of measureIdsInOrderRange(
      input.state.timeline,
      range.min,
      range.max
    )) {
      covered.add(String(id));
    }
  }

  // customDisplayedCount overlays truthful counts on automatic groups later.
  let run: MeasureMmRestAnalysis[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const usable = run.filter((a) => !covered.has(String(a.measureId)));
    run = [];
    if (usable.length < policy.minimumMeasureCount) return;
    if (usable.some((a) => a.preventCombine)) {
      // preventCombine: emit nothing as a combined group for this run
      return;
    }
    const start = usable[0]!;
    const end = usable[usable.length - 1]!;
    const measureCount = usable.length;
    let displayedCount = measureCount;
    let source: DerivedMultimeasureRestGroup["source"] = "automatic";

    for (const ov of rangeOverrides) {
      if (ov.payload.kind !== "customDisplayedCount") continue;
      const range = rangeInclusive(
        ov.payload.startMeasureId,
        ov.payload.endMeasureId,
        orders
      );
      if (!range) continue;
      const startOrder = orders.get(String(start.measureId));
      const endOrder = orders.get(String(end.measureId));
      if (startOrder === undefined || endOrder === undefined) continue;
      if (startOrder === range.min && endOrder === range.max) {
        const custom = ov.payload.displayedCount;
        if (custom !== undefined && custom === measureCount) {
          displayedCount = custom;
          source = "customDisplayedCount";
        }
      }
    }

    const startOrder = orders.get(String(start.measureId)) ?? 0;
    const endOrder = orders.get(String(end.measureId)) ?? 0;
    groups.push({
      startMeasureId: start.measureId,
      endMeasureId: end.measureId,
      measureCount,
      displayedCount,
      countLabel: formatCountLabel(
        policy,
        startOrder,
        endOrder,
        measureCount,
        displayedCount
      ),
      source,
    });
  };

  for (let i = 0; i < analyses.length; i++) {
    const a = analyses[i]!;
    if (covered.has(String(a.measureId))) {
      flush();
      continue;
    }
    // Split barriers at measure start end the previous run before this measure.
    if (a.splitBarriers.length > 0 && run.length > 0) {
      flush();
    }
    if (!a.empty || a.preventCombine) {
      flush();
      continue;
    }
    // First measure of a run with split barrier still starts a new potential run.
    run.push(a);
  }
  flush();

  groups.sort((a, b) => {
    const ao = orders.get(String(a.startMeasureId)) ?? 0;
    const bo = orders.get(String(b.startMeasureId)) ?? 0;
    return ao - bo;
  });

  return {
    enabled: true,
    policy,
    groups: Object.freeze(groups),
    canonicalRestNotesCreated: false,
    measuresDeleted: false,
    contentCopiedIntoProfile: false,
  };
}

/**
 * Whether a forceCombine range is semantically safe (for planners).
 */
export function isForceCombineRangeSafe(input: {
  state: MultimeasureRestStateSlices;
  layoutProfileId: LayoutProfileId;
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
}): { safe: boolean; reasons: string[] } {
  const policy = resolveMultimeasureRestPolicyForProfile({
    layoutProfileId: input.layoutProfileId,
    directives: input.state.engravingDirectives ?? [],
    layoutProfiles: input.state.layoutProfiles,
  });
  const instrumentId = resolvePartInstrumentIdForProfile({
    layoutProfiles: input.state.layoutProfiles,
    layoutProfileId: input.layoutProfileId,
  });
  const orders = measureOrderMap(input.state.timeline);
  const range = rangeInclusive(
    input.startMeasureId,
    input.endMeasureId,
    orders
  );
  if (!range) return { safe: false, reasons: ["invalidRange"] };
  const ids = measureIdsInOrderRange(input.state.timeline, range.min, range.max);
  const reasons: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const analysis = analyzeMeasureForMultimeasureRest({
      state: input.state,
      measureId: ids[i]!,
      instrumentId,
      splitAt: policy.splitAt,
      layoutProfileId: input.layoutProfileId,
    });
    if (!analysis.empty) {
      reasons.push(...analysis.emptyReasons.map((r) => `${ids[i]}:${r}`));
    }
    // Barriers after the first measure must remain individually engraving-visible.
    if (i > 0 && analysis.splitBarriers.length > 0) {
      reasons.push(
        ...analysis.splitBarriers.map((r) => `${ids[i]}:split:${r}`)
      );
    }
  }
  return { safe: reasons.length === 0, reasons };
}
