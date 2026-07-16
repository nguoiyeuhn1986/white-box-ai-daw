/**
 * Phase 3E.7 — Clipboard history, cache invalidation, and surface sync helpers.
 *
 * Pure verification / mapping utilities. No new clipboard features.
 * Does not persist clipboard into score history or project documents.
 */

import type { EditChangeSet } from "@/lib/editing/commandBus/types";
import type {
  EditInvalidationPlan,
  EditSystemMapping,
} from "@/lib/editing/commandBus/invalidationPlan";
import { deriveFullScoreMultiEditInvalidation } from "@/lib/fullScoreEditing/multiEditInvalidation";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { Tracks } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { VoiceRoutingState } from "@/lib/notation/voices/types";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
} from "@/types/orchestralScore";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import type { ClipboardFragment } from "./types";
import type { ClipboardFragmentStore } from "./fragmentStore";

function diag(
  code: ClipboardDiagnostic["code"],
  severity: ClipboardDiagnostic["severity"],
  message: string,
  entityIds?: string[]
): ClipboardDiagnostic {
  return { code, severity, message, entityIds };
}

export type ClipboardMutationResultShape = {
  status: "applied" | "rejected";
  historyEntryCreated: boolean;
  revisionIncremented: boolean;
  changeSet: EditChangeSet;
  invalidationPlan: EditInvalidationPlan;
  usedConservativeInvalidationFallback?: boolean;
};

/**
 * Verify copy produced no history, revision, or invalidation.
 */
export function verifyClipboardCopySideEffects(input: {
  result: ClipboardMutationResultShape;
  revisionBefore: number;
  revisionAfter: number;
}): ClipboardDiagnostic | null {
  if (input.result.status !== "applied") {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Copy verification requires applied status"
    );
  }
  if (input.result.historyEntryCreated) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Copy must not create a history entry"
    );
  }
  if (input.result.revisionIncremented) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Copy must not increment EditRevision"
    );
  }
  if (input.revisionAfter !== input.revisionBefore) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Copy must leave EditRevision unchanged"
    );
  }
  if (
    input.result.invalidationPlan.affectedSystemIds.length > 0 ||
    input.result.invalidationPlan.invalidateAllSystems
  ) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_CACHE_INVALIDATION_INCOMPLETE,
      "error",
      "Copy must produce empty cache invalidation"
    );
  }
  return null;
}

/**
 * Verify a mutating clipboard op created exactly one history entry and one revision bump.
 */
export function verifyClipboardHistoryShape(input: {
  result: ClipboardMutationResultShape;
  revisionBefore: number;
  revisionAfter: number;
  historyPastLengthBefore: number;
  historyPastLengthAfter: number;
}): ClipboardDiagnostic | null {
  if (input.result.status !== "applied") {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Expected applied clipboard mutation for history verification"
    );
  }
  if (!input.result.historyEntryCreated) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Clipboard mutation did not create a history entry"
    );
  }
  if (!input.result.revisionIncremented) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Clipboard mutation did not increment EditRevision"
    );
  }
  if (input.revisionAfter !== input.revisionBefore + 1) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "EditRevision did not increase by exactly one"
    );
  }
  if (input.historyPastLengthAfter !== input.historyPastLengthBefore + 1) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "History past length did not grow by exactly one entry"
    );
  }
  return null;
}

/**
 * Verify redo restored exact destination note IDs (paste/duplicate).
 */
export function verifyClipboardRedoIds(input: {
  expectedNoteIds: readonly NoteId[] | readonly string[];
  actualNoteIds: readonly string[];
}): ClipboardDiagnostic | null {
  const expected = [...input.expectedNoteIds].map(String).sort();
  const actual = [...input.actualNoteIds].map(String).sort();
  if (
    expected.length !== actual.length ||
    expected.some((id, i) => id !== actual[i])
  ) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_REDO_ID_MISMATCH,
      "error",
      "Redo did not restore exact generated destination note IDs",
      expected
    );
  }
  return null;
}

/**
 * Full Score and Current Part share the same tracks + routing — no duplicate store.
 */
