/**
 * Phase 3E.1 — Pure clipboard fragment helpers.
 * No React, Zustand, DOM, VexFlow, or browser APIs.
 */

import {
  addRational,
  beatUnitsToWholeOffset,
  compareRational,
  isNegativeRational,
  normalizeRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import { asMeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import {
  CLIPBOARD_FRAGMENT_VERSION,
  type ClipboardFragment,
  type ClipboardFragmentMetadata,
  type ClipboardNoteEntry,
  type ClipboardStaffLane,
  type ClipboardValidationResult,
} from "./types";

function cloneRational(r: Rational): Rational {
  return { numerator: r.numerator, denominator: r.denominator };
}

function emptyMetadata(): ClipboardFragmentMetadata {
  return {
    noteRouting: [],
    voiceRouting: [],
    relations: [],
    expressiveMarks: [],
    performanceMarks: [],
    staffTimeSpans: [],
  };
}

function cloneMetadata(
  metadata: ClipboardFragmentMetadata
): ClipboardFragmentMetadata {
  return {
    noteRouting: metadata.noteRouting.map((e) => ({ ...e })),
    voiceRouting: metadata.voiceRouting.map((e) => ({ ...e })),
    relations: metadata.relations.map((e) => ({
      ...e,
      sourceNoteIds: [...e.sourceNoteIds],
      fields: e.fields ? { ...e.fields } : undefined,
    })),
    expressiveMarks: metadata.expressiveMarks.map((e) => ({
      ...e,
      sourceNoteIds: e.sourceNoteIds ? [...e.sourceNoteIds] : undefined,
      start: e.start ? { ...e.start, relativePosition: cloneRational(e.start.relativePosition) } : undefined,
      end: e.end ? { ...e.end, relativePosition: cloneRational(e.end.relativePosition) } : undefined,
      fields: { ...e.fields },
    })),
    performanceMarks: metadata.performanceMarks.map((e) => ({
      ...e,
      sourceNoteIds: e.sourceNoteIds ? [...e.sourceNoteIds] : undefined,
      start: e.start ? { ...e.start, relativePosition: cloneRational(e.start.relativePosition) } : undefined,
      end: e.end ? { ...e.end, relativePosition: cloneRational(e.end.relativePosition) } : undefined,
      fields: { ...e.fields },
    })),
    staffTimeSpans: metadata.staffTimeSpans.map((e) => ({
      ...e,
      relativeStart: {
        ...e.relativeStart,
        relativePosition: cloneRational(e.relativeStart.relativePosition),
      },
      relativeEnd: e.relativeEnd
        ? {
            ...e.relativeEnd,
            relativePosition: cloneRational(e.relativeEnd.relativePosition),
          }
        : undefined,
      fields: { ...e.fields },
    })),
  };
}

function cloneNoteEntry(entry: ClipboardNoteEntry): ClipboardNoteEntry {
  return {
    sourceNoteId: entry.sourceNoteId,
    sourceInstrumentId: entry.sourceInstrumentId,
    sourceStaffId: entry.sourceStaffId,
    sourceVoiceId: entry.sourceVoiceId,
    relativeMeasureOffset: entry.relativeMeasureOffset,
    relativePosition: cloneRational(entry.relativePosition),
    note: { ...entry.note },
  };
}

function cloneLane(lane: ClipboardStaffLane): ClipboardStaffLane {
  return { ...lane };
}

function isValidRationalShape(r: Rational): boolean {
  return (
    typeof r === "object" &&
    r !== null &&
    Number.isFinite(r.numerator) &&
    Number.isFinite(r.denominator) &&
    r.denominator !== 0
  );
}

function noteEndRelative(entry: ClipboardNoteEntry): Rational {
  const measureSpan: Rational = {
    numerator: entry.relativeMeasureOffset,
    denominator: 1,
  };
  const noteDur = beatUnitsToWholeOffset(entry.note.duration);
  return addRational(
    addRational(measureSpan, entry.relativePosition),
    noteDur
  );
}

/**
 * Create an empty, valid clipboard fragment at a default origin.
 */
export function createEmptyClipboardFragment(
  origin?: ClipboardFragment["origin"]
): ClipboardFragment {
  return {
    version: CLIPBOARD_FRAGMENT_VERSION,
    origin: origin
      ? {
          startMeasureId: origin.startMeasureId,
          startPosition: cloneRational(
            isValidRationalShape(origin.startPosition)
              ? normalizeRational(origin.startPosition)
              : zeroOffset()
          ),
        }
      : {
          startMeasureId: asMeasureId("m0"),
          startPosition: zeroOffset(),
        },
    duration: zeroOffset(),
    lanes: [],
    notes: [],
    metadata: emptyMetadata(),
  };
}

/**
 * Deterministic note ordering:
 * relativeMeasureOffset → relativePosition → sourceStaffId → sourceNoteId.
 */
export function sortClipboardFragmentEntries(
  notes: readonly ClipboardNoteEntry[]
): ClipboardNoteEntry[] {
  return [...notes]
    .map(cloneNoteEntry)
    .sort((a, b) => {
      if (a.relativeMeasureOffset !== b.relativeMeasureOffset) {
        return a.relativeMeasureOffset - b.relativeMeasureOffset;
      }
      const pos = compareRational(a.relativePosition, b.relativePosition);
      if (pos !== 0) return pos;
      if (a.sourceStaffId !== b.sourceStaffId) {
        return a.sourceStaffId < b.sourceStaffId ? -1 : 1;
      }
      if (a.sourceNoteId !== b.sourceNoteId) {
        return a.sourceNoteId < b.sourceNoteId ? -1 : 1;
      }
      return 0;
    });
}

function sortLanes(lanes: readonly ClipboardStaffLane[]): ClipboardStaffLane[] {
  return [...lanes]
    .map(cloneLane)
    .sort((a, b) => {
      if (a.sourceStaffIndex !== b.sourceStaffIndex) {
        return a.sourceStaffIndex - b.sourceStaffIndex;
      }
      if (a.sourceInstrumentId !== b.sourceInstrumentId) {
        return a.sourceInstrumentId < b.sourceInstrumentId ? -1 : 1;
      }
      if (a.sourceStaffId !== b.sourceStaffId) {
        return a.sourceStaffId < b.sourceStaffId ? -1 : 1;
      }
      return 0;
    });
}

/**
 * Capture-time span from origin to the latest note end.
 * Measure offsets contribute as whole-note units for span estimation only;
 * remapping must not assume equal destination measure widths.
 */
export function computeClipboardFragmentDuration(
  notes: readonly ClipboardNoteEntry[]
): Rational {
  if (notes.length === 0) return zeroOffset();
  let maxEnd = zeroOffset();
  for (const entry of notes) {
    if (!Number.isFinite(entry.note.duration) || entry.note.duration < 0) {
      continue;
    }
    if (!isValidRationalShape(entry.relativePosition)) continue;
    if (
      !Number.isInteger(entry.relativeMeasureOffset) ||
      entry.relativeMeasureOffset < 0
    ) {
      continue;
    }
    const end = noteEndRelative(entry);
    if (compareRational(end, maxEnd) > 0) {
      maxEnd = end;
    }
  }
  return normalizeRational(maxEnd);
}

/**
 * Deep-clone and normalize a fragment (sort, rational normalize, recompute duration).
 * Does not mutate the input. Idempotent for already-normalized fragments.
 */
export function normalizeClipboardFragment(
  fragment: ClipboardFragment
): ClipboardFragment {
  const notes = sortClipboardFragmentEntries(fragment.notes).map((entry) => ({
    ...entry,
    relativePosition: isValidRationalShape(entry.relativePosition)
      ? normalizeRational(entry.relativePosition)
      : cloneRational(entry.relativePosition),
  }));
  const lanes = sortLanes(fragment.lanes);
  const originPosition = isValidRationalShape(fragment.origin.startPosition)
    ? normalizeRational(fragment.origin.startPosition)
    : cloneRational(fragment.origin.startPosition);

  return {
    version: fragment.version,
    origin: {
      startMeasureId: fragment.origin.startMeasureId,
      startPosition: originPosition,
    },
    sourceDocumentId: fragment.sourceDocumentId,
    duration: computeClipboardFragmentDuration(notes),
    lanes,
    notes,
    metadata: cloneMetadata(fragment.metadata),
  };
}

function pushDiag(
  diagnostics: ClipboardDiagnostic[],
  code: ClipboardDiagnostic["code"],
  severity: ClipboardDiagnostic["severity"],
  message: string,
  entityIds?: string[]
): void {
  diagnostics.push({
    code,
    severity,
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds } : {}),
  });
}

