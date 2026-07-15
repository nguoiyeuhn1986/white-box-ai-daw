/**
 * Phase 3C.7 — Pure Full Score input history, invalidation, and sync helpers.
 *
 * No React / DOM / VexFlow. Does not create a second canonical note store.
 */

import type { CommandBusExecutionResult } from "@/lib/editing/commandBus/executeWithHistory";
import type { EditChangeSet } from "@/lib/editing/commandBus/types";
import {
  deriveEditInvalidationPlan,
  EMPTY_EDIT_INVALIDATION_PLAN,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "@/lib/editing/commandBus/invalidationPlan";
import type { EditSideEffectAdapter } from "@/lib/editing/commandBus/sideEffects";
import type { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import type { SystemCacheInvalidationPlan } from "@/lib/engraving/systemRenderInvalidation";
import { applySystemCacheInvalidationPlan } from "@/lib/engraving/systemRenderInvalidation";
import {
  reconcileFullScoreCaret,
} from "@/lib/fullScoreInteraction/caretNavigation";
import { reconcileFullScoreSelection } from "@/lib/fullScoreInteraction/selectionActions";
import type {
  FullScoreCaretState,
  FullScoreSelectionState,
  FullScoreSelectionUniverse,
} from "@/lib/fullScoreInteraction/types";
import type { FullScoreRangeUniverse } from "@/lib/fullScoreInteraction/rangeSelection";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { VoiceRoutingState } from "@/lib/notation/voices/types";
import type { Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
} from "@/types/orchestralScore";
import type { FullScoreMeasureCatalogEntry } from "./inputGrid";
import {
  FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES,
  fullScoreInputHistoryDiag,
  type FullScoreInputHistoryDiagnostic,
} from "./historyDiagnostics";
import type { FullScoreEditSession } from "./types";
import { asSystemId } from "@/types/orchestralScore";

/**
 * Build an EditSystemMapping from the measure catalog used for caret advancement.
 * Reliable when every measure maps to a system id.
 */
export function buildFullScoreInputSystemMapping(input: {
  measureCatalog: readonly FullScoreMeasureCatalogEntry[];
  noteMeasurePairs?: readonly { noteId: NoteId | string; measureId: MeasureId | string }[];
  staffIds?: readonly (StaffId | string)[];
  instrumentIds?: readonly (InstrumentId | string)[];
}): EditSystemMapping {
  const systemsByMeasureId: Record<string, readonly SystemId[]> = {};
  const allSystemIds: SystemId[] = [];
  const seenSystems = new Set<string>();

  for (const entry of input.measureCatalog) {
    const mid = String(entry.id);
    const sid = asSystemId(String(entry.systemId));
    systemsByMeasureId[mid] = Object.freeze([sid]);
    if (!seenSystems.has(String(sid))) {
      seenSystems.add(String(sid));
      allSystemIds.push(sid);
    }
  }

  const measureByNoteId: Record<string, MeasureId> = {};
  for (const pair of input.noteMeasurePairs ?? []) {
    measureByNoteId[String(pair.noteId)] = pair.measureId as MeasureId;
  }

  const noteSystems: SystemId[] = [];
  const noteSystemSeen = new Set<string>();
  for (const pair of input.noteMeasurePairs ?? []) {
    const sys = systemsByMeasureId[String(pair.measureId)];
    if (!sys) continue;
    for (const sid of sys) {
      if (noteSystemSeen.has(String(sid))) continue;
      noteSystemSeen.add(String(sid));
      noteSystems.push(sid);
    }
  }

  const systemsByStaffId: Record<string, readonly SystemId[]> = {};
  if (noteSystems.length > 0) {
    for (const staffId of input.staffIds ?? []) {
      systemsByStaffId[String(staffId)] = Object.freeze([...noteSystems]);
    }
  }

  const systemsByInstrumentId: Record<string, readonly SystemId[]> = {};
  if (noteSystems.length > 0) {
    for (const instrumentId of input.instrumentIds ?? []) {
      systemsByInstrumentId[String(instrumentId)] = Object.freeze([
        ...noteSystems,
      ]);
    }
  }

  return {
    reliable: input.measureCatalog.length > 0,
    systemsByMeasureId,
    measureByNoteId,
    ...(Object.keys(systemsByStaffId).length > 0
      ? { systemsByStaffId }
      : {}),
    ...(Object.keys(systemsByInstrumentId).length > 0
      ? { systemsByInstrumentId }
      : {}),
    allSystemIds: Object.freeze(allSystemIds),
  };
}

export function editInvalidationPlanToSystemCachePlan(
  plan: EditInvalidationPlan,
  reusableSystemIds: readonly string[] = []
): SystemCacheInvalidationPlan {
  return {
    zoomOnly: false,
    clearAll: plan.invalidateAllSystems,
    invalidateSystemIds: plan.affectedSystemIds.map(String),
    reusableSystemIds: [...reusableSystemIds],
    reasons: [],
  };
}

/**
 * Side-effect adapter that applies EditInvalidationPlan onto a SystemRenderCache.
 */
export function createSystemCacheEditSideEffectAdapter(
  cache: SystemRenderCache
): EditSideEffectAdapter {
  return {
    applyInvalidation(plan) {
      applySystemCacheInvalidationPlan(
        cache,
        editInvalidationPlanToSystemCachePlan(plan)
      );
    },
    publishEvent() {
      // Domain events optional for Full Score input path.
    },
    notifyDerivedScoreSync() {
      // Tracks are canonical — derived scoreEvents for key/tempo/meter unchanged.
    },
  };
}

export function verifyFullScoreInputHistoryShape(input: {
  execution: CommandBusExecutionResult | null;
  commandCount: number;
  historyPastLengthBefore: number;
  historyPastLengthAfter: number;
  revisionBefore: number;
  revisionAfter: number;
}): FullScoreInputHistoryDiagnostic | null {
  if (!input.execution || input.execution.status !== "applied") {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_HISTORY_MISMATCH,
      "error",
      "Expected applied insert execution for history verification"
    );
  }
  if (input.commandCount !== 1) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_HISTORY_MISMATCH,
      "error",
      `Expected one command in transaction, got ${input.commandCount}`
    );
  }
  if (!input.execution.historyEntryCreated) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_HISTORY_MISMATCH,
      "error",
      "Applied insert did not create a history entry"
    );
  }
  if (input.historyPastLengthAfter !== input.historyPastLengthBefore + 1) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_HISTORY_MISMATCH,
      "error",
      "Store historyPast did not grow by exactly one entry"
    );
  }
  if (!input.execution.revisionIncremented) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_HISTORY_MISMATCH,
      "error",
      "Applied insert did not increment EditRevision"
    );
  }
  if (input.revisionAfter !== input.revisionBefore + 1) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_HISTORY_MISMATCH,
      "error",
      "EditRevision did not increase by exactly one"
    );
  }
  return null;
}

