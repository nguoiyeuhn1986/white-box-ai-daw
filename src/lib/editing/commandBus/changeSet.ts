/**
 * Phase 3A.1 — Canonical empty change set and change-set builders.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
} from "@/types/orchestralScore";
import type { EditChangeSet } from "./types";

const EMPTY_IDS = Object.freeze([]) as readonly never[];

/** Shared immutable empty change set — reuse; do not allocate per noop/reject. */
export const EMPTY_EDIT_CHANGE_SET: EditChangeSet = Object.freeze({
  noteIds: EMPTY_IDS as readonly NoteId[],
  instrumentIds: EMPTY_IDS as readonly InstrumentId[],
  staffIds: EMPTY_IDS as readonly StaffId[],
  measureIds: EMPTY_IDS as readonly MeasureId[],
  relationIds: EMPTY_IDS as readonly string[],
  engravingMarkIds: EMPTY_IDS as readonly string[],
  structuralChange: false,
});

export type EditChangeSetInput = {
  noteIds?: readonly NoteId[];
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  measureIds?: readonly MeasureId[];
  relationIds?: readonly string[];
  engravingMarkIds?: readonly string[];
  structuralChange?: boolean;
};

export function createEditChangeSet(input: EditChangeSetInput = {}): EditChangeSet {
  const noteIds = input.noteIds ?? EMPTY_EDIT_CHANGE_SET.noteIds;
  const instrumentIds = input.instrumentIds ?? EMPTY_EDIT_CHANGE_SET.instrumentIds;
  const staffIds = input.staffIds ?? EMPTY_EDIT_CHANGE_SET.staffIds;
  const measureIds = input.measureIds ?? EMPTY_EDIT_CHANGE_SET.measureIds;
  const relationIds = input.relationIds ?? EMPTY_EDIT_CHANGE_SET.relationIds;
  const engravingMarkIds =
    input.engravingMarkIds ?? EMPTY_EDIT_CHANGE_SET.engravingMarkIds;
  const structuralChange = input.structuralChange ?? false;

  if (
    noteIds === EMPTY_EDIT_CHANGE_SET.noteIds &&
    instrumentIds === EMPTY_EDIT_CHANGE_SET.instrumentIds &&
    staffIds === EMPTY_EDIT_CHANGE_SET.staffIds &&
    measureIds === EMPTY_EDIT_CHANGE_SET.measureIds &&
    relationIds === EMPTY_EDIT_CHANGE_SET.relationIds &&
    engravingMarkIds === EMPTY_EDIT_CHANGE_SET.engravingMarkIds &&
    structuralChange === false
  ) {
    return EMPTY_EDIT_CHANGE_SET;
  }

  return Object.freeze({
    noteIds: Object.freeze([...noteIds]) as readonly NoteId[],
    instrumentIds: Object.freeze([...instrumentIds]) as readonly InstrumentId[],
    staffIds: Object.freeze([...staffIds]) as readonly StaffId[],
    measureIds: Object.freeze([...measureIds]) as readonly MeasureId[],
    relationIds: Object.freeze([...relationIds]) as readonly string[],
    engravingMarkIds: Object.freeze([...engravingMarkIds]) as readonly string[],
    structuralChange,
  });
}
