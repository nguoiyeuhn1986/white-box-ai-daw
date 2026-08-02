/**
 * Phase 3B.5 — Read-only Full Score caret creation and keyboard navigation.
 *
 * Interaction-local only. No score mutation, history, EditRevision, or cache invalidation.
 */

import {
  addRational,
  compareRational,
  normalizeRational,
  subtractRational,
} from "@/lib/orchestralScore/position/rational";
import type {
  MeasureId,
  SystemId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreMusicalPosition,
  FullScoreSelectionState,
} from "./types";
import type {
  FullScoreRangeNote,
  FullScoreRangeUniverse,
  FullScoreStaffTopologyEntry,
} from "./rangeSelection";
import {
  buildFullScoreRangeFromEndpoints,
  normalizeFullScoreRangeSelection,
} from "./rangeSelection";

export type FullScoreCaretNavCommand =
  | "left"
  | "right"
  | "up"
  | "down"
  | "prevMeasure"
  | "nextMeasure"
  | "measureStart"
  | "measureEnd"
  | "scoreStart"
  | "scoreEnd"
  | "prevPageOrSystem"
  | "nextPageOrSystem";

export type FullScoreScrollRequest = {
  systemId: SystemId;
  measureId?: MeasureId;
  reason: "caret-navigation";
  revision: number;
};

export type FullScoreCaretNavResult = {
  caret: FullScoreCaretState;
  scrollRequest: FullScoreScrollRequest | null;
};

const ZERO: Rational = Object.freeze({ numerator: 0, denominator: 1 });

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