export function verifyFullScoreInputRoutingRestored(input: {
  noteIds: readonly string[];
  expectedNoteRouting: NoteRoutingState;
  actualNoteRouting: NoteRoutingState;
  expectedVoiceRouting?: VoiceRoutingState | null;
  actualVoiceRouting?: VoiceRoutingState | null;
}): FullScoreInputHistoryDiagnostic | null {
  for (const noteId of input.noteIds) {
    const expectedStaff = input.expectedNoteRouting.assignments[noteId];
    const actualStaff = input.actualNoteRouting.assignments[noteId];
    if (!expectedStaff && !actualStaff) continue;
    if (
      !expectedStaff ||
      !actualStaff ||
      String(expectedStaff.staffId) !== String(actualStaff.staffId)
    ) {
      return fullScoreInputHistoryDiag(
        FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_ROUTING_NOT_RESTORED,
        "error",
        `Staff routing not restored for note ${noteId}`,
        noteId
      );
    }
    const expectedVoice =
      input.expectedVoiceRouting?.assignments?.[noteId]?.voiceId;
    const actualVoice =
      input.actualVoiceRouting?.assignments?.[noteId]?.voiceId;
    if (expectedVoice !== undefined || actualVoice !== undefined) {
      if (String(expectedVoice) !== String(actualVoice)) {
        return fullScoreInputHistoryDiag(
          FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_ROUTING_NOT_RESTORED,
          "error",
          `Voice routing not restored for note ${noteId}`,
          noteId
        );
      }
    }
  }
  return null;
}

