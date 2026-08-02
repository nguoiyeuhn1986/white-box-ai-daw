/**
 * Phase 3B.4 — Full Score semantic range selection helpers.
 *
 * Ranges are musical (Rational + measure + staff/instrument), never viewport rects.
 * Drag rectangles are temporary input only.
 */

import { compareRational, normalizeRational } from "@/lib/orchestralScore/position/rational";
import type {InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId, InstrumentStaffRole} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  compareFullScoreMusicalPositions,
  normalizeFullScoreEntityRef,
  normalizeFullScoreSelectionRange,
  pruneMissingFullScoreSelection,
} from "./selection";
import type {
  FullScoreEntityRef,
  FullScoreMusicalPosition,
  FullScoreSelectionRange,
  FullScoreSelectionState,
  FullScoreSelectionUniverse,
} from "./types";

export type FullScoreStaffTopologyEntry = {
  staffId: StaffId;
  instrumentId: InstrumentId;
  scoreOrder: number;
  /** When false/undefined treated as visible. */
  visible?: boolean;
  /** User-facing instrument name (e.g. "Piano"). */
  displayName?: string;
  /** Staff role for labels / vertical navigation. */
  role?: InstrumentStaffRole;
};

export type FullScoreRangeNote = {
  noteId: NoteId;
  eventId?: string;
  eventType?: "note" | "rest";
  voiceId?: import("@/types/orchestralScore").VoiceId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  systemId: SystemId;
  position: Rational;
};

/**
 * Score topology used to resolve vertical coverage and note membership.
 * May include notes from unmounted/virtualized systems.
 */
export type FullScoreRangeUniverse = {
  staffTopology: readonly FullScoreStaffTopologyEntry[];
  /** Explicit visible instruments; omit to use topology.visible. */
  visibleInstrumentIds?: ReadonlySet<string> | readonly string[];
  notes: readonly FullScoreRangeNote[];
  /** measureId → chronological order (cross-system / cross-page). */
  measureOrderById: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
  /** Ordered measures with system membership (caret / navigation). */
  measures?: readonly {
    measureId: MeasureId;
    systemId: SystemId;
    order: number;
  }[];
  /** systemId → page index (page view). */
  pageIndexBySystemId?: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
  /** Beats per measure for grid + accessible beat labels. */
  measureBeats?: number;
};

export type FullScoreDerivedRangeSelection = {
  noteIds: readonly NoteId[];
  measureIds: readonly MeasureId[];
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
};

const ZERO: Rational = Object.freeze({ numerator: 0, denominator: 1 });
const ONE: Rational = Object.freeze({ numerator: 1, denominator: 1 });

function toIdSet(
  value: ReadonlySet<string> | readonly string[] | undefined
): Set<string> | null {
  if (value === undefined) return null;
  if (value instanceof Set) return value as Set<string>;
  return new Set(Array.from(value as readonly string[], String));
}

function measureOrderMap(
  universe: FullScoreRangeUniverse
): Map<string, number> {
  if (universe.measureOrderById instanceof Map) {
    return universe.measureOrderById as Map<string, number>;
  }
  return new Map(
    Object.entries(universe.measureOrderById).map(([k, v]) => [k, Number(v)])
  );
}

