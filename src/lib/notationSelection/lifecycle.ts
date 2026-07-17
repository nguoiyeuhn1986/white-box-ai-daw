/**
 * Phase 3G.1 — Canonical notation selection lifecycle (pure).
 */

import {
  NOTATION_SELECTION_DIAGNOSTIC_CODES,
  type NotationSelectionDiagnostic,
} from "./diagnostics";
import type {
  CanonicalNotationSelection,
  CanonicalNotationSelectionUniverse,
  NotationSelectionSurface,
} from "./types";

function toIdSet(
  value: ReadonlySet<string> | readonly string[] | undefined
): Set<string> | null {
  if (value === undefined) return null;
  if (value instanceof Set) return value as Set<string>;
  return new Set(Array.from(value as readonly string[], String));
}

function canonicalTargetId(selection: CanonicalNotationSelection): string | null {
  switch (selection.type) {
    case "note":
      return String(selection.noteId);
    case "chord":
      return selection.noteIds.map(String).join(",");
    case "range":
      return `${selection.range.start.measureId}:${selection.range.end.measureId}`;
    case "relation":
      return selection.relationId;
    case "expressiveMark":
      return selection.markId;
    case "performanceMark":
      return selection.markId;
    default:
      return null;
  }
}

export function revalidateCanonicalNotationSelection(input: {
  selection: CanonicalNotationSelection | null;
  surface: NotationSelectionSurface;
  expectedSurface: NotationSelectionSurface;
  universe?: CanonicalNotationSelectionUniverse;
  activeInstrumentId?: string | null;
}): {
  selection: CanonicalNotationSelection | null;
  diagnostics: NotationSelectionDiagnostic[];
} {
  const diagnostics: NotationSelectionDiagnostic[] = [];
  const { selection } = input;

  if (!selection) {
    return { selection: null, diagnostics };
  }

  if (input.surface !== input.expectedSurface) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_SURFACE_STALE,
      severity: "warning",
      message: "Selection surface does not match active editor surface",
      surface: input.surface,
      selectionType: selection.type,
    });
    return { selection: null, diagnostics };
  }

  if (
    input.activeInstrumentId &&
    "instrumentId" in selection &&
    String(selection.instrumentId) !== String(input.activeInstrumentId)
  ) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_INSTRUMENT_MISMATCH,
      severity: "warning",
      message: "Selection instrument is not visible in the active context",
      canonicalId: canonicalTargetId(selection) ?? undefined,
      selectionType: selection.type,
    });
    return { selection: null, diagnostics };
  }

  const universe = input.universe;
  if (!universe) {
    return { selection, diagnostics };
  }

  const instrumentIds = toIdSet(universe.instrumentIds);
  if (
    instrumentIds &&
    "instrumentId" in selection &&
    !instrumentIds.has(String(selection.instrumentId))
  ) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_TARGET_MISSING,
      severity: "warning",
      message: "Selected instrument is no longer in the live universe",
      canonicalId: canonicalTargetId(selection) ?? undefined,
      selectionType: selection.type,
    });
    return { selection: null, diagnostics };
  }

  if (selection.type === "note") {
    const noteIds = toIdSet(universe.noteIds);
    if (noteIds && !noteIds.has(String(selection.noteId))) {
      diagnostics.push({
        code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_TARGET_MISSING,
        severity: "warning",
        message: "Selected note no longer exists",
        canonicalId: String(selection.noteId),
        selectionType: selection.type,
      });
      return { selection: null, diagnostics };
    }
  }

  if (selection.type === "relation") {
    const relationIds = toIdSet(universe.relationIds);
    if (relationIds && !relationIds.has(selection.relationId)) {
      diagnostics.push({
        code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_TARGET_MISSING,
        severity: "warning",
        message: "Selected relation no longer exists",
        canonicalId: selection.relationId,
        selectionType: selection.type,
      });
      return { selection: null, diagnostics };
    }
  }

  if (selection.type === "expressiveMark") {
    const markIds = toIdSet(universe.expressiveMarkIds);
    if (markIds && !markIds.has(selection.markId)) {
      diagnostics.push({
        code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_TARGET_MISSING,
        severity: "warning",
        message: "Selected expressive mark no longer exists",
        canonicalId: selection.markId,
        selectionType: selection.type,
      });
      return { selection: null, diagnostics };
    }
  }

  if (selection.type === "performanceMark") {
    const markIds = toIdSet(universe.performanceMarkIds);
    if (markIds && !markIds.has(selection.markId)) {
      diagnostics.push({
        code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_TARGET_MISSING,
        severity: "warning",
        message: "Selected performance mark no longer exists",
        canonicalId: selection.markId,
        selectionType: selection.type,
      });
      return { selection: null, diagnostics };
    }
  }

  return { selection, diagnostics };
}

export function clearCanonicalSelectionOnSurfaceChange(
  selection: CanonicalNotationSelection | null,
  fromSurface: NotationSelectionSurface,
  toSurface: NotationSelectionSurface
): CanonicalNotationSelection | null {
  if (!selection || fromSurface === toSurface) return selection;
  return null;
}

export function selectionSurvivesLayoutChange(
  selection: CanonicalNotationSelection | null
): boolean {
  return selection !== null;
}

export function validateCanonicalHitFragment(input: {
  hit: {
    selection: CanonicalNotationSelection;
    visualFragmentId?: string;
    systemId?: string;
  };
  mountedSystemIds: ReadonlySet<string>;
  layoutRevisionBySystem: Readonly<Record<string, string>>;
  expectedLayoutRevision?: string;
}): NotationSelectionDiagnostic[] {
  const diagnostics: NotationSelectionDiagnostic[] = [];
  const canonicalId = canonicalTargetId(input.hit.selection);
  if (!canonicalId) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_CANONICAL_ID_MISSING,
      severity: "error",
      message: "Hit fragment is missing a canonical selection id",
      selectionType: input.hit.selection.type,
    });
  }

  const systemKey = input.hit.systemId ? String(input.hit.systemId) : null;
  if (systemKey && !input.mountedSystemIds.has(systemKey)) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_FRAGMENT_STALE,
      severity: "warning",
      message: "Hit fragment belongs to an unmounted system",
      systemId: systemKey,
      canonicalId: canonicalId ?? undefined,
    });
  }

  if (
    systemKey &&
    input.expectedLayoutRevision &&
    input.layoutRevisionBySystem[systemKey] !== input.expectedLayoutRevision
  ) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_FRAGMENT_STALE,
      severity: "warning",
      message: "Hit fragment layout revision is stale",
      systemId: systemKey,
      canonicalId: canonicalId ?? undefined,
    });
  }

  return diagnostics;
}

export function detectHitPriorityConflict(
  winner: { priority: number; selection: CanonicalNotationSelection },
  candidates: readonly { priority: number; selection: CanonicalNotationSelection }[]
): NotationSelectionDiagnostic | null {
  const tied = candidates.filter((c) => c.priority === winner.priority);
  if (tied.length <= 1) return null;
  return {
    code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_PRIORITY_CONFLICT,
    severity: "info",
    message: "Multiple hit targets share the same priority tier",
    selectionType: winner.selection.type,
  };
}