function collectTrackNotes(tracks: Tracks) {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

export function verifyFullScoreInputCurrentPartSync(input: {
  tracks: Tracks;
  noteIds: readonly string[];
  instrumentId: string;
  noteRouting: NoteRoutingState;
  expectedStaffByNoteId?: Readonly<Record<string, string>>;
}): FullScoreInputHistoryDiagnostic | null {
  const notes = collectTrackNotes(input.tracks);
  const byId = new Map(notes.map((n) => [n.id, n]));
  for (const noteId of input.noteIds) {
    const note = byId.get(noteId);
    if (!note) {
      return fullScoreInputHistoryDiag(
        FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CURRENT_PART_DESYNC,
        "error",
        `Current Part tracks missing inserted note ${noteId}`,
        noteId
      );
    }
    if (note.instrument !== input.instrumentId) {
      return fullScoreInputHistoryDiag(
        FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CURRENT_PART_DESYNC,
        "error",
        `Inserted note ${noteId} instrument mismatch`,
        noteId
      );
    }
    const expectedStaff = input.expectedStaffByNoteId?.[noteId];
    if (expectedStaff) {
      const actual = input.noteRouting.assignments[noteId]?.staffId;
      if (String(actual) !== String(expectedStaff)) {
        return fullScoreInputHistoryDiag(
          FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CURRENT_PART_DESYNC,
          "error",
          `Staff assignment desync for ${noteId}`,
          noteId
        );
      }
    }
  }

  const counts = new Map<string, number>();
  for (const note of notes) {
    counts.set(note.id, (counts.get(note.id) ?? 0) + 1);
  }
  for (const noteId of input.noteIds) {
    if ((counts.get(noteId) ?? 0) > 1) {
      return fullScoreInputHistoryDiag(
        FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_DUPLICATE_AFTER_SYNC,
        "error",
        `Duplicate note id after sync: ${noteId}`,
        noteId
      );
    }
  }
  return null;
}

export function verifyFullScoreInputDerivedScoreEvents(input: {
  before: ScoreEventsState;
  after: ScoreEventsState;
}): FullScoreInputHistoryDiagnostic | null {
  const keys: (keyof ScoreEventsState)[] = [
    "tempoEvents",
    "keySignatureEvents",
    "timeSignatureEvents",
    "clefEvents",
    "rehearsalMarkEvents",
  ];
  for (const key of keys) {
    if (JSON.stringify(input.before[key]) !== JSON.stringify(input.after[key])) {
      return fullScoreInputHistoryDiag(
        FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_DERIVED_SYNC_FAILED,
        "error",
        `scoreEvents.${key} changed during note/chord insert`
      );
    }
  }
  return null;
}

export function verifyFullScoreInputCacheInvalidated(input: {
  plan: EditInvalidationPlan;
  affectedSystemId: string;
  unrelatedSystemId?: string;
  cacheHadAffectedBefore: boolean;
  cacheHasAffectedAfter: boolean;
  cacheHasUnrelatedAfter?: boolean;
}): FullScoreInputHistoryDiagnostic | null {
  if (input.plan === EMPTY_EDIT_INVALIDATION_PLAN) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED,
      "error",
      "Invalidation plan was empty after applied insert"
    );
  }
  if (input.plan.invalidateTopology) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED,
      "error",
      "Note/chord insert must not invalidate topology"
    );
  }
  const affected = input.plan.affectedSystemIds.map(String);
  if (!affected.includes(input.affectedSystemId) && !input.plan.invalidateAllSystems) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED,
      "error",
      `Affected system ${input.affectedSystemId} missing from invalidation plan`
    );
  }
  if (input.cacheHadAffectedBefore && input.cacheHasAffectedAfter) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED,
      "error",
      `Cache entry for ${input.affectedSystemId} was not invalidated`
    );
  }
  if (
    input.unrelatedSystemId &&
    input.cacheHasUnrelatedAfter === false &&
    !input.plan.invalidateAllSystems
  ) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED,
      "error",
      `Unrelated system ${input.unrelatedSystemId} was cleared unexpectedly`
    );
  }
  return null;
}