function dedupeSortIds<T extends string>(ids: readonly T[]): readonly T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of ids) {
    if (typeof id !== "string" || id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(out) as readonly T[];
}

function isInstrumentVisible(
  instrumentId: InstrumentId | string,
  entryVisible: boolean | undefined,
  visibleSet: Set<string> | null
): boolean {
  if (visibleSet) return visibleSet.has(String(instrumentId));
  return entryVisible !== false;
}

/**
 * Normalize range endpoints using measure chronology when available.
 */
export function normalizeFullScoreSelectionRangeWithOrder(
  range: FullScoreSelectionRange,
  measureOrderById?: ReadonlyMap<string, number> | Readonly<Record<string, number>>
): FullScoreSelectionRange {
  const base = normalizeFullScoreSelectionRange(range);
  if (!measureOrderById) return base;
  if (compareFullScoreRangeEndpoints(base.start, base.end, measureOrderById) <= 0) {
    return base;
  }
  return Object.freeze({
    start: base.end,
    end: base.start,
    instrumentIds: base.instrumentIds,
    staffIds: base.staffIds,
  });
}

/**
 * Compare range endpoints using measure chronology when available.
 */
export function compareFullScoreRangeEndpoints(
  a: FullScoreMusicalPosition,
  b: FullScoreMusicalPosition,
  measureOrderById?: ReadonlyMap<string, number> | Readonly<Record<string, number>>
): -1 | 0 | 1 {
  if (measureOrderById) {
    const map =
      measureOrderById instanceof Map
        ? measureOrderById
        : new Map(
            Object.entries(measureOrderById).map(([k, v]) => [k, Number(v)])
          );
    const oa = map.get(String(a.measureId));
    const ob = map.get(String(b.measureId));
    if (oa !== undefined && ob !== undefined && oa !== ob) {
      return oa < ob ? -1 : 1;
    }
  }
  const measure = String(a.measureId).localeCompare(String(b.measureId));
  if (measure !== 0) return measure < 0 ? -1 : 1;
  const position = compareRational(a.position, b.position);
  if (position !== 0) return position;
  return compareFullScoreMusicalPositions(a, b);
}

function visibleTopology(
  universe: FullScoreRangeUniverse
): FullScoreStaffTopologyEntry[] {
  const visibleSet = toIdSet(universe.visibleInstrumentIds);
  return universe.staffTopology
    .filter((entry) =>
      isInstrumentVisible(entry.instrumentId, entry.visible, visibleSet)
    )
    .slice()
    .sort((a, b) => a.scoreOrder - b.scoreOrder || String(a.staffId).localeCompare(String(b.staffId)));
}

/**
 * Resolve staffs (and instruments) between two staff IDs by canonical score order.
 * Hidden instruments are excluded.
 */
export function resolveStaffsInVerticalRange(
  topology: readonly FullScoreStaffTopologyEntry[],
  staffA: StaffId | string,
  staffB: StaffId | string,
  options: {
    visibleInstrumentIds?: ReadonlySet<string> | readonly string[];
  } = {}
): {
  staffIds: readonly StaffId[];
  instrumentIds: readonly InstrumentId[];
} {
  const visibleSet = toIdSet(options.visibleInstrumentIds);
  const ordered = topology
    .filter((entry) =>
      isInstrumentVisible(entry.instrumentId, entry.visible, visibleSet)
    )
    .slice()
    .sort((a, b) => a.scoreOrder - b.scoreOrder || String(a.staffId).localeCompare(String(b.staffId)));

  const ia = ordered.findIndex((e) => String(e.staffId) === String(staffA));
  const ib = ordered.findIndex((e) => String(e.staffId) === String(staffB));
  if (ia < 0 && ib < 0) {
    return { staffIds: Object.freeze([]), instrumentIds: Object.freeze([]) };
  }
  const start = Math.min(ia < 0 ? ib : ia, ib < 0 ? ia : ib);
  const end = Math.max(ia < 0 ? ib : ia, ib < 0 ? ia : ib);
  const slice = ordered.slice(start, end + 1);
  return {
    staffIds: Object.freeze(slice.map((e) => e.staffId)),
    instrumentIds: dedupeSortIds(slice.map((e) => e.instrumentId)),
  };
}

function compareMeasurePosition(
  a: { measureId: MeasureId | string; position: Rational },
  b: { measureId: MeasureId | string; position: Rational },
  order: Map<string, number>
): -1 | 0 | 1 {
  const oa = order.get(String(a.measureId));
  const ob = order.get(String(b.measureId));
  if (oa !== undefined && ob !== undefined && oa !== ob) {
    return oa < ob ? -1 : 1;
  }
  const measure = String(a.measureId).localeCompare(String(b.measureId));
  if (measure !== 0) return measure < 0 ? -1 : 1;
  return compareRational(a.position, b.position);
}

function positionInRange(
  note: FullScoreRangeNote,
  range: FullScoreSelectionRange,
  order: Map<string, number>
): boolean {
  const staffOk = range.staffIds.some((id) => String(id) === String(note.staffId));
  if (!staffOk) return false;
  const instrumentOk = range.instrumentIds.some(
    (id) => String(id) === String(note.instrumentId)
  );
  if (!instrumentOk) return false;

  const startCmp = compareMeasurePosition(note, range.start, order);
  const endCmp = compareMeasurePosition(note, range.end, order);
  return startCmp >= 0 && endCmp <= 0;
}

/**
 * Notes whose musical locus falls inside the semantic range.
 */
export function resolveNotesInFullScoreRange(
  range: Readonly<FullScoreSelectionRange>,
  universe: FullScoreRangeUniverse
): readonly FullScoreRangeNote[] {
  const normalized = normalizeFullScoreSelectionRange(range);
  const order = measureOrderMap(universe);
  const visibleSet = toIdSet(universe.visibleInstrumentIds);
  return Object.freeze(
    universe.notes.filter((note) => {
      if (
        visibleSet &&
        !visibleSet.has(String(note.instrumentId))
      ) {
        return false;
      }
      const topo = universe.staffTopology.find(
        (e) => String(e.staffId) === String(note.staffId)
      );
      if (topo && topo.visible === false && !visibleSet) return false;
      return positionInRange(note, normalized, order);
    })
  );
}

export function deriveFullScoreRangeSelection(
  range: Readonly<FullScoreSelectionRange>,
  universe: FullScoreRangeUniverse
): FullScoreDerivedRangeSelection {
  const normalized = normalizeFullScoreSelectionRange(range);
  const notes = resolveNotesInFullScoreRange(normalized, universe);
  const measureIds = new Set<string>();
  measureIds.add(String(normalized.start.measureId));
  measureIds.add(String(normalized.end.measureId));
  const order = measureOrderMap(universe);
  for (const [measureId, idx] of order) {
    const startIdx = order.get(String(normalized.start.measureId));
    const endIdx = order.get(String(normalized.end.measureId));
    if (
      startIdx !== undefined &&
      endIdx !== undefined &&
      idx >= Math.min(startIdx, endIdx) &&
      idx <= Math.max(startIdx, endIdx)
    ) {
      measureIds.add(measureId);
    }
  }
  return Object.freeze({
    noteIds: dedupeSortIds(notes.map((n) => n.noteId)),
    measureIds: dedupeSortIds([...measureIds] as MeasureId[]),
    instrumentIds: normalized.instrumentIds,
    staffIds: normalized.staffIds,
  });
}

function notesToEntities(
  notes: readonly FullScoreRangeNote[]
): readonly FullScoreEntityRef[] {
  return Object.freeze(
    notes.map((note) =>
      normalizeFullScoreEntityRef(note.eventType === "rest" ? {
        type: "rest",
        eventId: note.eventId ?? `rest:${String(note.noteId)}`,
        noteId: note.noteId,
        instrumentId: note.instrumentId,
        staffId: note.staffId,
        measureId: note.measureId,
        systemId: note.systemId,
        position: note.position,
        ...(note.voiceId !== undefined ? { voiceId: note.voiceId } : {}),
      } : {
        type: "note",
        eventId: note.eventId ?? `note:${String(note.noteId)}`,
        noteId: note.noteId,
        instrumentId: note.instrumentId,
        staffId: note.staffId,
        measureId: note.measureId,
        systemId: note.systemId,
        position: note.position,
        ...(note.voiceId !== undefined ? { voiceId: note.voiceId } : {}),
      })
    )
  );
}

/**
 * Commit a semantic range into selection state. Empty note sets are allowed.
 */
export function normalizeFullScoreRangeSelection(
  state: Readonly<FullScoreSelectionState>,
  range: FullScoreSelectionRange,
  universe?: FullScoreRangeUniverse
): FullScoreSelectionState {
  let normalized = universe
    ? normalizeFullScoreSelectionRangeWithOrder(
        range,
        universe.measureOrderById
      )
    : normalizeFullScoreSelectionRange(range);
  if (universe) {
    const vertical = resolveStaffsInVerticalRange(
      universe.staffTopology,
      normalized.start.staffId,
      normalized.end.staffId,
      { visibleInstrumentIds: universe.visibleInstrumentIds }
    );
    const staffIds =
      normalized.staffIds.length > 0
        ? normalized.staffIds.filter((id) =>
            vertical.staffIds.some((s) => String(s) === String(id))
          )
        : vertical.staffIds;
    const instrumentIds =
      normalized.instrumentIds.length > 0
        ? normalized.instrumentIds.filter((id) =>
            vertical.instrumentIds.some((s) => String(s) === String(id))
          )
        : vertical.instrumentIds;
    normalized = normalizeFullScoreSelectionRangeWithOrder(
      {
        ...normalized,
        staffIds: staffIds.length > 0 ? staffIds : vertical.staffIds,
        instrumentIds:
          instrumentIds.length > 0 ? instrumentIds : vertical.instrumentIds,
      },
      universe.measureOrderById
    );
  }

  const selectedEntities = universe
    ? notesToEntities(resolveNotesInFullScoreRange(normalized, universe))
    : Object.freeze([] as FullScoreEntityRef[]);

  return Object.freeze({
    mode: "range" as const,
    anchor: normalized.start,
    focus: normalized.end,
    selectedEntities,
    range: normalized,
    revision: state.revision + 1,
  });
}

function entityOrPositionToMusical(
  value: FullScoreEntityRef | FullScoreMusicalPosition
): FullScoreMusicalPosition {
  if ("type" in value) {
    return {
      instrumentId: value.instrumentId,
      staffId: value.staffId,
      measureId: value.measureId,
      systemId: value.systemId,
      position:
        value.type === "rest"
          ? value.position
          : value.type === "note"
            ? value.position ?? ZERO
            : ZERO,
    };
  }
  return {
    ...value,
    position: normalizeRational(value.position),
  };
}

/**
 * Shift-click: extend from current anchor to focus.
 * No anchor → caller should fall back to normal selection (creates anchor).
 */
export function extendFullScoreSelectionFromAnchor(
  state: Readonly<FullScoreSelectionState>,
  focus: FullScoreMusicalPosition | FullScoreEntityRef,
  universe: FullScoreRangeUniverse
): FullScoreSelectionState | null {
  const anchorValue = state.anchor ?? state.selectedEntities[0];
  if (!anchorValue) return null;

  const start = entityOrPositionToMusical(anchorValue);
  const end = entityOrPositionToMusical(focus);
  const vertical = resolveStaffsInVerticalRange(
    universe.staffTopology,
    start.staffId,
    end.staffId,
    { visibleInstrumentIds: universe.visibleInstrumentIds }
  );

  return normalizeFullScoreRangeSelection(
    state,
    {
      start,
      end,
      instrumentIds: vertical.instrumentIds,
      staffIds: vertical.staffIds,
    },
    universe
  );
}

/**
 * Build a whole-measure range across all visible staffs.
 */
export function buildFullScoreWholeMeasureRange(
  input: {
    measureId: MeasureId;
    systemId: SystemId;
  },
  universe: FullScoreRangeUniverse
): FullScoreSelectionRange | null {
  const staffs = visibleTopology(universe);
  if (staffs.length === 0) return null;
  const first = staffs[0]!;
  const last = staffs[staffs.length - 1]!;
  return normalizeFullScoreSelectionRange({
    start: {
      instrumentId: first.instrumentId,
      staffId: first.staffId,
      measureId: input.measureId,
      systemId: input.systemId,
      position: ZERO,
    },
    end: {
      instrumentId: last.instrumentId,
      staffId: last.staffId,
      measureId: input.measureId,
      systemId: input.systemId,
      position: ONE,
    },
    instrumentIds: dedupeSortIds(staffs.map((s) => s.instrumentId)),
    staffIds: Object.freeze(staffs.map((s) => s.staffId)),
  });
}

/**
 * Build a staff × measure range (single staff, full measure duration).
 */
export function buildFullScoreStaffMeasureRange(
  input: {
    staffId: StaffId;
    instrumentId: InstrumentId;
    measureId: MeasureId;
    systemId: SystemId;
  },
  universe: FullScoreRangeUniverse
): FullScoreSelectionRange | null {
  const staffs = visibleTopology(universe);
  const entry = staffs.find((s) => String(s.staffId) === String(input.staffId));
  if (!entry) return null;
  return normalizeFullScoreSelectionRange({
    start: {
      instrumentId: entry.instrumentId,
      staffId: entry.staffId,
      measureId: input.measureId,
      systemId: input.systemId,
      position: ZERO,
    },
    end: {
      instrumentId: entry.instrumentId,
      staffId: entry.staffId,
      measureId: input.measureId,
      systemId: input.systemId,
      position: ONE,
    },
    instrumentIds: Object.freeze([entry.instrumentId]),
    staffIds: Object.freeze([entry.staffId]),
  });
}

/**
 * Build a semantic range from two musical positions (e.g. drag corners).
 * Reversed corners are normalized.
 */
export function buildFullScoreRangeFromEndpoints(
  a: FullScoreMusicalPosition,
  b: FullScoreMusicalPosition,
  universe: FullScoreRangeUniverse
): FullScoreSelectionRange {
  const vertical = resolveStaffsInVerticalRange(
    universe.staffTopology,
    a.staffId,
    b.staffId,
    { visibleInstrumentIds: universe.visibleInstrumentIds }
  );
  return normalizeFullScoreSelectionRange({
    start: a,
    end: b,
    instrumentIds: vertical.instrumentIds,
    staffIds: vertical.staffIds,
  });
}

/**
 * After score changes: prune missing notes; keep semantic range when topology still valid.
 * Does not clear solely because systems are virtualized (omit systemIds from prune universe).
 */
export function reconcileRangeAfterScoreChange(
  state: Readonly<FullScoreSelectionState>,
  universe: FullScoreRangeUniverse,
  pruneUniverse?: FullScoreSelectionUniverse
): FullScoreSelectionState {
  if (state.mode !== "range" || !state.range) {
    return pruneUniverse
      ? pruneMissingFullScoreSelection(state, pruneUniverse)
      : (state as FullScoreSelectionState);
  }

  const visible = visibleTopology(universe);
  const visibleStaffIds = new Set(visible.map((s) => String(s.staffId)));
  const visibleInstrumentIds = new Set(
    visible.map((s) => String(s.instrumentId))
  );

  const staffIds = state.range.staffIds.filter((id) =>
    visibleStaffIds.has(String(id))
  );
  const instrumentIds = state.range.instrumentIds.filter((id) =>
    visibleInstrumentIds.has(String(id))
  );

  if (staffIds.length === 0 || instrumentIds.length === 0) {
    const empty = {
      mode: "none" as const,
      selectedEntities: Object.freeze([] as FullScoreEntityRef[]),
      revision: state.revision + 1,
    };
    return Object.freeze(empty);
  }

  const nextRange = normalizeFullScoreSelectionRange({
    ...state.range,
    staffIds,
    instrumentIds,
  });

  const withRange = normalizeFullScoreRangeSelection(
    { ...state, revision: state.revision },
    nextRange,
    universe
  );

  // Avoid double bump when nothing meaningful changed.
  if (
    withRange.range &&
    JSON.stringify(withRange.range) === JSON.stringify(state.range) &&
    JSON.stringify(withRange.selectedEntities) ===
      JSON.stringify(state.selectedEntities)
  ) {
    return state as FullScoreSelectionState;
  }

  return withRange;
}

export { ZERO as FULL_SCORE_RANGE_POSITION_START, ONE as FULL_SCORE_RANGE_POSITION_END };
