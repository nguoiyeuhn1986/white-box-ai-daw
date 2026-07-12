import type { NoteRoutingState, NoteStaffAssignment } from "@/types/noteRouting";
import type { Note, Tracks } from "@/types/music";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnosticCode,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

/**
 * Phase 2F.2E — paired-staff history + Full Score cache diagnostics.
 */

export type PartStaffHistoryDiagnosticCode =
  | "STAFF_ASSIGNMENT_NOT_RESTORED"
  | "STAFF_ROUTING_HISTORY_MISMATCH"
  | "FULL_SCORE_STAFF_CACHE_NOT_INVALIDATED"
  | "EXPLICIT_ROUTING_OVERWRITTEN";

const CODE_MAP: Record<
  PartStaffHistoryDiagnosticCode,
  OrchestralRenderDiagnosticCode
> = {
  STAFF_ASSIGNMENT_NOT_RESTORED: "STALE_VIEW_RENDER",
  STAFF_ROUTING_HISTORY_MISMATCH: "STALE_VIEW_RENDER",
  FULL_SCORE_STAFF_CACHE_NOT_INVALIDATED: "STALE_VIEW_RENDER",
  EXPLICIT_ROUTING_OVERWRITTEN: "INVALID_RENDER_MODEL",
};

export type PartStaffHistoryDiagnostic = {
  code: PartStaffHistoryDiagnosticCode;
  noteId?: string;
  message: string;
  expectedStaffId?: string;
  actualStaffId?: string;
  systemId?: string;
};

export type PartStaffHistoryDiagnosticDetails = {
  noteId?: string;
  expectedStaffId?: string;
  actualStaffId?: string;
  systemId?: string;
  contentHashBefore?: string;
  contentHashAfter?: string;
};