/**
 * Derive invalidation for an applied insert ChangeSet.
 */
export function deriveFullScoreInputInvalidationPlan(input: {
  changeSet: EditChangeSet;
  systemMapping: EditSystemMapping;
}): EditInvalidationPlan {
  return deriveEditInvalidationPlan({
    changeSet: input.changeSet,
    systemMapping: input.systemMapping,
  });
}

/**
 * Opening input mode / duration changes must not invalidate.
 */
export function assertNoInvalidationForInputSessionChange(): EditInvalidationPlan {
  return EMPTY_EDIT_INVALIDATION_PLAN;
}

export type ReconcileFullScoreUiAfterHistoryInput = {
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null;
  session: FullScoreEditSession;
  liveNoteIds: ReadonlySet<string> | readonly string[];
  universe?: FullScoreSelectionUniverse | null;
  caretUniverse?: FullScoreRangeUniverse | null;
};

export type ReconcileFullScoreUiAfterHistoryResult = {
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null;
  session: FullScoreEditSession;
};

/**
 * After Undo/Redo: prune missing selection entities and reconcile caret.
 * Session stays ephemeral — never written into score history.
 */
export function reconcileFullScoreUiAfterHistoryRestore(
  input: ReconcileFullScoreUiAfterHistoryInput
): ReconcileFullScoreUiAfterHistoryResult {
  const noteIdSet =
    input.liveNoteIds instanceof Set
      ? input.liveNoteIds
      : new Set([...input.liveNoteIds].map(String));

  const universe: FullScoreSelectionUniverse = {
    ...(input.universe ?? {}),
    noteIds: noteIdSet,
  };

  const selection = reconcileFullScoreSelection(input.selection, universe);
  const caret =
    input.caret && input.caretUniverse
      ? reconcileFullScoreCaret(input.caret, input.caretUniverse)
      : input.caret;

  let session = input.session;
  if (session.active && caret && caret.visible) {
    session = Object.freeze({
      ...session,
      instrumentId: caret.instrumentId,
      staffId: caret.staffId,
      measureId: caret.measureId,
      position: caret.position,
      revision: session.revision + 1,
    });
  } else if (session.active && (!caret || !caret.visible)) {
    session = Object.freeze({
      ...session,
      active: false,
      revision: session.revision + 1,
    });
  }

  return { selection, caret, session };
}

/**
 * Confirm canonical tracks are the only note source (no Full Score-only store).
 */
export function assertSingleCanonicalNoteSource(input: {
  moduleSource: string;
}): FullScoreInputHistoryDiagnostic | null {
  // Match intentional anti-patterns, not this helper's own documentation.
  if (
    /\bfullScoreOnlyNotes\b|\bsecondNoteStore\b/.test(input.moduleSource)
  ) {
    return fullScoreInputHistoryDiag(
      FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_DUPLICATE_AFTER_SYNC,
      "error",
      "Second canonical note source detected"
    );
  }
  return null;
}
