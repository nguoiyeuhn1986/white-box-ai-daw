/**
 * Phase 3A.6 — Development ChangeSet completeness assertions.
 *
 * Fail safely with diagnostics (never throw). Callers may escalate to
 * conservative invalidation when diagnostics contain errors.
 */

import type { CommandBusHistoryState } from "./historyState";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import { asEditCommandId } from "./ids";
import { EMPTY_EDIT_CHANGE_SET } from "./changeSet";
import type { EditSystemMapping } from "./invalidationPlan";
import type { EditChangeSet, EditCommandDiagnostic } from "./types";

const ASSERT_COMMAND_ID = asEditCommandId("edit-changeset-assert");

function collectTrackNoteIds(state: CommandBusHistoryState): Set<string> {
  const ids = new Set<string>();
  for (const family of Object.values(state.tracks)) {
    for (const note of family) {
      ids.add(note.id);
    }
  }
  return ids;
}

function collectRoutingStaffIds(state: CommandBusHistoryState): Set<string> {
  const ids = new Set<string>();
  for (const assignment of Object.values(state.noteRouting.assignments)) {
    ids.add(String(assignment.staffId));
  }
  return ids;
}

function isEmptyChangeSet(changeSet: EditChangeSet): boolean {
  return (
    changeSet === EMPTY_EDIT_CHANGE_SET ||
    (!changeSet.structuralChange &&
      changeSet.noteIds.length === 0 &&
      changeSet.instrumentIds.length === 0 &&
      changeSet.staffIds.length === 0 &&
      changeSet.measureIds.length === 0 &&
      changeSet.relationIds.length === 0 &&
      changeSet.engravingMarkIds.length === 0)
  );
}

export type AssertAppliedChangeSetInput = {
  changeSet: EditChangeSet;
  beforeState: Readonly<CommandBusHistoryState>;
  afterState: Readonly<CommandBusHistoryState>;
  systemMapping?: EditSystemMapping;
  /** When true, missing structural flag on topology-like diffs is an error. */
  expectStructuralIfTopologyDiffers?: boolean;
};

/**
 * Assert ChangeSet completeness for an applied mutation.
 * Returns diagnostics only — does not throw.
 */
export function assertAppliedChangeSetCompleteness(
  input: AssertAppliedChangeSetInput
): EditCommandDiagnostic[] {
  const { changeSet, beforeState, afterState, systemMapping } = input;
  const diagnostics: EditCommandDiagnostic[] = [];

  if (isEmptyChangeSet(changeSet)) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_CHANGESET_EMPTY_AFTER_APPLY,
      severity: "error",
      commandId: ASSERT_COMMAND_ID,
      message: "Applied state change returned an empty ChangeSet",
    });
    return diagnostics;
  }

  const beforeNotes = collectTrackNoteIds(beforeState);
  const afterNotes = collectTrackNoteIds(afterState);
  const beforeStaffs = collectRoutingStaffIds(beforeState);
  const afterStaffs = collectRoutingStaffIds(afterState);

  for (const noteId of changeSet.noteIds) {
    const id = String(noteId);
    if (!beforeNotes.has(id) && !afterNotes.has(id)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_CHANGESET_ENTITY_MISSING,
        severity: "error",
        commandId: ASSERT_COMMAND_ID,
        message: `ChangeSet noteId "${id}" missing from before and after state`,
        entityIds: [id],
      });
    }
  }

  for (const staffId of changeSet.staffIds) {
    const id = String(staffId);
    if (!beforeStaffs.has(id) && !afterStaffs.has(id)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_CHANGESET_ENTITY_MISSING,
        severity: "error",
        commandId: ASSERT_COMMAND_ID,
        message: `ChangeSet staffId "${id}" missing from before and after routing`,
        entityIds: [id],
      });
    }
  }

  if (
    input.expectStructuralIfTopologyDiffers &&
    !changeSet.structuralChange &&
    beforeState.engravingMetaFingerprint !== afterState.engravingMetaFingerprint &&
    changeSet.staffIds.length > 0 &&
    changeSet.noteIds.length === 0
  ) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_CHANGESET_STRUCTURAL_UNMARKED,
      severity: "warning",
      commandId: ASSERT_COMMAND_ID,
      message: "Topology-like change without structuralChange flag",
    });
  }

  for (const relationId of changeSet.relationIds) {
    const span = systemMapping?.relationSpans?.[String(relationId)];
    const hasMeasureRange =
      (span?.measureIds && span.measureIds.length > 0) ||
      changeSet.measureIds.length > 0;
    const hasSystemRange = span?.systemIds && span.systemIds.length > 0;
    if (!hasMeasureRange && !hasSystemRange) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_CHANGESET_RELATION_RANGE_MISSING,
        severity: "error",
        commandId: ASSERT_COMMAND_ID,
        message: `Relation "${relationId}" missing measure/system range for invalidation`,
        entityIds: [String(relationId)],
      });
    }
  }

  return diagnostics;
}
