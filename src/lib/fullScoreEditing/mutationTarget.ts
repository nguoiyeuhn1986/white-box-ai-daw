/**
 * Phase 3D.1 — Pure Full Score mutation-target helpers.
 *
 * Converts selection into semantic editing targets. Never mutates score,
 * selection store, history, EditRevision, or engraving cache.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";
import {
  FULL_SCORE_MUTATION_DIAGNOSTIC_CODES,
  fullScoreMutationDiagnostic,
} from "./diagnostics";
import type {
  DeriveFullScoreMutationTargetOptions,
  FullScoreMutationDocumentView,
  FullScoreMutationEntity,
  FullScoreMutationPlan,
  FullScoreMutationScope,
  FullScoreMutationScopePolicy,
  FullScoreMutationTarget,
} from "./types";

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

function toIdSet(
  value: ReadonlySet<string> | readonly string[] | undefined
): Set<string> | null {
  if (value === undefined) return null;
  if (value instanceof Set) return value as Set<string>;
  return new Set(Array.from(value, String));
}

function lookupId<T extends string>(
  table:
    | ReadonlyMap<string, T>
    | Readonly<Record<string, T>>
    | undefined,
  noteId: string
): T | undefined {
  if (!table) return undefined;
  if (table instanceof Map) return table.get(noteId);
  return (table as Readonly<Record<string, T>>)[noteId];
}

function entitySortKey(entity: FullScoreMutationEntity): string {
  if (entity.type === "note") {
    return `note|${entity.measureId}|${entity.instrumentId}|${entity.noteId}`;
  }
  const first = entity.noteIds[0] ?? "";
  return `chord|${entity.measureId}|${entity.instrumentId}|${first}`;
}

function sortEntities(
  entities: readonly FullScoreMutationEntity[]
): FullScoreMutationEntity[] {
  return [...entities].sort((a, b) => {
    const ka = entitySortKey(a);
    const kb = entitySortKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

function freezeEntity(entity: FullScoreMutationEntity): FullScoreMutationEntity {
  if (entity.type === "note") {
    return Object.freeze({
      type: "note" as const,
      noteId: entity.noteId,
      instrumentId: entity.instrumentId,
      staffId: entity.staffId,
      voiceId: entity.voiceId,
      measureId: entity.measureId,
    });
  }
  return Object.freeze({
    type: "chord" as const,
    noteIds: Object.freeze([...entity.noteIds]) as NoteId[],
    instrumentId: entity.instrumentId,
    measureId: entity.measureId,
  });
}

function rebuildAggregates(
  entities: readonly FullScoreMutationEntity[],
  staffIdsExtra: readonly StaffId[],
  sourceSelectionRevision: number
): FullScoreMutationTarget {
  const noteIds: NoteId[] = [];
  const instrumentIds: InstrumentId[] = [];
  const staffIds: StaffId[] = [...staffIdsExtra];
  const measureIds: MeasureId[] = [];

  for (const entity of entities) {
    instrumentIds.push(entity.instrumentId);
    measureIds.push(entity.measureId);
    if (entity.type === "note") {
      noteIds.push(entity.noteId);
      staffIds.push(entity.staffId);
    } else {
      for (const id of entity.noteIds) noteIds.push(id);
    }
  }

  return Object.freeze({
    entities: Object.freeze(entities.map(freezeEntity)) as FullScoreMutationEntity[],
    noteIds: Object.freeze(sortedUniqueIds(noteIds)) as NoteId[],
    instrumentIds: Object.freeze(
      sortedUniqueIds(instrumentIds)
    ) as InstrumentId[],
    staffIds: Object.freeze(sortedUniqueIds(staffIds)) as StaffId[],
    measureIds: Object.freeze(sortedUniqueIds(measureIds)) as MeasureId[],
    sourceSelectionRevision,
  });
}

function collectVoiceIds(
  entities: readonly FullScoreMutationEntity[]
): VoiceId[] {
  const voices: VoiceId[] = [];
  for (const entity of entities) {
    if (entity.type === "note") voices.push(entity.voiceId);
  }
  return sortedUniqueIds(voices);
}

function scopeDiagnostics(
  scope: FullScoreMutationScope,
  policy: FullScoreMutationScopePolicy | undefined
): EditCommandDiagnostic[] {
  if (!policy) return [];
  const out: EditCommandDiagnostic[] = [];
  if (policy.allowMultiInstrument === false && !scope.singleInstrument) {
    out.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED,
        "error",
        "Mutation scope spans multiple instruments"
      )
    );
  }
  if (policy.allowMultiStaff === false && !scope.singleStaff) {
    out.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED,
        "error",
        "Mutation scope spans multiple staves"
      )
    );
  }
  if (policy.allowMultiVoice === false && !scope.singleVoice) {
    out.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED,
        "error",
        "Mutation scope spans multiple voices"
      )
    );
  }
  if (policy.allowMultiMeasure === false && !scope.singleMeasure) {
    out.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED,
        "error",
        "Mutation scope spans multiple measures"
      )
    );
  }
  if (policy.allowCrossSystem === false && scope.crossesSystems) {
    out.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED,
        "error",
        "Mutation scope crosses systems"
      )
    );
  }
  return out;
}

/**
 * Analyze geometric/scope flags for a normalized mutation target.
 * `systemIds` / explicit `voiceIds` refine cross-system and voice checks
 * when chord entities omit voice metadata.
 */
