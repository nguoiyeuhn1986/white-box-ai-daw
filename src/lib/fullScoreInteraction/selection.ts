/**
 * Phase 3B.1 — Pure Full Score selection helpers.
 *
 * Deterministic, immutable. No React / DOM / VexFlow / Zustand / history.
 */

import { compareRational, normalizeRational } from "@/lib/orchestralScore/position/rational";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreMusicalPosition,
  FullScoreSelectionRange,
  FullScoreSelectionState,
  FullScoreSelectionUniverse,
} from "./types";

const EMPTY_ENTITIES = Object.freeze(
  []
) as readonly FullScoreEntityRef[];

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function dedupeSortIds<T extends string>(ids: readonly T[]): readonly T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of ids) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(out) as readonly T[];
}

function toIdSet(
  value: ReadonlySet<string> | readonly string[] | undefined
): Set<string> | null {
  if (value === undefined) return null;
  if (value instanceof Set) return value as Set<string>;
  return new Set(Array.from(value as readonly string[], String));
}

function isMusicalPosition(
  value: FullScoreEntityRef | FullScoreMusicalPosition
): value is FullScoreMusicalPosition {
  return (
    value !== null &&
    typeof value === "object" &&
    "position" in value &&
    !("type" in value)
  );
}

function normalizePosition(
  position: FullScoreMusicalPosition
): FullScoreMusicalPosition {
  return Object.freeze({
    instrumentId: position.instrumentId,
    staffId: position.staffId,
    measureId: position.measureId,
    systemId: position.systemId,
    position: normalizeRational(position.position),
  });
}

/**
 * Empty ephemeral selection. Not persisted; revision starts at 0.
 */
export function createEmptyFullScoreSelection(): FullScoreSelectionState {
  return Object.freeze({
    mode: "none",
    selectedEntities: EMPTY_ENTITIES,
    revision: 0,
  });
}

/**
 * Empty hidden caret. Ephemeral UI only.
 */
export function createHiddenFullScoreCaret(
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
    visible: false,
  });
}

/**
 * Normalize a note/chord entity ref. Chord noteIds are deduped and sorted.
 * Does not mutate the input.
 */
export function normalizeFullScoreEntityRef(
  ref: FullScoreEntityRef
): FullScoreEntityRef {
  if (ref.type === "note") {
    return Object.freeze({
      type: "note" as const,
      ...(ref.eventId !== undefined ? { eventId: ref.eventId } : {}),
      noteId: ref.noteId,
      instrumentId: ref.instrumentId,
      staffId: ref.staffId,
      measureId: ref.measureId,
      systemId: ref.systemId,
      ...(ref.voiceId !== undefined ? { voiceId: ref.voiceId } : {}),
      ...(ref.position !== undefined
        ? { position: normalizeRational(ref.position) }
        : {}),
    });
  }

  if (ref.type === "rest") {
    return Object.freeze({
      type: "rest" as const,
      eventId: ref.eventId,
      ...(ref.noteId !== undefined ? { noteId: ref.noteId } : {}),
      instrumentId: ref.instrumentId,
      staffId: ref.staffId,
      measureId: ref.measureId,
      systemId: ref.systemId,
      position: normalizeRational(ref.position),
      ...(ref.voiceId !== undefined ? { voiceId: ref.voiceId } : {}),
    });
  }

  return Object.freeze({
    type: "chord",
    noteIds: dedupeSortIds(ref.noteIds as readonly NoteId[]),
    instrumentId: ref.instrumentId,
    staffId: ref.staffId,
    ...(ref.voiceId !== undefined ? { voiceId: ref.voiceId } : {}),
    measureId: ref.measureId,
    systemId: ref.systemId,
    ...(ref.position !== undefined
      ? { position: normalizeRational(ref.position) }
      : {}),
  });
}

/**
 * Normalize a range: musical start ≤ end, instrument/staff ID arrays sorted.
 */
