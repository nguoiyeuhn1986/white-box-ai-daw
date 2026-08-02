/**
 * Phase 3D.7 — Pure post-edit selection + caret coordination.
 *
 * Prunes or patches Full Score selection after allowlisted mutations.
 * No history, cache, React, or score mutation.
 */

import { reconcileFullScoreSelection } from "@/lib/fullScoreInteraction/selectionActions";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreSelectionState,
} from "@/lib/fullScoreInteraction/types";
import type { NoteId, StaffId, VoiceId } from "@/types/orchestralScore";

export type FullScorePostEditEntityPatch = {
  noteId: NoteId | string;
  staffId?: StaffId;
  voiceId?: VoiceId;
};

export type FullScoreMultiScopeEditOperationType =
  | "delete"
  | "repitch"
  | "duration"
  | "timeMove"
  | "reassignStaff"
  | "reassignVoice";

export type CoordinateFullScorePostEditInput = {
  editApplied: boolean;
  operationType: FullScoreMultiScopeEditOperationType;
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null;
  /** Note IDs that still exist after a successful non-delete edit (or survivors after delete). */
  survivingNoteIds: ReadonlySet<string> | readonly string[];
  /** Note IDs removed by a successful delete. */
  deletedNoteIds?: ReadonlySet<string> | readonly string[];
  /** Staff/voice updates for reassignment ops (note entities only). */
  entityPatches?: readonly FullScorePostEditEntityPatch[];
};

export type CoordinateFullScorePostEditResult = {
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null;
};

function toIdSet(
  ids: ReadonlySet<string> | readonly string[] | undefined
): Set<string> {
  if (!ids) return new Set();
  if (ids instanceof Set) return new Set([...ids].map(String));
  return new Set([...ids].map(String));
}

function patchNoteEntity(
  entity: FullScoreEntityRef,
  patchByNoteId: ReadonlyMap<string, FullScorePostEditEntityPatch>
): FullScoreEntityRef {
  if (entity.type === "note" || entity.type === "rest") {
    if (entity.noteId === undefined) return entity;
    const patch = patchByNoteId.get(String(entity.noteId));
    if (!patch) return entity;
    return Object.freeze({
      ...entity,
      ...(patch.staffId !== undefined ? { staffId: patch.staffId } : {}),
      ...(patch.voiceId !== undefined ? { voiceId: patch.voiceId } : {}),
    });
  }

  // Chord: apply shared staff patch when every member maps to the same staffId.
  let staffId = entity.staffId;
  let staffChanged = false;
  let commonStaff: StaffId | undefined;
  let inconsistent = false;
  for (const noteId of entity.noteIds) {
    const patch = patchByNoteId.get(String(noteId));
    if (!patch?.staffId) continue;
    if (commonStaff === undefined) {
      commonStaff = patch.staffId;
    } else if (String(commonStaff) !== String(patch.staffId)) {
      inconsistent = true;
      break;
    }
  }
  if (!inconsistent && commonStaff !== undefined) {
    staffId = commonStaff;
    staffChanged = String(staffId) !== String(entity.staffId);
  }
  return staffChanged ? Object.freeze({ ...entity, staffId }) : entity;
}

function applyEntityPatches(
  selection: FullScoreSelectionState,
  entityPatches: readonly FullScorePostEditEntityPatch[]
): FullScoreSelectionState {
  if (entityPatches.length === 0) return selection;
  const patchByNoteId = new Map<string, FullScorePostEditEntityPatch>();
  for (const patch of entityPatches) {
    patchByNoteId.set(String(patch.noteId), patch);
  }

  const selectedEntities = selection.selectedEntities.map((entity) =>
    patchNoteEntity(entity, patchByNoteId)
  );
  const changed = selectedEntities.some(
    (entity, i) => entity !== selection.selectedEntities[i]
  );
  if (!changed) return selection;

  const nextEntities = Object.freeze(selectedEntities);
  const anchor =
    selection.anchor &&
    "type" in selection.anchor &&
    (selection.anchor.type === "note" || selection.anchor.type === "chord")
      ? patchNoteEntity(selection.anchor, patchByNoteId)
      : selection.anchor;
  const focus =
    selection.focus &&
    "type" in selection.focus &&
    (selection.focus.type === "note" || selection.focus.type === "chord")
      ? patchNoteEntity(selection.focus, patchByNoteId)
      : selection.focus;

  return Object.freeze({
    ...selection,
    selectedEntities: nextEntities,
    ...(anchor !== undefined ? { anchor } : {}),
    ...(focus !== undefined ? { focus } : {}),
    revision: selection.revision + 1,
  });
}

/**
 * After a successful Full Score edit: prune or patch selection.
 * Rejected edits leave selection and caret unchanged.
 * Caret is kept when still a valid structural position; otherwise left as-is
 * (mount/reconcile layers refine against live universe).
 */
export function coordinateFullScorePostEdit(
  input: CoordinateFullScorePostEditInput
): CoordinateFullScorePostEditResult {
  if (!input.editApplied) {
    return {
      selection: input.selection,
      caret: input.caret,
    };
  }

  const surviving = toIdSet(input.survivingNoteIds);
  const deleted = toIdSet(input.deletedNoteIds);

  if (input.operationType === "delete") {
    const selection = reconcileFullScoreSelection(input.selection, {
      noteIds: surviving,
    });
    // Keep caret if still visible; callers may further reconcile against universe.
    return {
      selection,
      caret: input.caret,
    };
  }

  // Non-delete: keep only entities whose notes still exist among survivors.
  // When survivors is empty, treat as "no prune filter" only if deleted is also
  // empty — callers should pass the live post-edit note id set (or target ids).
  const pruneUniverse =
    surviving.size > 0 || deleted.size > 0
      ? { noteIds: surviving }
      : { noteIds: surviving };

  let selection = reconcileFullScoreSelection(input.selection, pruneUniverse);

  if (
    (input.operationType === "reassignStaff" ||
      input.operationType === "reassignVoice") &&
    input.entityPatches &&
    input.entityPatches.length > 0
  ) {
    selection = applyEntityPatches(selection, input.entityPatches);
  }

  return {
    selection,
    caret: input.caret,
  };
}
