/**
 * Phase 17.4A — DUPLICATE_MEASURE_V1.
 *
 * One command atomically inserts a measure and projects the source measure's
 * canonical musical content into it with fresh identities. The clipboard
 * fragment is an internal value only; the session clipboard is untouched.
 */

import {
  appliedEditResult,
  INSERT_FULL_SCORE_CHORD_V1,
  INSERT_FULL_SCORE_NOTE_V1,
  insertFullScoreChordV1Handler,
  insertFullScoreNoteV1Handler,
  mergeEditChangeSets,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandDiagnostic,
  type EditCommandEnvelope,
  type EditCommandContext,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type EditCommandRegistry,
  type EditChangeSet,
} from "@/lib/editing/commandBus";
import {
  applyClipboardPasteMetadataRemaps,
  buildClipboardFragmentFromScope,
  buildPasteInsertEnvelopes,
  planClipboardPaste,
  type ClipboardSelectionEntity,
} from "@/lib/clipboard";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import {
  asNoteId,
  asVoiceId,
  type MeasureId,
} from "@/types/orchestralScore";
import type { Note } from "@/types/music";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { applyInsertMeasurePlan } from "./applyInsertMeasure";
import { planInsertMeasure } from "./planInsertMeasure";
import { toEditChangeSet } from "./structuralChangeSet";

export const DUPLICATE_MEASURE_V1 = "DUPLICATE_MEASURE_V1" as const;
export const DUPLICATE_MEASURE_COMMAND_VERSION = 1 as const;

export type DuplicateMeasureCommandPayloadV1 = {
  measureId: MeasureId;
};

export type DuplicateMeasureCommandV1 = EditCommandEnvelope<
  typeof DUPLICATE_MEASURE_V1,
  DuplicateMeasureCommandPayloadV1
>;

export const DUPLICATE_MEASURE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["currentPart", "fullScore", "headless"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

function diagnostic(
  commandId: DuplicateMeasureCommandV1["id"],
  code: string,
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return { code, severity: "error", commandId, message, entityIds };
}

function allNotes(state: Readonly<CommandBusHistoryState>): Note[] {
  return [
    ...state.tracks.strings,
    ...state.tracks.woodwinds,
    ...state.tracks.brass,
    ...state.tracks.percussion,
  ];
}

function voiceDefinitions(context: Readonly<EditCommandContext>): NotationVoiceDefinition[] {
  const document = context.scoreDocument;
  if (!document) return [];
  const seen = new Set<string>();
  const voices: NotationVoiceDefinition[] = [];
  for (const instrument of document.instruments) {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: String(instrument.id),
      orchestralDocument: document as never,
    });
    for (const voice of catalog?.voices ?? []) {
      if (seen.has(String(voice.id))) continue;
      seen.add(String(voice.id));
      voices.push(voice);
    }
  }
  return voices;
}

function resolveEntity(input: {
  state: Readonly<CommandBusHistoryState>;
  note: Note;
  measureId: MeasureId;
  context: Readonly<EditCommandContext>;
  voices: readonly NotationVoiceDefinition[];
}): ClipboardSelectionEntity | null {
  const document = input.context.scoreDocument;
  if (!document) return null;
  const explicitStaff = input.state.noteRouting.assignments[input.note.id]?.staffId;
  const explicitVoice = input.state.voiceRouting?.assignments[input.note.id]?.voiceId;
  const voice = explicitVoice
    ? input.voices.find((candidate) => String(candidate.id) === String(explicitVoice))
    : undefined;
  const staffId = explicitStaff ?? voice?.homeStaffId;
  const staff = staffId
    ? document.staves.find((candidate) => String(candidate.id) === String(staffId))
    : undefined;
  const instrument = staff
    ? document.instruments.find((candidate) => candidate.id === staff.instrumentId)
    : document.instruments.find(
        (candidate) =>
          String(candidate.id) === input.note.instrument ||
          candidate.templateKey === input.note.instrument ||
          candidate.legacyTrackId === input.note.instrument
      );
  const fallbackStaff = instrument
    ? document.staves
        .filter((candidate) => candidate.instrumentId === instrument.id)
        .sort((a, b) => a.staffIndex - b.staffIndex)[0]
    : undefined;
  const resolvedStaff = staff ?? fallbackStaff;
  const resolvedVoice = explicitVoice ?? input.voices.find(
    (candidate) =>
      candidate.instrumentId === instrument?.id &&
      candidate.homeStaffId === resolvedStaff?.id &&
      candidate.ordinal === 1
  )?.id;
  if (!instrument || !resolvedStaff || !resolvedVoice) return null;
  return {
    noteId: asNoteId(input.note.id),
    instrumentId: instrument.id,
    staffId: resolvedStaff.id,
    voiceId: asVoiceId(String(resolvedVoice)),
    measureId: input.measureId,
  };
}