export function analyzeFullScoreMutationScope(
  target: Readonly<FullScoreMutationTarget>,
  extras?: {
    systemIds?: readonly SystemId[];
    voiceIds?: readonly VoiceId[];
  }
): FullScoreMutationScope {
  const voiceIds =
    extras?.voiceIds && extras.voiceIds.length > 0
      ? sortedUniqueIds(extras.voiceIds)
      : collectVoiceIds(target.entities);
  const systemIds = extras?.systemIds
    ? sortedUniqueIds(extras.systemIds)
    : [];

  return Object.freeze({
    singleInstrument: target.instrumentIds.length <= 1,
    singleStaff: target.staffIds.length <= 1,
    singleVoice: voiceIds.length <= 1,
    singleMeasure: target.measureIds.length <= 1,
    crossesSystems: systemIds.length > 1,
  });
}

/**
 * Deduplicate note+chord overlaps, sort IDs deterministically, freeze target.
 * Does not mutate the input arrays/objects.
 */
export function normalizeFullScoreMutationTarget(
  target: Readonly<FullScoreMutationTarget>
): { target: FullScoreMutationTarget; diagnostics: EditCommandDiagnostic[] } {
  const diagnostics: EditCommandDiagnostic[] = [];
  const chordMembers = new Set<string>();
  for (const entity of target.entities) {
    if (entity.type === "chord") {
      for (const id of entity.noteIds) chordMembers.add(String(id));
    }
  }

  const seenNoteEntities = new Set<string>();
  const entities: FullScoreMutationEntity[] = [];
  const staffFromChords: StaffId[] = [...target.staffIds];

  for (const entity of target.entities) {
    if (entity.type === "chord") {
      const noteIds = sortedUniqueIds(entity.noteIds);
      if (noteIds.length !== entity.noteIds.length) {
        diagnostics.push(
          fullScoreMutationDiagnostic(
            FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_DUPLICATE_NOTE,
            "warning",
            "Duplicate note IDs removed from chord target",
            entity.noteIds.map(String)
          )
        );
      }
      if (noteIds.length === 0) continue;
      if (noteIds.length === 1) {
        // Collapse singleton chord later only if we have note metadata;
        // keep as chord of 1 is invalid — drop from entities (IDs still recoverable via rebuild if note form added).
        continue;
      }
      entities.push({
        type: "chord",
        noteIds: noteIds as NoteId[],
        instrumentId: entity.instrumentId,
        measureId: entity.measureId,
      });
      continue;
    }

    const noteKey = String(entity.noteId);
    if (chordMembers.has(noteKey)) {
      diagnostics.push(
        fullScoreMutationDiagnostic(
          FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_DUPLICATE_NOTE,
          "info",
          "Note covered by chord selection; standalone note entity removed",
          [noteKey]
        )
      );
      continue;
    }
    if (seenNoteEntities.has(noteKey)) {
      diagnostics.push(
        fullScoreMutationDiagnostic(
          FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_DUPLICATE_NOTE,
          "warning",
          "Duplicate note entity removed",
          [noteKey]
        )
      );
      continue;
    }
    seenNoteEntities.add(noteKey);
    entities.push(entity);
  }

  const normalized = rebuildAggregates(
    sortEntities(entities),
    staffFromChords,
    target.sourceSelectionRevision
  );
  return { target: normalized, diagnostics };
}