export function logPartStaffHistoryDiagnostic(
  code: PartStaffHistoryDiagnosticCode,
  message: string,
  details: PartStaffHistoryDiagnosticDetails = {}
): void {
  if (typeof process !== "undefined" && process.env.NODE_ENV === "production") {
    return;
  }

  const detailLines = Object.entries({
    phaseCode: code,
    noteId: details.noteId,
    expectedStaffId: details.expectedStaffId,
    actualStaffId: details.actualStaffId,
    systemId: details.systemId,
    contentHashBefore: details.contentHashBefore,
    contentHashAfter: details.contentHashAfter,
  })
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`);

  const diagnostic = createOrchestralDiagnostic(
    CODE_MAP[code],
    `[${code}] ${message}`,
    detailLines,
    { category: "layout" }
  );
  logOrchestralDiagnostic(diagnostic);
}

function assignmentEqual(
  a: NoteStaffAssignment | undefined,
  b: NoteStaffAssignment | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.noteId === b.noteId &&
    a.staffId === b.staffId &&
    a.origin === b.origin &&
    (a.voiceId ?? null) === (b.voiceId ?? null) &&
    (a.heuristicVersion ?? null) === (b.heuristicVersion ?? null)
  );
}

/**
 * Compare expected vs restored routing for specific notes after undo/redo.
 * Emits diagnostics when assignments diverge; returns the diagnostic list.
 */
export function verifyStaffRoutingHistoryRestore(input: {
  expected: NoteRoutingState;
  actual: NoteRoutingState;
  noteIds: readonly string[];
}): PartStaffHistoryDiagnostic[] {
  const diagnostics: PartStaffHistoryDiagnostic[] = [];

  for (const noteId of input.noteIds) {
    const expected = input.expected.assignments[noteId];
    const actual = input.actual.assignments[noteId];
    if (!assignmentEqual(expected, actual)) {
      const diagnostic: PartStaffHistoryDiagnostic = {
        code: "STAFF_ASSIGNMENT_NOT_RESTORED",
        noteId,
        message: `Staff assignment for note "${noteId}" was not restored exactly.`,
        expectedStaffId: expected?.staffId,
        actualStaffId: actual?.staffId,
      };
      diagnostics.push(diagnostic);
      logPartStaffHistoryDiagnostic(diagnostic.code, diagnostic.message, {
        noteId,
        expectedStaffId: expected?.staffId,
        actualStaffId: actual?.staffId,
      });
    }
  }

  // Fingerprint mismatch across the same note set is a history integrity signal.
  if (
    input.expected.contentFingerprint !== input.actual.contentFingerprint &&
    input.noteIds.some(
      (noteId) =>
        input.expected.assignments[noteId] || input.actual.assignments[noteId]
    )
  ) {
    diagnostics.push({
      code: "STAFF_ROUTING_HISTORY_MISMATCH",
      message: "noteRouting contentFingerprint diverged after history restore.",
    });
    logPartStaffHistoryDiagnostic(
      "STAFF_ROUTING_HISTORY_MISMATCH",
      "noteRouting contentFingerprint diverged after history restore."
    );
  }

  return diagnostics;
}

/**
 * Assert that an explicit assignment survived a pitch edit (no silent overwrite).
 */
export function verifyExplicitRoutingPreserved(input: {
  before: NoteStaffAssignment | undefined;
  after: NoteStaffAssignment | undefined;
  noteId: string;
}): PartStaffHistoryDiagnostic | null {
  if (!input.before || input.before.origin !== "explicit") return null;
  if (
    !input.after ||
    input.after.origin !== "explicit" ||
    input.after.staffId !== input.before.staffId
  ) {
    const diagnostic: PartStaffHistoryDiagnostic = {
      code: "EXPLICIT_ROUTING_OVERWRITTEN",
      noteId: input.noteId,
      message: `Explicit routing for "${input.noteId}" was overwritten during pitch editing.`,
      expectedStaffId: input.before.staffId,
      actualStaffId: input.after?.staffId,
    };
    logPartStaffHistoryDiagnostic(diagnostic.code, diagnostic.message, {
      noteId: input.noteId,
      expectedStaffId: input.before.staffId,
      actualStaffId: input.after?.staffId,
    });
    return diagnostic;
  }
  return null;
}

/**
 * Assert Full Score content hash changed for an affected system after a staff move.
 */
export function verifyFullScoreStaffCacheInvalidated(input: {
  systemId: string;
  contentHashBefore: string;
  contentHashAfter: string;
  cacheHadEntryBefore: boolean;
  cacheHasEntryAfter: boolean;
}): PartStaffHistoryDiagnostic | null {
  if (input.contentHashBefore === input.contentHashAfter) {
    const diagnostic: PartStaffHistoryDiagnostic = {
      code: "FULL_SCORE_STAFF_CACHE_NOT_INVALIDATED",
      systemId: input.systemId,
      message: `System "${input.systemId}" content hash did not change after staff assignment move.`,
    };
    logPartStaffHistoryDiagnostic(diagnostic.code, diagnostic.message, {
      systemId: input.systemId,
      contentHashBefore: input.contentHashBefore,
      contentHashAfter: input.contentHashAfter,
    });
    return diagnostic;
  }
  if (input.cacheHadEntryBefore && input.cacheHasEntryAfter) {
    const diagnostic: PartStaffHistoryDiagnostic = {
      code: "FULL_SCORE_STAFF_CACHE_NOT_INVALIDATED",
      systemId: input.systemId,
      message: `System "${input.systemId}" cache entry was not dropped after staff assignment move.`,
    };
    logPartStaffHistoryDiagnostic(diagnostic.code, diagnostic.message, {
      systemId: input.systemId,
    });
    return diagnostic;
  }
  return null;
}

/** Deep-clone tracks for history snapshots (notes must not share mutable refs). */
export function cloneTracksForHistory(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((note) => ({ ...note })),
    woodwinds: tracks.woodwinds.map((note) => ({ ...note })),
    brass: tracks.brass.map((note) => ({ ...note })),
    percussion: tracks.percussion.map((note) => ({ ...note })),
  };
}

export function findNoteInTracks(
  tracks: Tracks,
  noteId: string
): Note | undefined {
  for (const family of ["strings", "woodwinds", "brass", "percussion"] as const) {
    const found = tracks[family].find((note) => note.id === noteId);
    if (found) return found;
  }
  return undefined;
}