function validatePayload(
  state: Readonly<CommandBusHistoryState>,
  command: DuplicateMeasureCommandV1
): EditCommandDiagnostic[] {
  const exists = state.timeline?.measures.some(
    (measure) => String(measure.id) === String(command.payload.measureId)
  );
  return exists
    ? []
    : [
        diagnostic(
          command.id,
          "DUPLICATE_MEASURE_NOT_FOUND",
          `Measure "${String(command.payload.measureId)}" was not found`,
          [String(command.payload.measureId)]
        ),
      ];
}

export const duplicateMeasureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  DuplicateMeasureCommandV1
> = {
  type: DUPLICATE_MEASURE_V1,
  version: DUPLICATE_MEASURE_COMMAND_VERSION,
  capabilities: DUPLICATE_MEASURE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const diagnostics = validatePayload(state, command);
    if (!context.scoreDocument) {
      diagnostics.push(
        diagnostic(command.id, "DUPLICATE_MEASURE_TOPOLOGY_MISSING", "Score topology is required")
      );
    }
    return diagnostics;
  },

  execute(state, command, context) {
    const validation = this.validate(state, command, context);
    if (validation.length > 0 || !context.scoreDocument || !state.timeline) {
      return rejectedEditResult(state, validation);
    }
    const source = state.timeline.measures.find(
      (measure) => String(measure.id) === String(command.payload.measureId)
    )!;
    const measureBeats = context.measureBeats ?? 4;
    const voices = voiceDefinitions(context);
    const sourceNotes = allNotes(state).filter(
      (note) => Math.floor(note.time / measureBeats + 1e-9) === source.order
    );
    const entities = sourceNotes.map((note) =>
      resolveEntity({
        state,
        note,
        measureId: source.id,
        context,
        voices,
      })
    );
    if (entities.some((entity) => entity === null)) {
      return rejectedEditResult(state, [
        diagnostic(
          command.id,
          "DUPLICATE_MEASURE_IDENTITY_INCOMPLETE",
          "Every duplicated event requires canonical instrument, staff and voice identity",
          sourceNotes.map((note) => note.id)
        ),
      ]);
    }

    const meterMap = buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4");
    const insertion = planInsertMeasure({
      state: { timeline: state.timeline },
      command: {
        payload: {
          insertionPoint: { position: "after", measureId: source.id },
          durationSpec: { type: "inherit" },
          meterPolicy: "inheritPrevious",
        },
        expectedRevision: command.expectedRevision,
      },
      context: {
        idFactory: context.idFactory,
        currentRevision: Number(context.currentRevision),
        instrumentIds: context.scoreDocument.instruments.map((instrument) => instrument.id),
        staffIds: context.scoreDocument.staves.map((staff) => staff.id),
        meterMap,
      },
    });
    if (!insertion.ok) {
      return rejectedEditResult(
        state,
        insertion.diagnostics.map((entry) =>
          diagnostic(
            command.id,
            String(entry.code),
            entry.message,
            entry.entityIds ? [...entry.entityIds] : undefined
          )
        )
      );
    }
    const insertedState = applyInsertMeasurePlan(state, insertion.details, {
      measureBeats,
    });
    const insertChangeSet = toEditChangeSet(insertion.changeSet);
    if (sourceNotes.length === 0) {
      return appliedEditResult(insertedState, insertChangeSet);
    }

    const typedEntities = entities as ClipboardSelectionEntity[];
    const fragment = buildClipboardFragmentFromScope({
      state,
      scope: {
        entities: typedEntities,
        noteIds: typedEntities.map((entity) => entity.noteId),
        instrumentIds: [...new Set(typedEntities.map((entity) => entity.instrumentId))],
        staffIds: [...new Set(typedEntities.map((entity) => entity.staffId))],
        measureIds: [source.id],
      },
      includeSupportedMetadata: true,
      measures: state.timeline.measures.map((measure) => ({ id: measure.id, order: measure.order })),
      measureBeats,
    });
    if (!fragment.ok || !fragment.fragment) {
      return rejectedEditResult(
        state,
        fragment.diagnostics.map((entry) =>
          diagnostic(command.id, String(entry.code), entry.message, entry.entityIds)
        )
      );
    }

    const first = typedEntities[0]!;
    const staffIdsByInstrument = Object.fromEntries(
      context.scoreDocument.instruments.map((instrument) => [
        String(instrument.id),
        context.scoreDocument!.staves
          .filter((staff) => staff.instrumentId === instrument.id)
          .sort((a, b) => a.staffIndex - b.staffIndex)
          .map((staff) => staff.id),
      ])
    );
    const instrumentMap = Object.fromEntries(
      typedEntities.map((entity) => [String(entity.instrumentId), entity.instrumentId])
    );
    const staffMap = Object.fromEntries(
      typedEntities.map((entity) => [String(entity.staffId), entity.staffId])
    );
    const nextMeasures = insertedState.timeline!.measures.map((measure) => ({
      id: measure.id,
      order: measure.order,
    }));
    const destination = {
      instrumentId: first.instrumentId,
      staffId: first.staffId,
      measureId: insertion.details.createdMeasureId,
      position: { numerator: 0, denominator: 1 },
      voiceId: first.voiceId,
    } as const;
    const options = {
      instrumentMapping: "explicit",
      staffMapping: "explicit",
      explicitInstrumentMap: instrumentMap,
      explicitStaffMap: staffMap,
      voiceMapping: "preserveOrdinal",
      overflowPolicy: "reject",
      metadataPolicy: "completeDependencies",
    } as const;
    const pasteContext = {
        measures: nextMeasures,
        measureBeats,
        editableInstrumentIds: context.scoreDocument.instruments.map((instrument) => String(instrument.id)),
        visibleInstrumentIds: context.scoreDocument.instruments
          .filter((instrument) => instrument.visible !== false)
          .map((instrument) => String(instrument.id)),
        staffIdsByInstrument,
        destinationStaffOrder: staffIdsByInstrument[String(first.instrumentId)] ?? [],
        destinationInstrumentOrder: context.scoreDocument.instruments
          .slice()
          .sort((a, b) => a.scoreOrder - b.scoreOrder)
          .map((instrument) => instrument.id),
        staffOrderByInstrument: staffIdsByInstrument,
        voiceDefinitions: voices,
        idFactory: context.idFactory,
      };
    const planned = planClipboardPaste({
      state: insertedState,
      fragment: fragment.fragment,
      destination,
      options,
      context: pasteContext,
    });
    if (!planned.ok || !planned.plan) {
      return rejectedEditResult(state, [
        diagnostic(
          command.id,
          "DUPLICATE_MEASURE_CONTENT_REJECTED",
          "Measure content duplication failed; structural insertion was rolled back"
        ),
        ...planned.diagnostics.map((entry) =>
          diagnostic(
            command.id,
            String(entry.code),
            entry.message,
            entry.entityIds ? [...entry.entityIds] : undefined
          )
        ),
      ]);
    }

    const childContext = {
      ...context,
      scoreDocument: context.scoreDocument,
      voiceDefinitions: voices,
      measures: nextMeasures,
      measureBeats,
    };
    const envelopes = buildPasteInsertEnvelopes({
      plannedInserts: planned.plan.plannedInserts,
      revision: state.editRevision,
      source: "system",
    });
    let duplicatedState = insertedState;
    let duplicatedChangeSet: EditChangeSet = insertChangeSet;
    for (const envelope of envelopes) {
      const result =
        envelope.type === INSERT_FULL_SCORE_CHORD_V1
          ? insertFullScoreChordV1Handler.execute(
              duplicatedState,
              envelope as Parameters<typeof insertFullScoreChordV1Handler.execute>[1],
              childContext
            )
          : envelope.type === INSERT_FULL_SCORE_NOTE_V1
            ? insertFullScoreNoteV1Handler.execute(
                duplicatedState,
                envelope as Parameters<typeof insertFullScoreNoteV1Handler.execute>[1],
                childContext
              )
            : null;
      if (!result || result.status !== "applied") {
        return rejectedEditResult(state, [
          diagnostic(
            command.id,
            "DUPLICATE_MEASURE_CONTENT_REJECTED",
            "Measure content duplication failed; structural insertion was rolled back"
          ),
          ...(result?.diagnostics ?? []),
        ]);
      }
      duplicatedState = result.state;
      duplicatedChangeSet = mergeEditChangeSets(
        duplicatedChangeSet,
        result.changeSet
      );
    }

    const metadata = applyClipboardPasteMetadataRemaps({
      state: duplicatedState,
      fragment: fragment.fragment,
      remaps: planned.plan.plannedMetadataRemaps,
      plan: planned.plan,
      destination,
      measures: nextMeasures,
      measureBeats,
      metadataPolicy: "completeDependencies",
    });
    if (!metadata.ok) {
      return rejectedEditResult(state, [
        diagnostic(
          command.id,
          "DUPLICATE_MEASURE_METADATA_REJECTED",
          "Measure metadata duplication failed; transaction was rolled back"
        ),
        ...metadata.diagnostics.map((entry) =>
          diagnostic(
            command.id,
            String(entry.code),
            entry.message,
            entry.entityIds ? [...entry.entityIds] : undefined
          )
        ),
      ]);
    }

    return appliedEditResult(
      metadata.state,
      mergeEditChangeSets(duplicatedChangeSet, {
        relationIds: metadata.relationIds,
        engravingMarkIds: metadata.engravingMarkIds,
      })
    );
  },
};

export function registerDuplicateMeasureHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    duplicateMeasureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}
