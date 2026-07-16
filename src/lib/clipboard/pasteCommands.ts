/**
 * Phase 3E.4 — PASTE_CLIPBOARD_V1 atomic multi-staff / multi-instrument execution.
 *
 * Fragment supplied via orchestration (ClipboardFragmentStore), not score state.
 * Inserts reuse INSERT_FULL_SCORE_NOTE_V1 in one EditTransaction.
 * Clipboard store is never modified by paste.
 *
 * No React, Zustand, DOM, VexFlow, or OS clipboard.
 */

import {
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditChangeSet,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createSequentialEditingIdFactory,
  dispatchEditTransaction,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  FULL_SCORE_CHORD_COMMAND_VERSION,
  FULL_SCORE_INSERT_COMMAND_VERSION,
  INSERT_FULL_SCORE_CHORD_V1,
  INSERT_FULL_SCORE_NOTE_V1,
  mergeEditChangeSets,
  nextEditRevision,
  registerFullScoreInsertHandlers,
  createAppliedEditTransactionRecord,
  type CommandBusHistoryState,
  type EditChangeSet,
  type EditCommandContext,
  type EditCommandDiagnostic,
  type EditCommandEnvelope,
  type EditCommandRegistry,
  type EditCommandSource,
  type EditHistoryAdapter,
  type EditInvalidationPlan,
  type EditSystemMapping,
  type InsertFullScoreChordPayloadV1,
} from "@/lib/editing/commandBus";
import { deriveFullScoreMultiEditInvalidation } from "@/lib/fullScoreEditing/multiEditInvalidation";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type { MeasureId } from "@/types/orchestralScore";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import type { ClipboardFragmentStore } from "./fragmentStore";
import { applyClipboardPasteMetadataRemaps } from "./pasteMetadata";
import { planClipboardPaste } from "./pastePlanner";
import { selectAfterClipboardPaste } from "./pasteSelection";
import type {
  ClipboardPasteContext,
  ClipboardPasteDestination,
  ClipboardPasteOptions,
  ClipboardPastePlan,
  PlannedPasteNoteInsert,
} from "./pasteTypes";
import { defaultClipboardPasteOptions } from "./pasteTypes";
import type { ClipboardFragment } from "./types";
import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";
import type { EditCommandScoreDocumentSlice } from "@/lib/editing/commandBus/types";

export const PASTE_CLIPBOARD_V1 = "PASTE_CLIPBOARD_V1" as const;
export const CLIPBOARD_PASTE_COMMAND_VERSION = 1 as const;

export type PasteClipboardPayloadV1 = {
  destination: ClipboardPasteDestination;
  options?: Partial<ClipboardPasteOptions>;
  /** Optional embedded snapshot when serialization policy requires it. */
  fragmentSnapshot?: ClipboardFragment;
};

export type PasteClipboardCommandV1 = EditCommandEnvelope<
  typeof PASTE_CLIPBOARD_V1,
  PasteClipboardPayloadV1
>;

export type ExecutePasteClipboardInput = {
  state: Readonly<CommandBusHistoryState>;
  /** Preferred source — orchestration reads the store. */
  clipboardStore?: ClipboardFragmentStore;
  payload: PasteClipboardPayloadV1;
  pasteContext: ClipboardPasteContext;
  scoreDocument: EditCommandScoreDocumentSlice;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  source?: EditCommandSource;
  historyAdapter: EditHistoryAdapter;
  systemMapping?: EditSystemMapping;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  /** Previous selection for post-paste selection policy. */
  previousSelection?: FullScoreSelectionState | null;
  selectionSystemId?: string;
  command?: PasteClipboardCommandV1;
};

export type PasteClipboardResult = {
  status: "applied" | "rejected";
  state: CommandBusHistoryState;
  plan: ClipboardPastePlan | null;
  changeSet: EditChangeSet;
  diagnostics: EditCommandDiagnostic[];
  historyEntryCreated: boolean;
  revisionIncremented: boolean;
  invalidationPlan: EditInvalidationPlan;
  /** Ephemeral selection of pasted notes — not history. */
  selection: FullScoreSelectionState | null;
  command: PasteClipboardCommandV1;
  /** True when invalidation used conservative all-systems fallback. */
  usedConservativeInvalidationFallback: boolean;
};