/**
 * Project Full Score selection into a mutation plan.
 * Never mutates `selection`. Ephemeral; not score document state.
 */
export function deriveFullScoreMutationTarget(
  selection: Readonly<FullScoreSelectionState>,
  options: DeriveFullScoreMutationTargetOptions = {}
): FullScoreMutationPlan {
  const diagnostics: EditCommandDiagnostic[] = [];
  const entities: FullScoreMutationEntity[] = [];
  const staffIdsExtra: StaffId[] = [];
  const systemIds: SystemId[] = [];
  const voiceIds: VoiceId[] = [];

  for (const ref of selection.selectedEntities) {
    systemIds.push(ref.systemId);
    staffIdsExtra.push(ref.staffId);

    if (ref.type === "chord") {
      const noteIds = sortedUniqueIds(ref.noteIds as readonly NoteId[]);
      if (noteIds.length < 2) continue;
      entities.push({
        type: "chord",
        noteIds: noteIds as NoteId[],
        instrumentId: ref.instrumentId,
        measureId: ref.measureId,
      });
      continue;
    }

    if (ref.noteId === undefined) continue;

    const voiceId =
      ref.voiceId ??
      lookupId(options.voiceByNoteId, String(ref.noteId));
    if (!voiceId || !isValidId(voiceId)) {
      continue;
    }
    voiceIds.push(voiceId);
    entities.push({
      type: "note",
      noteId: ref.noteId,
      instrumentId: ref.instrumentId,
      staffId: ref.staffId,
      voiceId,
      measureId: ref.measureId,
    });
  }

  const draft = rebuildAggregates(
    entities,
    staffIdsExtra,
    selection.revision
  );
  const normalized = normalizeFullScoreMutationTarget(draft);
  diagnostics.push(...normalized.diagnostics);

  if (normalized.target.noteIds.length === 0) {
    diagnostics.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_TARGET_EMPTY,
        "error",
        "Mutation target has no note IDs"
      )
    );
  }

  const scope = analyzeFullScoreMutationScope(normalized.target, {
    systemIds,
    voiceIds: [
      ...voiceIds,
      ...collectVoiceIds(normalized.target.entities),
    ],
  });
  diagnostics.push(...scopeDiagnostics(scope, options.scopePolicy));

  return Object.freeze({
    target: normalized.target,
    scope,
    diagnostics: Object.freeze([...diagnostics]) as EditCommandDiagnostic[],
  });
}

/**
 * Reconcile a previously derived target against live document identity.
 * Prunes missing notes; never silently remaps to different notes.
 */