export function verifyClipboardSurfaceSync(input: {
  fullScoreTracks: Tracks;
  currentPartTracks: Tracks;
  fullScoreNoteRouting: NoteRoutingState;
  currentPartNoteRouting: NoteRoutingState;
  fullScoreVoiceRouting?: VoiceRoutingState | null;
  currentPartVoiceRouting?: VoiceRoutingState | null;
  noteIds: readonly string[];
}): ClipboardDiagnostic | null {
  if (input.fullScoreTracks !== input.currentPartTracks) {
    // Reference inequality is OK if deep-equal; require deep note presence.
  }
  for (const noteId of input.noteIds) {
    const inFs = Object.values(input.fullScoreTracks)
      .flat()
      .some((n) => n?.id === noteId);
    const inCp = Object.values(input.currentPartTracks)
      .flat()
      .some((n) => n?.id === noteId);
    if (!inFs || !inCp) {
      return diag(
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SURFACE_SYNC_FAILED,
        "error",
        `Note "${noteId}" missing from Full Score or Current Part tracks`,
        [noteId]
      );
    }
    const fsRoute = input.fullScoreNoteRouting.assignments[noteId];
    const cpRoute = input.currentPartNoteRouting.assignments[noteId];
    if (!fsRoute || !cpRoute || String(fsRoute.staffId) !== String(cpRoute.staffId)) {
      return diag(
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SURFACE_SYNC_FAILED,
        "error",
        `Note routing desync for "${noteId}"`,
        [noteId]
      );
    }
    if (input.fullScoreVoiceRouting && input.currentPartVoiceRouting) {
      const fsVoice = input.fullScoreVoiceRouting.assignments[noteId];
      const cpVoice = input.currentPartVoiceRouting.assignments[noteId];
      if (
        !fsVoice ||
        !cpVoice ||
        String(fsVoice.voiceId) !== String(cpVoice.voiceId)
      ) {
        return diag(
          CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SURFACE_SYNC_FAILED,
          "error",
          `Voice routing desync for "${noteId}"`,
          [noteId]
        );
      }
    }
  }

  // No duplicate note IDs within either surface's tracks.
  for (const tracks of [input.fullScoreTracks, input.currentPartTracks]) {
    const seen = new Set<string>();
    for (const notes of Object.values(tracks)) {
      for (const note of notes ?? []) {
        if (!note?.id) continue;
        if (seen.has(note.id)) {
          return diag(
            CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SURFACE_SYNC_FAILED,
            "error",
            `Duplicate note id "${note.id}" after surface sync`,
            [note.id]
          );
        }
        seen.add(note.id);
      }
    }
  }
  return null;
}

/**
 * Selection-only updates must not invalidate score cache.
 */
export function verifyClipboardSelectionOnlyNoInvalidation(input: {
  invalidationPlan: EditInvalidationPlan;
}): ClipboardDiagnostic | null {
  if (
    input.invalidationPlan.affectedSystemIds.length > 0 ||
    input.invalidationPlan.invalidateAllSystems ||
    input.invalidationPlan.affectedMeasureIds.length > 0
  ) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_CACHE_INVALIDATION_INCOMPLETE,
      "error",
      "Selection-only clipboard update must not invalidate score cache"
    );
  }
  return null;
}

/**
 * Emit when invalidation fell back conservatively / mapping incomplete.
 */
export function clipboardCacheInvalidationIncompleteDiagnostic(
  message = "Clipboard invalidation fell back to conservative all-systems plan"
): ClipboardDiagnostic {
  return diag(
    CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_CACHE_INVALIDATION_INCOMPLETE,
    "warning",
    message
  );
}

/**
 * Build a reliable EditSystemMapping for clipboard invalidation tests.
 */
export function buildClipboardSystemMapping(input: {
  measureByNoteId: Readonly<Record<string, MeasureId>>;
  systemsByMeasureId: Readonly<Record<string, readonly SystemId[]>>;
  systemsByStaffId?: Readonly<Record<string, readonly SystemId[]>>;
  systemsByInstrumentId?: Readonly<Record<string, readonly SystemId[]>>;
  relationSpans?: EditSystemMapping["relationSpans"];
  allSystemIds: readonly SystemId[];
}): EditSystemMapping {
  return {
    reliable: true,
    measureByNoteId: { ...input.measureByNoteId },
    systemsByMeasureId: { ...input.systemsByMeasureId },
    ...(input.systemsByStaffId
      ? { systemsByStaffId: { ...input.systemsByStaffId } }
      : {}),
    ...(input.systemsByInstrumentId
      ? { systemsByInstrumentId: { ...input.systemsByInstrumentId } }
      : {}),
    ...(input.relationSpans ? { relationSpans: input.relationSpans } : {}),
    allSystemIds: Object.freeze([...input.allSystemIds]),
  };
}

