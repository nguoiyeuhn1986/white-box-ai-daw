/**
 * Phase 3E.2 — Normalized clipboard selection scope.
 *
 * Selection is normalized before fragment construction.
 * Source references only — no destination IDs, geometry, or store handles.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { FullScoreMutationTarget } from "@/lib/fullScoreEditing/types";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";

export type ClipboardSelectionEntity = {
  noteId: NoteId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  voiceId: VoiceId;
  measureId: MeasureId;
};

/**
 * Normalized selection scope for COPY_SELECTION_V1 / CUT_SELECTION_V1.
 * Built from Full Score mutation targets or Current Part note IDs + routing.
 */
export type ClipboardSelectionScope = {
  entities: ClipboardSelectionEntity[];
  noteIds: NoteId[];
  instrumentIds: InstrumentId[];
  staffIds: StaffId[];
  measureIds: MeasureId[];
  sourceSelectionRevision?: number;
};

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function sortedUniqueIds<T extends string>(ids: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of ids) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function entityKey(e: ClipboardSelectionEntity): string {
  return `${e.measureId}|${e.instrumentId}|${e.staffId}|${e.noteId}`;
}

/**
 * Normalize a raw scope: dedupe entities, sort deterministically, rebuild aggregates.
 */
export function normalizeClipboardSelectionScope(
  scope: Readonly<ClipboardSelectionScope>
): { scope: ClipboardSelectionScope; diagnostics: ClipboardDiagnostic[] } {
  const diagnostics: ClipboardDiagnostic[] = [];
  const seenNotes = new Set<string>();
  const entities: ClipboardSelectionEntity[] = [];

  for (const entity of scope.entities) {
    if (
      !isValidId(entity.noteId) ||
      !isValidId(entity.instrumentId) ||
      !isValidId(entity.staffId) ||
      !isValidId(entity.voiceId) ||
      !isValidId(entity.measureId)
    ) {
      diagnostics.push({
        code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_INVALID,
        severity: "error",
        message: "Clipboard selection entity has invalid identity fields",
        entityIds: [
          String(entity.noteId ?? ""),
          String(entity.instrumentId ?? ""),
        ],
      });
      continue;
    }
    const noteKey = String(entity.noteId);
    if (seenNotes.has(noteKey)) continue;
    seenNotes.add(noteKey);
    entities.push({
      noteId: entity.noteId,
      instrumentId: entity.instrumentId,
      staffId: entity.staffId,
      voiceId: entity.voiceId,
      measureId: entity.measureId,
    });
  }

  entities.sort((a, b) => {
    const ka = entityKey(a);
    const kb = entityKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const noteIds = sortedUniqueIds(entities.map((e) => e.noteId));
  const instrumentIds = sortedUniqueIds(entities.map((e) => e.instrumentId));
  const staffIds = sortedUniqueIds(entities.map((e) => e.staffId));
  const measureIds = sortedUniqueIds(entities.map((e) => e.measureId));

  if (entities.length === 0) {
    diagnostics.push({
      code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_EMPTY,
      severity: "error",
      message: "Clipboard selection scope is empty",
    });
  }

  return {
    scope: {
      entities,
      noteIds,
      instrumentIds,
      staffIds,
      measureIds,
      sourceSelectionRevision: scope.sourceSelectionRevision,
    },
    diagnostics,
  };
}

/**
 * Derive a clipboard scope from a normalized Full Score mutation target.
 * Chord entities are flattened to per-note rows (staff/voice from target noteIds
 * must already be reconciled — prefer expanding before calling when possible).
 */
export function clipboardSelectionScopeFromMutationTarget(
  target: Readonly<FullScoreMutationTarget>,
  voiceByNoteId?: ReadonlyMap<string, VoiceId> | Readonly<Record<string, VoiceId>>,
  staffByNoteId?: ReadonlyMap<string, StaffId> | Readonly<Record<string, StaffId>>
): { scope: ClipboardSelectionScope; diagnostics: ClipboardDiagnostic[] } {
  const entities: ClipboardSelectionEntity[] = [];
  const diagnostics: ClipboardDiagnostic[] = [];

  const lookup = <T extends string>(
    table:
      | ReadonlyMap<string, T>
      | Readonly<Record<string, T>>
      | undefined,
    id: string
  ): T | undefined => {
    if (!table) return undefined;
    if (table instanceof Map) return table.get(id);
    return (table as Readonly<Record<string, T>>)[id];
  };

  for (const entity of target.entities) {
    if (entity.type === "note") {
      entities.push({
        noteId: entity.noteId,
        instrumentId: entity.instrumentId,
        staffId: entity.staffId,
        voiceId: entity.voiceId,
        measureId: entity.measureId,
      });
      continue;
    }
    for (const noteId of entity.noteIds) {
      const staffId =
        lookup(staffByNoteId, String(noteId)) ??
        (entity as { staffId?: StaffId }).staffId;
      const voiceId = lookup(voiceByNoteId, String(noteId));
      if (!staffId || !voiceId) {
        diagnostics.push({
          code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_INVALID,
          severity: "error",
          message: `Chord member ${noteId} lacks staff/voice for clipboard scope`,
          entityIds: [String(noteId)],
        });
        continue;
      }
      entities.push({
        noteId,
        instrumentId: entity.instrumentId,
        staffId,
        voiceId,
        measureId: entity.measureId,
      });
    }
  }

  return normalizeClipboardSelectionScope({
    entities,
    noteIds: [],
    instrumentIds: [],
    staffIds: [],
    measureIds: [],
    sourceSelectionRevision: target.sourceSelectionRevision,
  });
}

export function mutationTargetFromClipboardSelectionScope(
  scope: Readonly<ClipboardSelectionScope>
): FullScoreMutationTarget {
  const normalized = normalizeClipboardSelectionScope(scope).scope;
  return {
    entities: normalized.entities.map((e) => ({
      type: "note" as const,
      noteId: e.noteId,
      instrumentId: e.instrumentId,
      staffId: e.staffId,
      voiceId: e.voiceId,
      measureId: e.measureId,
    })),
    noteIds: [...normalized.noteIds],
    instrumentIds: [...normalized.instrumentIds],
    staffIds: [...normalized.staffIds],
    measureIds: [...normalized.measureIds],
    sourceSelectionRevision: normalized.sourceSelectionRevision ?? 0,
  };
}