export function normalizeFullScoreSelectionRange(
  range: FullScoreSelectionRange
): FullScoreSelectionRange {
  const start = normalizePosition(range.start);
  const end = normalizePosition(range.end);
  const ordered =
    compareFullScoreMusicalPositions(start, end) <= 0
      ? { start, end }
      : { start: end, end: start };

  return Object.freeze({
    start: ordered.start,
    end: ordered.end,
    instrumentIds: dedupeSortIds(
      range.instrumentIds as readonly InstrumentId[]
    ),
    staffIds: dedupeSortIds(range.staffIds as readonly StaffId[]),
  });
}

/**
 * Deterministic musical order for Full Score positions.
 * system → measure → rational position → staff → instrument.
 */
export function compareFullScoreMusicalPositions(
  a: FullScoreMusicalPosition,
  b: FullScoreMusicalPosition
): -1 | 0 | 1 {
  const system = String(a.systemId).localeCompare(String(b.systemId));
  if (system < 0) return -1;
  if (system > 0) return 1;

  const measure = String(a.measureId).localeCompare(String(b.measureId));
  if (measure < 0) return -1;
  if (measure > 0) return 1;

  const position = compareRational(a.position, b.position);
  if (position !== 0) return position;

  const staff = String(a.staffId).localeCompare(String(b.staffId));
  if (staff < 0) return -1;
  if (staff > 0) return 1;

  const instrument = String(a.instrumentId).localeCompare(
    String(b.instrumentId)
  );
  if (instrument < 0) return -1;
  if (instrument > 0) return 1;
  return 0;
}

function entityStillValid(
  ref: FullScoreEntityRef,
  universe: {
    notes: Set<string> | null;
    staffs: Set<string> | null;
    instruments: Set<string> | null;
    measures: Set<string> | null;
    systems: Set<string> | null;
  }
): FullScoreEntityRef | null {
  const normalized = normalizeFullScoreEntityRef(ref);

  if (universe.staffs && !universe.staffs.has(String(normalized.staffId))) {
    return null;
  }
  if (
    universe.instruments &&
    !universe.instruments.has(String(normalized.instrumentId))
  ) {
    return null;
  }
  if (
    universe.measures &&
    !universe.measures.has(String(normalized.measureId))
  ) {
    return null;
  }
  if (
    universe.systems &&
    !universe.systems.has(String(normalized.systemId))
  ) {
    return null;
  }

  if (normalized.type === "note" || normalized.type === "rest") {
    if (normalized.type === "rest" && normalized.noteId === undefined) {
      return normalized;
    }
    if (universe.notes && !universe.notes.has(String(normalized.noteId))) {
      return null;
    }
    return normalized;
  }

  const kept = universe.notes
    ? normalized.noteIds.filter((id) => universe.notes!.has(String(id)))
    : normalized.noteIds;
  if (kept.length === 0) return null;
  return normalizeFullScoreEntityRef({
    ...normalized,
    noteIds: kept as readonly NoteId[],
  });
}

function positionStillValid(
  position: FullScoreMusicalPosition,
  universe: {
    staffs: Set<string> | null;
    instruments: Set<string> | null;
    measures: Set<string> | null;
    systems: Set<string> | null;
  }
): FullScoreMusicalPosition | null {
  const normalized = normalizePosition(position);
  if (universe.staffs && !universe.staffs.has(String(normalized.staffId))) {
    return null;
  }
  if (
    universe.instruments &&
    !universe.instruments.has(String(normalized.instrumentId))
  ) {
    return null;
  }
  if (
    universe.measures &&
    !universe.measures.has(String(normalized.measureId))
  ) {
    return null;
  }
  if (
    universe.systems &&
    !universe.systems.has(String(normalized.systemId))
  ) {
    return null;
  }
  return normalized;
}