/**
 * Validate a clipboard fragment. Pure; does not mutate input.
 * `ok` is false when any error-severity diagnostic is present.
 */
export function validateClipboardFragment(
  fragment: ClipboardFragment
): ClipboardValidationResult {
  const diagnostics: ClipboardDiagnostic[] = [];

  if (fragment.version !== CLIPBOARD_FRAGMENT_VERSION) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_VERSION_UNSUPPORTED,
      "error",
      `Unsupported clipboard fragment version: ${String(fragment.version)}`
    );
  }

  if (!isValidRationalShape(fragment.origin.startPosition)) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_POSITION_INVALID,
      "error",
      "Origin startPosition is not a valid Rational"
    );
  } else if (isNegativeRational(fragment.origin.startPosition)) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_POSITION_INVALID,
      "error",
      "Origin startPosition must not be negative"
    );
  }

  if (
    !isValidRationalShape(fragment.duration) ||
    isNegativeRational(fragment.duration)
  ) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_DURATION_INVALID,
      "error",
      "Fragment duration must be a non-negative Rational"
    );
  }

  if (fragment.notes.length === 0) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_FRAGMENT_EMPTY,
      "warning",
      "Clipboard fragment contains no notes"
    );
  }

  const seenNotes = new Set<string>();
  for (const entry of fragment.notes) {
    const id = String(entry.sourceNoteId);
    if (seenNotes.has(id)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_DUPLICATE,
        "error",
        `Duplicate sourceNoteId: ${id}`,
        [id]
      );
    }
    seenNotes.add(id);

    if (
      !Number.isInteger(entry.relativeMeasureOffset) ||
      entry.relativeMeasureOffset < 0
    ) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_POSITION_INVALID,
        "error",
        `Invalid relativeMeasureOffset for note ${id}`,
        [id]
      );
    }

    if (!isValidRationalShape(entry.relativePosition)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_POSITION_INVALID,
        "error",
        `Invalid relativePosition for note ${id}`,
        [id]
      );
    } else if (isNegativeRational(entry.relativePosition)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_POSITION_INVALID,
        "error",
        `Negative relativePosition for note ${id}`,
        [id]
      );
    }

    if (!Number.isFinite(entry.note.duration) || entry.note.duration < 0) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_DURATION_INVALID,
        "error",
        `Invalid note duration for ${id}`,
        [id]
      );
    }
  }

  const laneKeys = new Set<string>();
  for (const lane of fragment.lanes) {
    const key = `${lane.sourceInstrumentId}::${lane.sourceStaffId}`;
    if (laneKeys.has(key)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_STAFF_LANE_DUPLICATE,
        "error",
        `Duplicate staff lane: ${key}`,
        [key]
      );
    }
    laneKeys.add(key);
  }

  const noteIdSet = seenNotes;

  const checkNoteRefs = (
    refs: readonly string[] | undefined,
    context: string,
    missingCode:
      | typeof CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_SOURCE_MISSING
      | typeof CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_RELATION_DEPENDENCY_MISSING
  ): void => {
    if (!refs) return;
    for (const ref of refs) {
      if (!noteIdSet.has(String(ref))) {
        pushDiag(
          diagnostics,
          missingCode,
          "error",
          `${context} references missing source note ${ref}`,
          [String(ref)]
        );
      }
    }
  };

  for (const routing of fragment.metadata.noteRouting) {
    checkNoteRefs(
      [routing.sourceNoteId],
      "noteRouting",
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_SOURCE_MISSING
    );
  }
  for (const routing of fragment.metadata.voiceRouting) {
    checkNoteRefs(
      [routing.sourceNoteId],
      "voiceRouting",
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_SOURCE_MISSING
    );
  }
  for (const relation of fragment.metadata.relations) {
    if (relation.sourceNoteIds.length === 0) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_RELATION_DEPENDENCY_MISSING,
        "error",
        `Relation ${relation.sourceRelationId} has no endpoints`,
        [relation.sourceRelationId]
      );
      continue;
    }
    checkNoteRefs(
      relation.sourceNoteIds,
      `relation ${relation.sourceRelationId}`,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_RELATION_DEPENDENCY_MISSING
    );
  }
  for (const mark of fragment.metadata.expressiveMarks) {
    checkNoteRefs(
      mark.sourceNoteIds,
      `expressiveMark ${mark.sourceMarkId}`,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_SOURCE_MISSING
    );
  }
  for (const mark of fragment.metadata.performanceMarks) {
    checkNoteRefs(
      mark.sourceNoteIds,
      `performanceMark ${mark.sourceMarkId}`,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_SOURCE_MISSING
    );
  }

  const ok = diagnostics.every((d) => d.severity !== "error");
  return { ok, diagnostics };
}