/**
 * Derive invalidation and flag incomplete mapping for relation/staff-time spans.
 */
export function deriveClipboardInvalidationWithDiagnostics(input: {
  changeSet: EditChangeSet;
  systemMapping?: EditSystemMapping;
}): {
  plan: EditInvalidationPlan;
  diagnostics: ClipboardDiagnostic[];
  usedConservativeFallback: boolean;
} {
  const result = deriveFullScoreMultiEditInvalidation({
    changeSet: input.changeSet,
    systemMapping: input.systemMapping,
  });
  const diagnostics: ClipboardDiagnostic[] = [];
  if (result.usedConservativeFallback) {
    diagnostics.push(clipboardCacheInvalidationIncompleteDiagnostic());
  }
  if (
    input.changeSet.relationIds.length > 0 &&
    (!input.systemMapping?.relationSpans ||
      Object.keys(input.systemMapping.relationSpans).length === 0)
  ) {
    diagnostics.push(
      clipboardCacheInvalidationIncompleteDiagnostic(
        "Relation IDs present without relationSpans mapping"
      )
    );
  }
  return {
    plan: result.plan,
    diagnostics,
    usedConservativeFallback: result.usedConservativeFallback,
  };
}

/**
 * Clipboard must not live inside score history snapshots.
 */
export function assertClipboardAbsentFromHistorySnapshot(
  snapshot: NotationHistorySnapshot | CommandBusHistoryState | Record<string, unknown>
): ClipboardDiagnostic | null {
  if ("clipboard" in snapshot && (snapshot as { clipboard?: unknown }).clipboard != null) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Clipboard fragment must not be stored in score history snapshots"
    );
  }
  return null;
}

/**
 * Clipboard store retention check (paste must not clear; cut undo must retain).
 */
export function verifyClipboardStoreRetained(input: {
  store: ClipboardFragmentStore;
  expected: ClipboardFragment | null;
}): ClipboardDiagnostic | null {
  const actual = input.store.read();
  if (input.expected === null) {
    if (actual !== null) {
      return diag(
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
        "error",
        "Expected empty clipboard store"
      );
    }
    return null;
  }
  if (!actual) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Clipboard store was cleared unexpectedly"
    );
  }
  if (JSON.stringify(actual) !== JSON.stringify(input.expected)) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_HISTORY_MISMATCH,
      "error",
      "Clipboard fragment content changed unexpectedly"
    );
  }
  return null;
}

/**
 * Stale selection revision diagnostic for clipboard range/cut paths.
 */
export function clipboardStaleSelectionDiagnostic(
  sourceRevision: number,
  currentRevision: number
): ClipboardDiagnostic {
  return diag(
    CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_STALE_SELECTION,
    "error",
    `Clipboard selection revision ${sourceRevision} is stale; current is ${currentRevision}`
  );
}

/**
 * Destination ID collision diagnostic (alias of paste mint failure).
 */
export function clipboardDestinationIdCollisionDiagnostic(
  sourceNoteId: string
): ClipboardDiagnostic {
  return diag(
    CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_DESTINATION_ID_COLLISION,
    "error",
    `Unable to mint collision-free destination ID for ${sourceNoteId}`,
    [sourceNoteId]
  );
}

/**
 * Inspector-facing resolution: pasted note must exist in shared tracks + routing.
 */
export function verifyClipboardInspectorResolvesPastedEntity(input: {
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  noteId: string;
}): ClipboardDiagnostic | null {
  const note = Object.values(input.tracks)
    .flat()
    .find((n) => n?.id === input.noteId);
  if (!note) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SURFACE_SYNC_FAILED,
      "error",
      `Inspector cannot resolve pasted note "${input.noteId}"`,
      [input.noteId]
    );
  }
  if (!input.noteRouting.assignments[input.noteId]) {
    return diag(
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SURFACE_SYNC_FAILED,
      "error",
      `Inspector missing routing for pasted note "${input.noteId}"`,
      [input.noteId]
    );
  }
  return null;
}

export function collectTrackNoteIds(tracks: Tracks): string[] {
  return Object.values(tracks)
    .flat()
    .map((n) => n?.id)
    .filter((id): id is string => typeof id === "string");
}

export type { InstrumentId, MeasureId, StaffId, SystemId };