function toEditDiagnostics(
  commandId: PasteClipboardCommandV1["id"],
  diagnostics: readonly ClipboardDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId,
    message: d.message,
    entityIds: d.entityIds,
  }));
}

function createPasteEnvelope(
  payload: PasteClipboardPayloadV1,
  source: EditCommandSource,
  idFactory = createSequentialEditingIdFactory({ prefix: "paste-cmd" })
): PasteClipboardCommandV1 {
  return createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: PASTE_CLIPBOARD_V1,
    version: CLIPBOARD_PASTE_COMMAND_VERSION,
    source,
    payload,
  });
}

function defaultInsertRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  const registered = registerFullScoreInsertHandlers(registry);
  if (!registered.ok) {
    throw new Error("Failed to register Full Score insert handlers for paste");
  }
  return registry;
}

/**
 * Same staff + voice + onset + duration → one chord command.
 * Sequential INSERT_NOTE would reject same-voice overlap.
 */
function chordGroupKey(insert: PlannedPasteNoteInsert): string {
  const p = insert.payload;
  const pos = p.position;
  return [
    String(p.instrumentId),
    String(p.staffId),
    String(p.voiceId),
    String(p.measureId),
    `${pos.numerator}/${pos.denominator}`,
    JSON.stringify(p.duration),
  ].join("::");
}

/**
 * Coalesce planned note inserts into NOTE / CHORD envelopes for one transaction.
 */
export function buildPasteInsertEnvelopes(input: {
  plannedInserts: readonly PlannedPasteNoteInsert[];
  revision: ReturnType<typeof asEditRevision>;
  source: EditCommandSource;
}): EditCommandEnvelope<string, unknown>[] {
  const groups = new Map<string, PlannedPasteNoteInsert[]>();
  const order: string[] = [];
  for (const insert of input.plannedInserts) {
    const key = chordGroupKey(insert);
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)!.push(insert);
  }

  const envelopes: EditCommandEnvelope<string, unknown>[] = [];
  let index = 0;
  for (const key of order) {
    const members = groups.get(key)!;
    if (members.length === 1) {
      const insert = members[0]!;
      envelopes.push(
        createEditCommandEnvelope({
          id: asEditCommandId(
            `cmd-paste-ins-${index}-${String(insert.payload.noteId)}`
          ),
          type: INSERT_FULL_SCORE_NOTE_V1,
          version: FULL_SCORE_INSERT_COMMAND_VERSION,
          source: input.source,
          expectedRevision: input.revision,
          payload: insert.payload,
        })
      );
      index += 1;
      continue;
    }

    const head = members[0]!;
    const payload: InsertFullScoreChordPayloadV1 = {
      instrumentId: head.payload.instrumentId,
      defaultStaffId: head.payload.staffId,
      defaultVoiceId: head.payload.voiceId,
      measureId: head.payload.measureId,
      position: head.payload.position,
      duration: head.payload.duration,
      notes: members.map((m) => ({
        noteId: m.payload.noteId,
        pitch: m.payload.pitch,
        staffId: m.payload.staffId,
        voiceId: m.payload.voiceId,
      })),
    };
    envelopes.push(
      createEditCommandEnvelope({
        id: asEditCommandId(
          `cmd-paste-chord-${index}-${String(head.payload.noteId)}`
        ),
        type: INSERT_FULL_SCORE_CHORD_V1,
        version: FULL_SCORE_CHORD_COMMAND_VERSION,
        source: input.source,
        expectedRevision: input.revision,
        payload,
      })
    );
    index += 1;
  }
  return envelopes;
}

function rejectedPaste(
  state: CommandBusHistoryState,
  command: PasteClipboardCommandV1,
  diagnostics: EditCommandDiagnostic[],
  previousSelection: FullScoreSelectionState | null | undefined
): PasteClipboardResult {
  return {
    status: "rejected",
    state,
    plan: null,
    changeSet: EMPTY_EDIT_CHANGE_SET,
    diagnostics,
    historyEntryCreated: false,
    revisionIncremented: false,
    invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
    selection: previousSelection ?? null,
    command,
    usedConservativeInvalidationFallback: false,
  };
}

/**
 * Execute PASTE_CLIPBOARD_V1:
 * plan → INSERT transaction → metadata remap → one history commit.
 */