export function reconcileMutationTargetWithDocument(
  target: Readonly<FullScoreMutationTarget>,
  documentView: FullScoreMutationDocumentView
): FullScoreMutationPlan {
  const diagnostics: EditCommandDiagnostic[] = [];
  const liveNotes = toIdSet(documentView.noteIds) ?? new Set<string>();
  const entities: FullScoreMutationEntity[] = [];
  const systemIds: SystemId[] = [];
  const voiceIds: VoiceId[] = [];
  const staffExtras: StaffId[] = [];

  for (const entity of target.entities) {
    if (entity.type === "note") {
      const key = String(entity.noteId);
      if (!liveNotes.has(key)) {
        diagnostics.push(
          fullScoreMutationDiagnostic(
            FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_NOTE_MISSING,
            "error",
            `Note "${key}" is missing from the score`,
            [key]
          )
        );
        continue;
      }

      const docInstrument = lookupId(documentView.instrumentByNoteId, key);
      if (
        docInstrument !== undefined &&
        String(docInstrument) !== String(entity.instrumentId)
      ) {
        diagnostics.push(
          fullScoreMutationDiagnostic(
            FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_INSTRUMENT_MISMATCH,
            "error",
            `Note "${key}" instrument no longer matches selection target`,
            [key]
          )
        );
        continue;
      }

      const staffId =
        lookupId(documentView.staffByNoteId, key) ?? entity.staffId;
      const voiceId =
        lookupId(documentView.voiceByNoteId, key) ?? entity.voiceId;
      const measureId =
        lookupId(documentView.measureByNoteId, key) ?? entity.measureId;
      const systemId = lookupId(documentView.systemByNoteId, key);
      if (systemId) systemIds.push(systemId);
      voiceIds.push(voiceId);
      staffExtras.push(staffId);
      entities.push({
        type: "note",
        noteId: entity.noteId,
        instrumentId: entity.instrumentId,
        staffId,
        voiceId,
        measureId,
      });
      continue;
    }

    const kept: NoteId[] = [];
    for (const noteId of entity.noteIds) {
      const key = String(noteId);
      if (!liveNotes.has(key)) {
        diagnostics.push(
          fullScoreMutationDiagnostic(
            FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_NOTE_MISSING,
            "error",
            `Chord member "${key}" is missing from the score`,
            [key]
          )
        );
        continue;
      }
      const docInstrument = lookupId(documentView.instrumentByNoteId, key);
      if (
        docInstrument !== undefined &&
        String(docInstrument) !== String(entity.instrumentId)
      ) {
        diagnostics.push(
          fullScoreMutationDiagnostic(
            FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_INSTRUMENT_MISMATCH,
            "error",
            `Chord member "${key}" instrument mismatch`,
            [key]
          )
        );
        continue;
      }
      kept.push(noteId);
      const systemId = lookupId(documentView.systemByNoteId, key);
      if (systemId) systemIds.push(systemId);
      const voiceId = lookupId(documentView.voiceByNoteId, key);
      if (voiceId) voiceIds.push(voiceId);
      const staffId = lookupId(documentView.staffByNoteId, key);
      if (staffId) staffExtras.push(staffId);
    }

    if (kept.length >= 2) {
      entities.push({
        type: "chord",
        noteIds: sortedUniqueIds(kept) as NoteId[],
        instrumentId: entity.instrumentId,
        measureId: entity.measureId,
      });
    } else if (kept.length === 1) {
      const noteId = kept[0]!;
      const key = String(noteId);
      const staffId = lookupId(documentView.staffByNoteId, key);
      const voiceId = lookupId(documentView.voiceByNoteId, key);
      if (staffId && voiceId) {
        entities.push({
          type: "note",
          noteId,
          instrumentId: entity.instrumentId,
          staffId,
          voiceId,
          measureId:
            lookupId(documentView.measureByNoteId, key) ?? entity.measureId,
        });
        staffExtras.push(staffId);
        voiceIds.push(voiceId);
      }
    }
  }

  const rebuilt = rebuildAggregates(
    sortEntities(entities),
    staffExtras,
    target.sourceSelectionRevision
  );
  const normalized = normalizeFullScoreMutationTarget(rebuilt);
  diagnostics.push(...normalized.diagnostics);

  if (normalized.target.noteIds.length === 0) {
    diagnostics.push(
      fullScoreMutationDiagnostic(
        FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_TARGET_EMPTY,
        "error",
        "Mutation target empty after document reconcile"
      )
    );
  }

  const scope = analyzeFullScoreMutationScope(normalized.target, {
    systemIds,
    voiceIds,
  });

  return Object.freeze({
    target: normalized.target,
    scope,
    diagnostics: Object.freeze([...diagnostics]) as EditCommandDiagnostic[],
  });
}

/**
 * Detect stale UI selection revision before command construction.
 * Does not redirect targets.
 */
export function validateMutationSelectionRevision(
  sourceSelectionRevision: number,
  currentSelectionRevision: number
): EditCommandDiagnostic[] {
  if (sourceSelectionRevision === currentSelectionRevision) {
    return [];
  }
  return [
    fullScoreMutationDiagnostic(
      FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SELECTION_STALE,
      "error",
      `Selection revision ${sourceSelectionRevision} is stale; current is ${currentSelectionRevision}`
    ),
  ];
}

/**
 * Optional policy check for commands that do not support multi-scope targets.
 */
export function validateFullScoreMutationScopePolicy(
  scope: Readonly<FullScoreMutationScope>,
  policy: FullScoreMutationScopePolicy
): EditCommandDiagnostic[] {
  return scopeDiagnostics(scope, policy);
}
