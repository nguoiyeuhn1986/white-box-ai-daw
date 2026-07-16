/**
 * Phase 3E.2 — Build a ClipboardFragment from a normalized selection scope.
 * Pure: no React, Zustand, DOM, VexFlow, history, or cache mutation.
 */

import {
  beatUnitsToWholeOffset,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { fullScorePositionToBeatInMeasure } from "@/lib/fullScoreInput/durationPitch";
import type { Note } from "@/types/music";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import {
  computeClipboardFragmentDuration,
  normalizeClipboardFragment,
  validateClipboardFragment,
} from "./fragment";
import { collectFragmentMetadata } from "./collectFragmentMetadata";
import type { ClipboardMetadataPolicy } from "./metadataPolicy";
import type { ClipboardSelectionScope } from "./selectionScope";
import { normalizeClipboardSelectionScope } from "./selectionScope";
import type {
  ClipboardFragment,
  ClipboardNoteEntry,
  ClipboardStaffLane,
} from "./types";

export type BuildClipboardFragmentInput = {
  state: Readonly<CommandBusHistoryState>;
  scope: Readonly<ClipboardSelectionScope>;
  includeSupportedMetadata: boolean;
  metadataPolicy?: ClipboardMetadataPolicy;
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  sourceDocumentId?: string;
};

export type BuildClipboardFragmentResult = {
  ok: boolean;
  fragment: ClipboardFragment | null;
  diagnostics: ClipboardDiagnostic[];
};

function allNotes(state: Readonly<CommandBusHistoryState>): Note[] {
  const tracks = state.tracks;
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function findNote(
  state: Readonly<CommandBusHistoryState>,
  noteId: string
): Note | undefined {
  return allNotes(state).find((n) => n.id === noteId);
}

function measureOrderOf(
  measureId: MeasureId,
  measures: readonly { id: MeasureId; order: number }[] | undefined
): number {
  if (!measures) return 0;
  const match = measures.find((m) => String(m.id) === String(measureId));
  return match?.order ?? 0;
}

function beatInMeasure(time: number, measureBeats: number): number {
  const beats = measureBeats > 0 ? measureBeats : 4;
  const mod = ((time % beats) + beats) % beats;
  return mod;
}

/**
 * Build a deterministic ClipboardFragment from normalized scope + score state.
 */
export function buildClipboardFragmentFromScope(
  input: BuildClipboardFragmentInput
): BuildClipboardFragmentResult {
  const diagnostics: ClipboardDiagnostic[] = [];
  const { scope: normalized, diagnostics: scopeDiags } =
    normalizeClipboardSelectionScope(input.scope);
  diagnostics.push(...scopeDiags);

  if (scopeDiags.some((d) => d.severity === "error")) {
    return { ok: false, fragment: null, diagnostics };
  }

  const measureBeats = input.measureBeats ?? 4;
  const measures = input.measures;

  const entries: ClipboardNoteEntry[] = [];
  for (const entity of normalized.entities) {
    const note = findNote(input.state, String(entity.noteId));
    if (!note) {
      diagnostics.push({
        code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_STALE,
        severity: "error",
        message: `Selected note ${entity.noteId} is missing from score state`,
        entityIds: [String(entity.noteId)],
      });
      continue;
    }
    if (String(note.instrument) !== String(entity.instrumentId)) {
      // Legacy instrument key may differ from orchestral instrument id — soft check
      // via noteRouting ownership is preferred; reject only when both present and
      // routing instrument mismatches when we can detect it.
    }
    const routing = input.state.noteRouting?.assignments?.[note.id];
    if (
      routing &&
      String(routing.staffId) !== String(entity.staffId)
    ) {
      diagnostics.push({
        code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_INSTRUMENT_MISMATCH,
        severity: "error",
        message: `Staff mismatch for note ${note.id}`,
        entityIds: [note.id, String(entity.staffId)],
      });
      continue;
    }

    entries.push({
      sourceNoteId: entity.noteId,
      sourceInstrumentId: entity.instrumentId,
      sourceStaffId: entity.staffId,
      sourceVoiceId: entity.voiceId,
      relativeMeasureOffset: 0, // filled after origin resolved
      relativePosition: beatUnitsToWholeOffset(
        beatInMeasure(note.time, measureBeats)
      ),
      note: {
        pitch: note.pitch,
        duration: note.duration,
        velocity: note.velocity,
        instrument: note.instrument,
        track: note.track,
        staffClef: note.staffClef,
        writtenDuration: note.writtenDuration,
        dotted: note.dotted,
        dynamic: note.dynamic,
        accent: note.accent,
      },
    });
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, fragment: null, diagnostics };
  }

  if (entries.length === 0) {
    diagnostics.push({
      code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_EMPTY,
      severity: "error",
      message: "No notes available to copy",
    });
    return { ok: false, fragment: null, diagnostics };
  }

  // Resolve origin = earliest measure + earliest position among selected notes.
  let originMeasureId = normalized.entities[0]!.measureId;
  let originMeasureOrder = measureOrderOf(originMeasureId, measures);
  let originPosition: Rational = entries[0]!.relativePosition;

  for (let i = 0; i < normalized.entities.length; i++) {
    const entity = normalized.entities[i]!;
    const entry = entries[i]!;
    const order = measureOrderOf(entity.measureId, measures);
    if (
      order < originMeasureOrder ||
      (order === originMeasureOrder &&
        compareRational(entry.relativePosition, originPosition) < 0)
    ) {
      originMeasureOrder = order;
      originMeasureId = entity.measureId;
      originPosition = entry.relativePosition;
    }
  }

  for (let i = 0; i < entries.length; i++) {
    const entity = normalized.entities[i]!;
    const order = measureOrderOf(entity.measureId, measures);
    entries[i] = {
      ...entries[i]!,
      relativeMeasureOffset: Math.max(0, order - originMeasureOrder),
      relativePosition: normalizeRational(entries[i]!.relativePosition),
    };
  }

  const laneKeys = new Map<string, ClipboardStaffLane>();
  for (const entity of normalized.entities) {
    const key = `${entity.instrumentId}::${entity.staffId}`;
    if (laneKeys.has(key)) continue;
    laneKeys.set(key, {
      sourceInstrumentId: entity.instrumentId,
      sourceStaffId: entity.staffId,
      sourceStaffIndex: laneKeys.size,
    });
  }

  const noteIdSet = new Set(normalized.noteIds.map(String));
  const lanes = [...laneKeys.values()];
  const duration = computeClipboardFragmentDuration(entries);
  const originBeat =
    originMeasureOrder * measureBeats +
    (fullScorePositionToBeatInMeasure(originPosition) ?? 0);
  const durationBeats = entries.reduce((max, e) => {
    const start =
      e.relativeMeasureOffset * measureBeats +
      (fullScorePositionToBeatInMeasure(e.relativePosition) ?? 0);
    return Math.max(max, start + e.note.duration);
  }, 0);

  const collected = collectFragmentMetadata({
    state: input.state,
    noteIdSet,
    lanes,
    originMeasureId,
    originMeasureOrder,
    originPosition: normalizeRational(originPosition),
    fragmentEndAbsoluteBeat: originBeat + durationBeats,
    measures,
    measureBeats,
    includeSupportedMetadata: input.includeSupportedMetadata,
    metadataPolicy: input.metadataPolicy,
  });
  diagnostics.push(...collected.diagnostics);
  if (!collected.ok) {
    return { ok: false, fragment: null, diagnostics };
  }

  const raw: ClipboardFragment = {
    version: 1,
    origin: {
      startMeasureId: originMeasureId,
      startPosition: normalizeRational(originPosition),
    },
    sourceDocumentId: input.sourceDocumentId,
    duration,
    lanes,
    notes: entries,
    metadata: collected.metadata,
  };

  const fragment = normalizeClipboardFragment(raw);
  const validation = validateClipboardFragment(fragment);
  diagnostics.push(...validation.diagnostics);

  if (!validation.ok) {
    return { ok: false, fragment: null, diagnostics };
  }

  return { ok: true, fragment, diagnostics };
}