export function executePasteClipboardV1(
  input: ExecutePasteClipboardInput
): PasteClipboardResult {
  const idFactory = createSequentialEditingIdFactory({ prefix: "paste-exec" });
  const command =
    input.command ??
    createPasteEnvelope(input.payload, input.source ?? "system", idFactory);
  const state = input.state as CommandBusHistoryState;

  const fragment =
    input.payload.fragmentSnapshot ??
    input.clipboardStore?.read() ??
    null;

  if (!fragment || fragment.notes.length === 0) {
    return rejectedPaste(
      state,
      command,
      [
        {
          code: CLIPBOARD_DIAGNOSTIC_CODES.PASTE_CLIPBOARD_EMPTY,
          severity: "error",
          commandId: command.id,
          message: "Clipboard fragment is empty; nothing to paste",
        },
      ],
      input.previousSelection
    );
  }

  // Planner uses a dedicated id factory so insert command IDs stay separate.
  const planIdFactory = createSequentialEditingIdFactory({
    prefix: "paste-plan",
    start: 1,
  });
  const planContext: ClipboardPasteContext = {
    ...input.pasteContext,
    idFactory: planIdFactory,
    measures: input.pasteContext.measures.length
      ? input.pasteContext.measures
      : (input.measures ?? []),
    measureBeats:
      input.pasteContext.measureBeats ?? input.measureBeats ?? 4,
    voiceDefinitions:
      input.pasteContext.voiceDefinitions.length > 0
        ? input.pasteContext.voiceDefinitions
        : (input.voiceDefinitions ?? []),
  };

  const planned = planClipboardPaste({
    state,
    fragment,
    destination: input.payload.destination,
    options: {
      ...defaultClipboardPasteOptions(),
      ...input.payload.options,
    },
    context: planContext,
  });

  if (!planned.ok || !planned.plan) {
    return rejectedPaste(
      state,
      command,
      toEditDiagnostics(command.id, planned.diagnostics),
      input.previousSelection
    );
  }

  const plan = planned.plan;
  const mappedInstruments = [
    ...new Set(Object.values(plan.instrumentMap).map(String)),
  ];
  const mappedStaffIds = [
    ...new Set(plan.plannedInserts.map((i) => String(i.payload.staffId))),
  ];
  const mappedVoiceIds = [
    ...new Set(plan.plannedInserts.map((i) => String(i.payload.voiceId))),
  ];
  const mappedMeasureIds = [
    ...new Set(plan.plannedInserts.map((i) => String(i.payload.measureId))),
  ];

  const revision = asEditRevision(Number(state.editRevision));
  const source = input.source ?? "system";
  const envelopes = buildPasteInsertEnvelopes({
    plannedInserts: plan.plannedInserts,
    revision,
    source,
  });

  const transaction = createEditTransaction({
    id: asEditTransactionId(`tx-paste-${String(command.id)}`),
    commands: envelopes,
    expectedRevision: revision,
    label: PASTE_CLIPBOARD_V1,
  });

  const context: EditCommandContext = createEditCommandContext({
    surface: "headless",
    currentRevision: revision,
    readOnly: false,
    idFactory,
    activeInstrumentId: input.payload.destination.instrumentId,
    availableScope: {
      instrumentIds: mappedInstruments,
      noteIds: plan.generatedNoteIds.map(String),
      staffIds: mappedStaffIds,
      voiceIds: mappedVoiceIds,
      measureIds: mappedMeasureIds,
    },
    scoreDocument: input.scoreDocument,
    voiceDefinitions:
      input.voiceDefinitions ?? planContext.voiceDefinitions,
    measures: input.measures ?? [...planContext.measures],
    measureBeats: input.measureBeats ?? planContext.measureBeats ?? 4,
  });

  const registry = input.registry ?? defaultInsertRegistry();
  const txResult = dispatchEditTransaction({
    state,
    transaction,
    context,
    registry,
  });

  if (
    txResult.status !== "applied" ||
    !txResult.semanticStateChanged
  ) {
    return rejectedPaste(
      state,
      command,
      [
        {
          code: CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
          severity: "error",
          commandId: command.id,
          message: "Paste insert transaction rejected; no partial apply",
        },
        ...txResult.diagnostics,
      ],
      input.previousSelection
    );
  }

  const meta = applyClipboardPasteMetadataRemaps({
    state: txResult.state,
    fragment,
    remaps: plan.plannedMetadataRemaps,
    plan,
    destination: input.payload.destination,
    measures: input.measures ?? [...planContext.measures],
    measureBeats: input.measureBeats ?? planContext.measureBeats ?? 4,
    metadataPolicy: {
      ...defaultClipboardPasteOptions(),
      ...input.payload.options,
    }.metadataPolicy,
  });

  if (!meta.ok) {
    return rejectedPaste(
      state,
      command,
      [
        {
          code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_REMAP_FAILED,
          severity: "error",
          commandId: command.id,
          message: "Paste metadata remapping failed; no partial apply",
        },
        ...toEditDiagnostics(command.id, meta.diagnostics),
        ...txResult.diagnostics,
      ],
      input.previousSelection
    );
  }

  const mergedChangeSet = mergeEditChangeSets(
    txResult.changeSet,
    createEditChangeSet({
      relationIds: meta.relationIds,
      engravingMarkIds: meta.engravingMarkIds,
    })
  );

  const beforeRevision = state.editRevision;
  const afterRevision = nextEditRevision(beforeRevision);
  const afterState: CommandBusHistoryState = {
    ...meta.state,
    editRevision: afterRevision,
  };

  const appliedRecord = createAppliedEditTransactionRecord({
    transactionId: transaction.id,
    commandIds: txResult.appliedCommandIds,
    source: input.source ?? "system",
    beforeRevision,
    afterRevision,
    changeSet: mergedChangeSet,
    label: PASTE_CLIPBOARD_V1,
  });

  const commit = input.historyAdapter.commitApplied({
    beforeState: state,
    afterState,
    record: appliedRecord,
  });

  if (!commit.ok) {
    return rejectedPaste(
      state,
      command,
      [commit.diagnostic, ...txResult.diagnostics],
      input.previousSelection
    );
  }

  const invalidation = deriveFullScoreMultiEditInvalidation({
    changeSet: mergedChangeSet,
    systemMapping: input.systemMapping,
  });

  const selection =
    input.selectionSystemId !== undefined
      ? selectAfterClipboardPaste({
          previousSelection: input.previousSelection,
          plannedInserts: plan.plannedInserts,
          systemId: input.selectionSystemId,
        })
      : selectAfterClipboardPaste({
          previousSelection: input.previousSelection,
          plannedInserts: plan.plannedInserts,
          systemId: "sys-paste",
        });

  const syncDiagnostics: EditCommandDiagnostic[] = [];
  if (invalidation.usedConservativeFallback) {
    syncDiagnostics.push({
      code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_CACHE_INVALIDATION_INCOMPLETE,
      severity: "warning",
      commandId: command.id,
      message:
        "Clipboard paste invalidation fell back to conservative all-systems plan",
    });
  }

  return {
    status: "applied",
    state: afterState,
    plan,
    changeSet: mergedChangeSet,
    diagnostics: [
      ...toEditDiagnostics(command.id, planned.diagnostics),
      ...txResult.diagnostics,
      ...invalidation.diagnostics,
      ...syncDiagnostics,
    ],
    historyEntryCreated: true,
    revisionIncremented: true,
    invalidationPlan: invalidation.plan,
    selection,
    command,
    usedConservativeInvalidationFallback:
      invalidation.usedConservativeFallback,
  };
}

/**
 * Orchestration helper: read fragment from store, execute paste.
 * Store is never written/cleared by paste.
 */
export function runPasteClipboardWithStore(
  input: Omit<ExecutePasteClipboardInput, "clipboardStore"> & {
    clipboardStore: ClipboardFragmentStore;
  }
): PasteClipboardResult {
  const before = input.clipboardStore.read();
  const result = executePasteClipboardV1(input);
  // Invariant: clipboard unchanged
  const after = input.clipboardStore.read();
  if (before !== after && JSON.stringify(before) !== JSON.stringify(after)) {
    // Restore if somehow mutated (defensive — paste never writes).
    if (before) input.clipboardStore.write(before);
    else input.clipboardStore.clear();
  }
  return result;
}

export function createPasteClipboardCommand(
  payload: PasteClipboardPayloadV1,
  source: EditCommandSource = "system"
): PasteClipboardCommandV1 {
  return createPasteEnvelope(payload, source);
}