function pageIndexMap(
  universe: FullScoreRangeUniverse
): Map<string, number> {
  const raw = universe.pageIndexBySystemId;
  if (!raw) return new Map();
  if (raw instanceof Map) return raw as Map<string, number>;
  return new Map(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
}

function visibleStaffs(
  universe: FullScoreRangeUniverse
): FullScoreStaffTopologyEntry[] {
  const visibleSet =
    universe.visibleInstrumentIds === undefined
      ? null
      : universe.visibleInstrumentIds instanceof Set
        ? (universe.visibleInstrumentIds as Set<string>)
        : new Set(Array.from(universe.visibleInstrumentIds, String));
  return universe.staffTopology
    .filter((entry) => {
      if (visibleSet) return visibleSet.has(String(entry.instrumentId));
      return entry.visible !== false;
    })
    .slice()
    .sort(
      (a, b) =>
        a.scoreOrder - b.scoreOrder ||
        String(a.staffId).localeCompare(String(b.staffId))
    );
}

function orderedMeasures(universe: FullScoreRangeUniverse): {
  measureId: MeasureId;
  systemId: SystemId;
  order: number;
}[] {
  if (universe.measures && universe.measures.length > 0) {
    return universe.measures.slice().sort((a, b) => a.order - b.order);
  }
  const order = measureOrderMap(universe);
  return [...order.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([measureId, ord]) => ({
      measureId: measureId as MeasureId,
      systemId: asSystemIdFallback(universe, measureId),
      order: ord,
    }));
}

function asSystemIdFallback(
  universe: FullScoreRangeUniverse,
  measureId: string
): SystemId {
  const fromNote = universe.notes.find(
    (n) => String(n.measureId) === String(measureId)
  );
  return (fromNote?.systemId ?? (`sys-${measureId}` as SystemId)) as SystemId;
}

function gridStep(universe: FullScoreRangeUniverse): Rational {
  const beats =
    universe.measureBeats && universe.measureBeats > 0
      ? universe.measureBeats
      : 4;
  return normalizeRational({
    numerator: 1,
    denominator: Math.max(4, beats * 4),
  });
}

function clampPositionInMeasure(position: Rational): Rational {
  const p = normalizeRational(position);
  if (p.numerator < 0) return ZERO;
  if (compareRational(p, { numerator: 1, denominator: 1 }) > 0) {
    return normalizeRational({ numerator: 1, denominator: 1 });
  }
  return p;
}

export function createVisibleFullScoreCaret(
  base: Omit<FullScoreCaretState, "visible" | "affinity"> & {
    affinity?: FullScoreCaretState["affinity"];
  }
): FullScoreCaretState {
  return Object.freeze({
    instrumentId: base.instrumentId,
    staffId: base.staffId,
    measureId: base.measureId,
    systemId: base.systemId,
    position: normalizeRational(base.position),
    affinity: base.affinity ?? "nearest",
    visible: true,
  });
}

export function hideFullScoreCaret(
  caret: Readonly<FullScoreCaretState>
): FullScoreCaretState {
  if (!caret.visible) return caret as FullScoreCaretState;
  return Object.freeze({ ...caret, visible: false });
}

export function caretFromMusicalPosition(
  position: FullScoreMusicalPosition,
  affinity: FullScoreCaretState["affinity"] = "nearest"
): FullScoreCaretState {
  return createVisibleFullScoreCaret({
    ...position,
    position: position.position,
    affinity,
  });
}

export function caretFromFullScoreEntity(
  entity: FullScoreEntityRef,
  affinity: FullScoreCaretState["affinity"] = "nearest",
  universe?: FullScoreRangeUniverse | null
): FullScoreCaretState {
  let position: Rational = ZERO;
  if (entity.type === "rest") {
    position = entity.position;
  } else if (universe && entity.type === "note") {
    const note = universe.notes.find(
      (n) => String(n.noteId) === String(entity.noteId)
    );
    if (note) position = note.position;
  } else if (universe && entity.type === "chord") {
    const first = entity.noteIds[0];
    const note = first
      ? universe.notes.find((n) => String(n.noteId) === String(first))
      : undefined;
    if (note) position = note.position;
  }
  return createVisibleFullScoreCaret({
    instrumentId: entity.instrumentId,
    staffId: entity.staffId,
    measureId: entity.measureId,
    systemId: entity.systemId,
    position,
    affinity,
  });
}

export function musicalPositionFromCaret(
  caret: Readonly<FullScoreCaretState>
): FullScoreMusicalPosition {
  return Object.freeze({
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    systemId: caret.systemId,
    position: normalizeRational(caret.position),
  });
}

function eventsOnStaff(
  universe: FullScoreRangeUniverse,
  staffId: string
): FullScoreRangeNote[] {
  const order = measureOrderMap(universe);
  return universe.notes
    .filter((n) => String(n.staffId) === String(staffId))
    .slice()
    .sort((a, b) => {
      const oa = order.get(String(a.measureId)) ?? 0;
      const ob = order.get(String(b.measureId)) ?? 0;
      if (oa !== ob) return oa - ob;
      return compareRational(a.position, b.position);
    });
}

function compareCaretToNote(
  caret: FullScoreCaretState,
  note: FullScoreRangeNote,
  order: Map<string, number>
): number {
  const oa = order.get(String(caret.measureId)) ?? 0;
  const ob = order.get(String(note.measureId)) ?? 0;
  if (oa !== ob) return oa - ob;
  return compareRational(caret.position, note.position);
}

function moveHorizontal(
  caret: FullScoreCaretState,
  direction: -1 | 1,
  universe: FullScoreRangeUniverse
): FullScoreCaretState {
  const order = measureOrderMap(universe);
  const events = eventsOnStaff(universe, String(caret.staffId));
  if (direction > 0) {
    const next = events.find((n) => compareCaretToNote(caret, n, order) < 0);
    if (next) {
      return createVisibleFullScoreCaret({
        instrumentId: next.instrumentId,
        staffId: next.staffId,
        measureId: next.measureId,
        systemId: next.systemId,
        position: next.position,
        affinity: "after",
      });
    }
  } else {
    for (let i = events.length - 1; i >= 0; i--) {
      const prev = events[i]!;
      if (compareCaretToNote(caret, prev, order) > 0) {
        return createVisibleFullScoreCaret({
          instrumentId: prev.instrumentId,
          staffId: prev.staffId,
          measureId: prev.measureId,
          systemId: prev.systemId,
          position: prev.position,
          affinity: "before",
        });
      }
    }
  }

  const measures = orderedMeasures(universe);
  const measureIdx = measures.findIndex(
    (m) => String(m.measureId) === String(caret.measureId)
  );
  const step = gridStep(universe);
  if (direction > 0) {
    const advanced = addRational(caret.position, step);
    if (compareRational(advanced, { numerator: 1, denominator: 1 }) < 0) {
      return createVisibleFullScoreCaret({
        ...caret,
        position: advanced,
        affinity: "after",
      });
    }
    const nextMeasure = measures[measureIdx + 1];
    if (nextMeasure) {
      return createVisibleFullScoreCaret({
        instrumentId: caret.instrumentId,
        staffId: caret.staffId,
        measureId: nextMeasure.measureId,
        systemId: nextMeasure.systemId,
        position: ZERO,
        affinity: "after",
      });
    }
    return createVisibleFullScoreCaret({
      ...caret,
      position: normalizeRational({ numerator: 1, denominator: 1 }),
      affinity: "after",
    });
  }

  if (compareRational(caret.position, ZERO) > 0) {
    const retreated = subtractRational(caret.position, step);
    return createVisibleFullScoreCaret({
      ...caret,
      position: clampPositionInMeasure(
        compareRational(retreated, ZERO) < 0 ? ZERO : retreated
      ),
      affinity: "before",
    });
  }
  const prevMeasure = measures[measureIdx - 1];
  if (prevMeasure) {
    return createVisibleFullScoreCaret({
      instrumentId: caret.instrumentId,
      staffId: caret.staffId,
      measureId: prevMeasure.measureId,
      systemId: prevMeasure.systemId,
      position: normalizeRational({ numerator: 1, denominator: 1 }),
      affinity: "before",
    });
  }
  return createVisibleFullScoreCaret({ ...caret, affinity: "before" });
}

function moveVertical(
  caret: FullScoreCaretState,
  direction: -1 | 1,
  universe: FullScoreRangeUniverse
): FullScoreCaretState {
  const staffs = visibleStaffs(universe);
  const idx = staffs.findIndex((s) => String(s.staffId) === String(caret.staffId));
  if (idx < 0) {
    const fallback = staffs[0];
    if (!fallback) return caret as FullScoreCaretState;
    return createVisibleFullScoreCaret({
      instrumentId: fallback.instrumentId,
      staffId: fallback.staffId,
      measureId: caret.measureId,
      systemId: caret.systemId,
      position: caret.position,
      affinity: "nearest",
    });
  }
  const next = staffs[idx + direction];
  if (!next) return createVisibleFullScoreCaret({ ...caret });
  return createVisibleFullScoreCaret({
    instrumentId: next.instrumentId,
    staffId: next.staffId,
    measureId: caret.measureId,
    systemId: caret.systemId,
    position: caret.position,
    affinity: "nearest",
  });
}

function moveMeasure(
  caret: FullScoreCaretState,
  direction: -1 | 1,
  universe: FullScoreRangeUniverse
): FullScoreCaretState {
  const measures = orderedMeasures(universe);
  const idx = measures.findIndex(
    (m) => String(m.measureId) === String(caret.measureId)
  );
  const target = measures[idx + direction];
  if (!target) return createVisibleFullScoreCaret({ ...caret });
  return createVisibleFullScoreCaret({
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: target.measureId,
    systemId: target.systemId,
    position: caret.position,
    affinity: "nearest",
  });
}

function movePageOrSystem(
  caret: FullScoreCaretState,
  direction: -1 | 1,
  universe: FullScoreRangeUniverse
): FullScoreCaretState {
  const pages = pageIndexMap(universe);
  const measures = orderedMeasures(universe);
  const currentPage = pages.get(String(caret.systemId)) ?? 0;
  const targetPage = currentPage + direction;
  const targetMeasures = measures.filter(
    (m) => (pages.get(String(m.systemId)) ?? 0) === targetPage
  );
  if (targetMeasures.length === 0) {
    return moveMeasure(caret, direction, universe);
  }
  const pageMeasuresCurrent = measures.filter(
    (m) => (pages.get(String(m.systemId)) ?? 0) === currentPage
  );
  const localIdx = pageMeasuresCurrent.findIndex(
    (m) => String(m.measureId) === String(caret.measureId)
  );
  const pick =
    targetMeasures[
      Math.min(Math.max(localIdx, 0), targetMeasures.length - 1)
    ] ?? targetMeasures[0]!;
  return createVisibleFullScoreCaret({
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: pick.measureId,
    systemId: pick.systemId,
    position: caret.position,
    affinity: "nearest",
  });
}

let scrollRevision = 0;

function makeScrollRequest(
  caret: FullScoreCaretState
): FullScoreScrollRequest {
  scrollRevision += 1;
  return {
    systemId: caret.systemId,
    measureId: caret.measureId,
    reason: "caret-navigation",
    revision: scrollRevision,
  };
}

export function navigateFullScoreCaret(
  caret: Readonly<FullScoreCaretState>,
  command: FullScoreCaretNavCommand,
  universe: FullScoreRangeUniverse
): FullScoreCaretNavResult {
  const base = caret.visible
    ? (caret as FullScoreCaretState)
    : createVisibleFullScoreCaret(caret);

  let next: FullScoreCaretState;
  switch (command) {
    case "left":
      next = moveHorizontal(base, -1, universe);
      break;
    case "right":
      next = moveHorizontal(base, 1, universe);
      break;
    case "up":
      next = moveVertical(base, -1, universe);
      break;
    case "down":
      next = moveVertical(base, 1, universe);
      break;
    case "prevMeasure":
      next = moveMeasure(base, -1, universe);
      break;
    case "nextMeasure":
      next = moveMeasure(base, 1, universe);
      break;
    case "measureStart":
      next = createVisibleFullScoreCaret({
        ...base,
        position: ZERO,
        affinity: "before",
      });
      break;
    case "measureEnd":
      next = createVisibleFullScoreCaret({
        ...base,
        position: normalizeRational({ numerator: 1, denominator: 1 }),
        affinity: "after",
      });
      break;
    case "scoreStart": {
      const measures = orderedMeasures(universe);
      const staffs = visibleStaffs(universe);
      const firstMeasure = measures[0];
      const firstStaff = staffs[0];
      if (!firstMeasure || !firstStaff) {
        next = createVisibleFullScoreCaret(base);
        break;
      }
      next = createVisibleFullScoreCaret({
        instrumentId: firstStaff.instrumentId,
        staffId: firstStaff.staffId,
        measureId: firstMeasure.measureId,
        systemId: firstMeasure.systemId,
        position: ZERO,
        affinity: "before",
      });
      break;
    }
    case "scoreEnd": {
      const measures = orderedMeasures(universe);
      const staffs = visibleStaffs(universe);
      const lastMeasure = measures[measures.length - 1];
      const lastStaff = staffs[staffs.length - 1];
      if (!lastMeasure || !lastStaff) {
        next = createVisibleFullScoreCaret(base);
        break;
      }
      next = createVisibleFullScoreCaret({
        instrumentId: lastStaff.instrumentId,
        staffId: lastStaff.staffId,
        measureId: lastMeasure.measureId,
        systemId: lastMeasure.systemId,
        position: normalizeRational({ numerator: 1, denominator: 1 }),
        affinity: "after",
      });
      break;
    }
    case "prevPageOrSystem":
      next = movePageOrSystem(base, -1, universe);
      break;
    case "nextPageOrSystem":
      next = movePageOrSystem(base, 1, universe);
      break;
    default:
      next = createVisibleFullScoreCaret(base);
  }

  const scrollRequest =
    String(next.systemId) !== String(base.systemId) ||
    String(next.measureId) !== String(base.measureId)
      ? makeScrollRequest(next)
      : null;

  return { caret: next, scrollRequest };
}

export function reconcileFullScoreCaret(
  caret: Readonly<FullScoreCaretState> | null,
  universe: FullScoreRangeUniverse
): FullScoreCaretState | null {
  if (!caret) return null;
  const staffs = visibleStaffs(universe);
  const measures = orderedMeasures(universe);
  if (staffs.length === 0 || measures.length === 0) {
    return hideFullScoreCaret(caret);
  }

  let staff =
    staffs.find((s) => String(s.staffId) === String(caret.staffId)) ?? null;
  if (!staff) {
    const originalOrder =
      universe.staffTopology.find(
        (t) => String(t.staffId) === String(caret.staffId)
      )?.scoreOrder ?? staffs[0]!.scoreOrder;
    staff = staffs.reduce((best, entry) =>
      Math.abs(entry.scoreOrder - originalOrder) <
      Math.abs(best.scoreOrder - originalOrder)
        ? entry
        : best
    );
  }

  const order = measureOrderMap(universe);
  const caretOrder = order.get(String(caret.measureId));
  let measure = measures.find(
    (m) => String(m.measureId) === String(caret.measureId)
  );
  if (!measure) {
    if (caretOrder === undefined) {
      measure = measures[0]!;
    } else {
      measure = measures.reduce((best, entry) =>
        Math.abs(entry.order - caretOrder) < Math.abs(best.order - caretOrder)
          ? entry
          : best
      );
    }
  }

  return createVisibleFullScoreCaret({
    instrumentId: staff.instrumentId,
    staffId: staff.staffId,
    measureId: measure.measureId,
    systemId: measure.systemId,
    position: clampPositionInMeasure(caret.position),
    affinity: caret.affinity,
  });
}

export function applyFullScoreEscape(
  selection: Readonly<FullScoreSelectionState>,
  caret: Readonly<FullScoreCaretState> | null
): {
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null;
  clearedSelection: boolean;
} {
  const hasSelection =
    selection.mode !== "none" ||
    selection.selectedEntities.length > 0 ||
    selection.range !== undefined;
  if (hasSelection) {
    return {
      selection: Object.freeze({
        mode: "none" as const,
        selectedEntities: Object.freeze([] as FullScoreEntityRef[]),
        revision: selection.revision + 1,
      }),
      caret: caret ? createVisibleFullScoreCaret(caret) : null,
      clearedSelection: true,
    };
  }
  return {
    selection: selection as FullScoreSelectionState,
    caret: caret ? hideFullScoreCaret(caret) : null,
    clearedSelection: false,
  };
}

export function clearRangeExtensionFocus(
  selection: Readonly<FullScoreSelectionState>
): FullScoreSelectionState {
  if (selection.mode !== "range" && !selection.range) {
    return selection as FullScoreSelectionState;
  }
  return Object.freeze({
    mode: "none" as const,
    selectedEntities: Object.freeze([] as FullScoreEntityRef[]),
    revision: selection.revision + 1,
  });
}

export function extendRangeWithCaretNavigation(
  selection: Readonly<FullScoreSelectionState>,
  previousCaret: Readonly<FullScoreCaretState> | null,
  nextCaret: Readonly<FullScoreCaretState>,
  universe: FullScoreRangeUniverse
): FullScoreSelectionState {
  const anchorValue =
    selection.anchor ??
    selection.selectedEntities[0] ??
    (previousCaret ? musicalPositionFromCaret(previousCaret) : null);
  if (!anchorValue) {
    return normalizeFullScoreRangeSelection(
      selection,
      buildFullScoreRangeFromEndpoints(
        musicalPositionFromCaret(nextCaret),
        musicalPositionFromCaret(nextCaret),
        universe
      ),
      universe
    );
  }
  const start =
    "type" in anchorValue
      ? {
          instrumentId: anchorValue.instrumentId,
          staffId: anchorValue.staffId,
          measureId: anchorValue.measureId,
          systemId: anchorValue.systemId,
          position: ZERO,
        }
      : {
          instrumentId: anchorValue.instrumentId,
          staffId: anchorValue.staffId,
          measureId: anchorValue.measureId,
          systemId: anchorValue.systemId,
          position: normalizeRational(anchorValue.position),
        };
  return normalizeFullScoreRangeSelection(
    selection,
    buildFullScoreRangeFromEndpoints(
      start,
      musicalPositionFromCaret(nextCaret),
      universe
    ),
    universe
  );
}

export function matchFullScoreCaretNavKey(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey?: boolean;
}): FullScoreCaretNavCommand | null {
  if (event.altKey) return null;
  const meta = event.ctrlKey || event.metaKey;
  switch (event.key) {
    case "ArrowLeft":
      return meta ? "prevMeasure" : "left";
    case "ArrowRight":
      return meta ? "nextMeasure" : "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "Home":
      return meta ? "scoreStart" : "measureStart";
    case "End":
      return meta ? "scoreEnd" : "measureEnd";
    case "PageUp":
      return "prevPageOrSystem";
    case "PageDown":
      return "nextPageOrSystem";
    default:
      return null;
  }
}