function pruneAnchorOrFocus(
  value: FullScoreEntityRef | FullScoreMusicalPosition | undefined,
  universe: {
    notes: Set<string> | null;
    staffs: Set<string> | null;
    instruments: Set<string> | null;
    measures: Set<string> | null;
    systems: Set<string> | null;
  }
): FullScoreEntityRef | FullScoreMusicalPosition | undefined {
  if (value === undefined) return undefined;
  if (isMusicalPosition(value)) {
    return positionStillValid(value, universe) ?? undefined;
  }
  return entityStillValid(value, universe) ?? undefined;
}

/**
 * Drop entities / anchors / range ends that reference missing IDs.
 * Bumps local selection revision only when content changes.
 * Never mutates the input state.
 */
export function pruneMissingFullScoreSelection(
  state: Readonly<FullScoreSelectionState>,
  universe: FullScoreSelectionUniverse
): FullScoreSelectionState {
  const sets = {
    notes: toIdSet(universe.noteIds),
    staffs: toIdSet(universe.staffIds),
    instruments: toIdSet(universe.instrumentIds),
    measures: toIdSet(universe.measureIds),
    systems: toIdSet(universe.systemIds),
  };

  const selectedEntities = Object.freeze(
    state.selectedEntities
      .map((entity) => entityStillValid(entity, sets))
      .filter((entity): entity is FullScoreEntityRef => entity !== null)
  );

  const anchor = pruneAnchorOrFocus(state.anchor, sets);
  const focus = pruneAnchorOrFocus(state.focus, sets);

  let range: FullScoreSelectionRange | undefined;
  if (state.range) {
    const start = positionStillValid(state.range.start, sets);
    const end = positionStillValid(state.range.end, sets);
    if (start && end) {
      const instrumentIds = sets.instruments
        ? state.range.instrumentIds.filter((id) =>
            sets.instruments!.has(String(id))
          )
        : state.range.instrumentIds;
      const staffIds = sets.staffs
        ? state.range.staffIds.filter((id) => sets.staffs!.has(String(id)))
        : state.range.staffIds;
      range = normalizeFullScoreSelectionRange({
        start,
        end,
        instrumentIds: instrumentIds as readonly InstrumentId[],
        staffIds: staffIds as readonly StaffId[],
      });
    }
  }

  const nextMode =
    selectedEntities.length === 0 &&
    range === undefined &&
    anchor === undefined &&
    focus === undefined
      ? "none"
      : state.mode === "none" && selectedEntities.length > 0
        ? selectedEntities[0]?.type === "chord"
          ? "chord"
          : selectedEntities[0]?.type === "rest"
            ? "rest"
            : "note"
        : state.mode === "none" && range
          ? "range"
          : selectedEntities.length === 0 &&
              range === undefined &&
              state.mode !== "none" &&
              state.mode !== "staff" &&
              state.mode !== "measure"
            ? "none"
            : state.mode;

  const changed =
    nextMode !== state.mode ||
    selectedEntities.length !== state.selectedEntities.length ||
    selectedEntities.some(
      (entity, index) =>
        JSON.stringify(entity) !== JSON.stringify(state.selectedEntities[index])
    ) ||
    JSON.stringify(anchor) !== JSON.stringify(state.anchor) ||
    JSON.stringify(focus) !== JSON.stringify(state.focus) ||
    JSON.stringify(range) !== JSON.stringify(state.range);

  if (!changed) {
    return state as FullScoreSelectionState;
  }

  const next: FullScoreSelectionState = {
    mode: nextMode,
    selectedEntities,
    revision: state.revision + 1,
  };
  if (anchor !== undefined) next.anchor = anchor;
  if (focus !== undefined) next.focus = focus;
  if (range !== undefined) next.range = range;
  return Object.freeze(next);
}

/**
 * Bump only the local selection revision (no EditRevision coupling).
 */
export function bumpFullScoreSelectionRevision(
  state: Readonly<FullScoreSelectionState>
): FullScoreSelectionState {
  return Object.freeze({
    ...state,
    selectedEntities: Object.freeze([...state.selectedEntities]),
    revision: state.revision + 1,
  });
}

// Re-export branded ID aliases for tests that build refs without importing types barrel.
export type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
  Rational,
};
