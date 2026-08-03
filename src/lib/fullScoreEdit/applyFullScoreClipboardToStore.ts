/**
 * Phase 3E.9 — Apply clipboard/range orchestration to music store + interaction UI.
 *
 * Domain executors stay unchanged (headless-safe). This layer only bridges
 * selection/caret → clipboard APIs → setScoreState / post-edit selection.
 */

import {
  applyFullScoreInputPostResultAction,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  bumpFullScoreSelectionRevision,
  createEmptyFullScoreSelection,
} from "@/lib/fullScoreInteraction/selection";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import {
  getCurrentPartPilotEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { createStorePushHistoryAdapter } from "@/lib/editing/commandBus/fullScoreEditAdapter";
import {
  asEditRevision,
  createEditCommandContext,
  createEmptyCommandBusHistoryState,
  createSequentialEditingIdFactory,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  clipboardSelectionScopeFromMutationTarget,
  executeDeleteRangeV1,
  executeDuplicateRangeV1,
  executeTransposeRangeV1,
  runCopySelectionWithClipboard,
  runCutSelectionWithClipboard,
  runPasteClipboardWithStore,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
  type ClipboardPasteOptions,
  type ClipboardStaffLane,
  type NormalizedMutationSelection,
  type TransposeRangeInterval,
} from "@/lib/clipboard";
import { deriveFullScoreMutationTarget } from "@/lib/fullScoreEditing";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import {
  asInstrumentId,
  asStaffId,
  type InstrumentId,
  type MeasureId,
  type OrchestralScoreDocument,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import type { FullScoreEditStoreHooks } from "./applyFullScoreEditToStore";
import { getFullScoreClipboardFragmentStore } from "./clipboardFragmentUiStore";
import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";

export type CommitFullScoreClipboardResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
};

function mapDiagnostics(
  diagnostics: readonly { code: string; message?: string }[]
): { code: string; message: string }[] {
  return diagnostics.map((d) => ({
    code: String(d.code),
    message: d.message ?? "",
  }));
}

function voiceByNoteIdFromDocument(
  document: OrchestralScoreDocument
): Record<string, VoiceId> {
  const out: Record<string, VoiceId> = {};
  for (const [noteId, assignment] of Object.entries(
    document.voiceRouting?.assignments ?? {}
  )) {
    out[noteId] = assignment.voiceId;
  }
  return out;
}

function staffByNoteIdFromDocument(
  document: OrchestralScoreDocument
): Record<string, StaffId> {
  const out: Record<string, StaffId> = {};
  for (const [noteId, assignment] of Object.entries(
    document.noteRouting?.assignments ?? {}
  )) {
    out[noteId] = assignment.staffId;
  }
  return out;
}

function collectVoiceDefinitions(
  document: OrchestralScoreDocument,
  instrumentIds: readonly InstrumentId[] | readonly string[]
): NotationVoiceDefinition[] {
  const seen = new Set<string>();
  const voices: NotationVoiceDefinition[] = [];
  for (const instrumentId of instrumentIds) {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: String(instrumentId),
      orchestralDocument: document,
    });
    if (!catalog) continue;
    for (const voice of catalog.voices) {
      if (seen.has(String(voice.id))) continue;
      seen.add(String(voice.id));
      voices.push(voice);
    }
  }
  return voices;
}

function snapshotState(
  hooks: FullScoreEditStoreHooks,
  document: OrchestralScoreDocument
): CommandBusHistoryState {
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const empty = createEmptyCommandBusHistoryState(revision);
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: hooks.getTracks(),
      scoreEvents: hooks.getScoreEvents(),
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting,
      crossStaffPlacements: document.crossStaffPlacements,
      crossStaffBeams: document.crossStaffBeams,
      ties: document.ties,
      slurs: document.slurs,
      tuplets: document.tuplets,
      beamOverrides: document.beamOverrides,
      expressiveMarks: document.expressiveMarks,
      performanceMarks: document.performanceMarks,
    },
    revision
  );
}

function documentFromState(
  document: OrchestralScoreDocument,
  state: CommandBusHistoryState
): OrchestralScoreDocument {
  return {
    ...document,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting ?? document.voiceRouting,
    crossStaffPlacements:
      state.crossStaffPlacements ?? document.crossStaffPlacements,
    crossStaffBeams: state.crossStaffBeams ?? document.crossStaffBeams,
    ties: state.ties ?? document.ties,
    slurs: state.slurs ?? document.slurs,
    tuplets: state.tuplets ?? document.tuplets,
    beamOverrides: state.beamOverrides ?? document.beamOverrides,
    expressiveMarks: state.expressiveMarks ?? document.expressiveMarks,
    performanceMarks: state.performanceMarks ?? document.performanceMarks,
  };
}

function applyMutableResult(
  hooks: FullScoreEditStoreHooks,
  document: OrchestralScoreDocument,
  state: CommandBusHistoryState,
  selection?: FullScoreSelectionState | null
): void {
  setCurrentPartPilotEditRevision(Number(state.editRevision));
  hooks.setScoreState({
    tracks: state.tracks,
    orchestralDocument: documentFromState(document, state),
  });
  if (selection) {
    applyFullScoreInputPostResultAction({
      selection,
      caret: getFullScoreInteractionSnapshot().caret,
    });
  }
  setFullScoreInputDiagnostic(null);
  hooks.runValidation();
}

function clearSelectionKeepingCaret(): void {
  const interaction = getFullScoreInteractionSnapshot();
  applyFullScoreInputPostResultAction({
    selection: bumpFullScoreSelectionRevision(createEmptyFullScoreSelection()),
    caret: interaction.caret,
  });
}

function selectionScopeFromUi(document: OrchestralScoreDocument) {
  const interaction = getFullScoreInteractionSnapshot();
  const mutationPlan = deriveFullScoreMutationTarget(interaction.selection, {
    voiceByNoteId: voiceByNoteIdFromDocument(document),
  });
  return clipboardSelectionScopeFromMutationTarget(
    mutationPlan.target,
    voiceByNoteIdFromDocument(document),
    staffByNoteIdFromDocument(document)
  );
}

function rangeSelectionFromUi(
  document: OrchestralScoreDocument
): NormalizedMutationSelection | null {
  const { scope } = selectionScopeFromUi(document);
  if (!scope || scope.noteIds.length === 0) return null;
  return {
    entities: scope.entities,
    noteIds: scope.noteIds,
    instrumentIds: scope.instrumentIds,
    staffIds: scope.staffIds,
    measureIds: scope.measureIds,
    sourceSelectionRevision: scope.sourceSelectionRevision,
  };
}

function measuresFromDocument(document: OrchestralScoreDocument) {
  return document.timeline.measures.map((m) => ({
    id: m.id,
    order: m.order,
  }));
}

function pasteDestinationFromCaret(
  document: OrchestralScoreDocument
): ClipboardPasteDestination | null {
  const interaction = getFullScoreInteractionSnapshot();
  const caret = interaction.caret;
  const focus = interaction.selection.focus ?? interaction.selection.anchor;
  const noteFocus =
    focus && "type" in focus && focus.type === "note" ? focus : null;
  const instrumentId = caret?.instrumentId ?? focus?.instrumentId;
  const staffId = caret?.staffId ?? focus?.staffId;
  const measureId = caret?.measureId ?? focus?.measureId;
  if (!instrumentId || !staffId || !measureId) return null;

  let resolvedVoice = noteFocus?.voiceId;
  if (!resolvedVoice && noteFocus?.noteId) {
    resolvedVoice = voiceByNoteIdFromDocument(document)[String(noteFocus.noteId)];
  }
  if (!resolvedVoice) {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: String(instrumentId),
      orchestralDocument: document,
    });
    resolvedVoice = catalog?.voices.find(
      (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
    )?.id;
  }
  if (!resolvedVoice) return null;

  return {
    instrumentId: asInstrumentId(String(instrumentId)),
    staffId: asStaffId(String(staffId)),
    measureId: measureId as MeasureId,
    position: caret?.position ?? zeroOffset(),
    voiceId: resolvedVoice,
  };
}

function pasteContextFor(
  document: OrchestralScoreDocument,
  destinationInstrumentId: InstrumentId
): ClipboardPasteContext {
  const staffIdsByInstrument: Record<string, StaffId[]> = {};
  const staffOrderByInstrument: Record<string, StaffId[]> = {};
  const instruments = [...document.instruments]
    .filter((instrument) => instrument.visible !== false)
    .sort((a, b) => a.scoreOrder - b.scoreOrder);
  for (const instrument of instruments) {
    const instrumentId = String(instrument.id);
    const order = document.staves
      .filter(
        (staff) =>
          String(staff.instrumentId) === instrumentId && staff.visible !== false
      )
      .sort((a, b) => a.staffIndex - b.staffIndex)
      .map((staff) => staff.id);
    if (order.length === 0) continue;
    for (const alias of new Set([
      instrumentId,
      instrument.templateKey,
      instrument.legacyTrackId,
    ])) {
      if (!alias) continue;
      staffIdsByInstrument[alias] = order;
      staffOrderByInstrument[alias] = order;
    }
  }
  const destinationKey = String(destinationInstrumentId);
  const usesCanonicalIds = instruments.some(
    (instrument) => String(instrument.id) === destinationKey
  );
  const instrumentIds = usesCanonicalIds
    ? instruments.map((instrument) => instrument.id)
    : instruments.map((instrument) =>
        asInstrumentId(
          instrument.legacyTrackId || instrument.templateKey || String(instrument.id)
        )
      );
  const editableInstrumentIds = instruments.flatMap((instrument) =>
    [...new Set([
      String(instrument.id),
      instrument.templateKey,
      instrument.legacyTrackId,
    ])].filter((id): id is string => Boolean(id))
  );
  return {
    measures: measuresFromDocument(document),
    measureBeats: 4,
    editableInstrumentIds,
    visibleInstrumentIds: editableInstrumentIds,
    staffIdsByInstrument,
    destinationStaffOrder: staffOrderByInstrument[destinationKey] ?? [],
    destinationInstrumentOrder: instrumentIds,
    staffOrderByInstrument,
    voiceDefinitions: collectVoiceDefinitions(document, instrumentIds),
    idFactory: createSequentialEditingIdFactory({ prefix: "fs-clip" }),
  };
}

function resolveDocumentInstrument(
  document: OrchestralScoreDocument,
  instrumentId: string
) {
  return document.instruments.find(
    (instrument) =>
      String(instrument.id) === instrumentId ||
      instrument.templateKey === instrumentId ||
      instrument.legacyTrackId === instrumentId
  );
}

/** Project source lanes onto canonical score topology relative to the target. */
function topologyPasteOptions(
  document: OrchestralScoreDocument,
  destination: ClipboardPasteDestination,
  lanes: readonly Pick<
    ClipboardStaffLane,
    "sourceInstrumentId" | "sourceStaffId"
  >[]
): Partial<ClipboardPasteOptions> {
  const orderedInstruments = [...document.instruments].sort(
    (a, b) => a.scoreOrder - b.scoreOrder
  );
  const sourceInstruments = [...new Set(lanes.map((lane) => String(lane.sourceInstrumentId)))];
  const sourceAnchor = resolveDocumentInstrument(document, sourceInstruments[0] ?? "");
  const destinationInstrument = resolveDocumentInstrument(
    document,
    String(destination.instrumentId)
  );
  const sourceAnchorIndex = sourceAnchor
    ? orderedInstruments.findIndex((instrument) => instrument.id === sourceAnchor.id)
    : -1;
  const destinationIndex = destinationInstrument
    ? orderedInstruments.findIndex(
        (instrument) => instrument.id === destinationInstrument.id
      )
    : -1;
  const explicitInstrumentMap: Record<string, InstrumentId> = {};
  const explicitStaffMap: Record<string, StaffId> = {};

  if (sourceAnchorIndex >= 0 && destinationIndex >= 0) {
    for (const sourceId of sourceInstruments) {
      const source = resolveDocumentInstrument(document, sourceId);
      if (!source) continue;
      const sourceIndex = orderedInstruments.findIndex(
        (instrument) => instrument.id === source.id
      );
      const target = orderedInstruments[destinationIndex + sourceIndex - sourceAnchorIndex];
      if (target) explicitInstrumentMap[sourceId] = target.id;
    }
  }

  for (const lane of lanes) {
    const sourceId = String(lane.sourceInstrumentId);
    const targetInstrumentId = explicitInstrumentMap[sourceId];
    const sourceStaff = document.staves.find(
      (staff) => String(staff.id) === String(lane.sourceStaffId)
    );
    if (!targetInstrumentId || !sourceStaff) continue;
    const targetStaff = document.staves.find(
      (staff) =>
        staff.instrumentId === targetInstrumentId &&
        staff.staffIndex === sourceStaff.staffIndex
    );
    if (targetStaff) {
      explicitStaffMap[String(lane.sourceStaffId)] = targetStaff.id;
    }
  }

  return {
    instrumentMapping: "explicit",
    staffMapping: "explicit",
    explicitInstrumentMap,
    explicitStaffMap,
    voiceMapping: "preserveOrdinal",
    overflowPolicy: "reject",
    metadataPolicy: "completeDependencies",
  };
}

function historyAdapter(hooks: FullScoreEditStoreHooks) {
  return createStorePushHistoryAdapter({
    captureBeforeMutation: () => hooks.pushHistory(),
  });
}

export function copyFullScoreSelectionViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreClipboardResult | null {
  const document = hooks.getDocument();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score copy requires an open score");
    return null;
  }
  const { scope, diagnostics } = selectionScopeFromUi(document);
  if (!scope || scope.noteIds.length === 0) {
    setFullScoreInputDiagnostic(
      diagnostics[0]?.message ?? "Select notes to copy"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(diagnostics),
    };
  }

  const state = snapshotState(hooks, document);
  const result = runCopySelectionWithClipboard(
    {
      state,
      payload: {
        scope,
        includeSupportedMetadata: true,
      },
      measures: measuresFromDocument(document),
    },
    getFullScoreClipboardFragmentStore()
  );

  if (result.status !== "applied") {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Copy rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(result.diagnostics),
    };
  }
  setFullScoreInputDiagnostic(null);
  return { status: "applied", diagnostics: [] };
}

export function cutFullScoreSelectionViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreClipboardResult | null {
  const document = hooks.getDocument();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score cut requires an open score");
    return null;
  }
  const interaction = getFullScoreInteractionSnapshot();
  const { scope, diagnostics } = selectionScopeFromUi(document);
  if (!scope || scope.noteIds.length === 0) {
    setFullScoreInputDiagnostic(
      diagnostics[0]?.message ?? "Select notes to cut"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(diagnostics),
    };
  }

  const state = snapshotState(hooks, document);
  const result = runCutSelectionWithClipboard(
    {
      state,
      payload: {
        scope,
        includeSupportedMetadata: true,
        deletionMode:
          interaction.selection.mode === "chord"
            ? "wholeChord"
            : "selectedNotes",
      },
      measures: measuresFromDocument(document),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: state.editRevision,
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "fs-cut" }),
        scoreDocument: {
          instruments: document.instruments,
          staves: document.staves,
          staffTrackMappings: document.staffTrackMappings,
        },
        measures: measuresFromDocument(document),
        measureBeats: 4,
      }),
      historyAdapter: historyAdapter(hooks),
      currentSelectionRevision: interaction.selection.revision,
    },
    getFullScoreClipboardFragmentStore()
  );

  if (result.status !== "applied") {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Cut rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(result.diagnostics),
    };
  }

  applyMutableResult(hooks, document, result.state);
  clearSelectionKeepingCaret();
  return { status: "applied", diagnostics: [] };
}

export function pasteFullScoreClipboardViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreClipboardResult | null {
  const document = hooks.getDocument();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score paste requires an open score");
    return null;
  }
  const store = getFullScoreClipboardFragmentStore();
  const fragment = store.read();
  if (!fragment) {
    setFullScoreInputDiagnostic("Clipboard is empty");
    return { status: "rejected", diagnostics: [] };
  }
  const destination = pasteDestinationFromCaret(document);
  if (!destination) {
    setFullScoreInputDiagnostic("Paste requires a caret or selection locus");
    return { status: "rejected", diagnostics: [] };
  }

  const state = snapshotState(hooks, document);
  const interaction = getFullScoreInteractionSnapshot();
  const result = runPasteClipboardWithStore({
    state,
    clipboardStore: store,
    payload: {
      destination,
      options: {
        ...topologyPasteOptions(
          document,
          destination,
          fragment.lanes
        ),
      },
    },
    pasteContext: pasteContextFor(document, destination.instrumentId),
    scoreDocument: {
      instruments: document.instruments,
      staves: document.staves,
      staffTrackMappings: document.staffTrackMappings,
    },
    voiceDefinitions: collectVoiceDefinitions(
      document,
      document.instruments.map((instrument) => instrument.id)
    ),
    measures: measuresFromDocument(document),
    historyAdapter: historyAdapter(hooks),
    previousSelection: interaction.selection,
  });

  if (result.status !== "applied") {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Paste rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(result.diagnostics),
    };
  }

  applyMutableResult(hooks, document, result.state, result.selection);
  return { status: "applied", diagnostics: [] };
}

export function deleteFullScoreRangeViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreClipboardResult | null {
  const document = hooks.getDocument();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score range delete requires an open score");
    return null;
  }
  const selection = rangeSelectionFromUi(document);
  if (!selection) {
    setFullScoreInputDiagnostic("Select notes to delete");
    return { status: "rejected", diagnostics: [] };
  }
  const interaction = getFullScoreInteractionSnapshot();
  const state = snapshotState(hooks, document);
  const result = executeDeleteRangeV1({
    state,
    payload: { selection },
    measures: measuresFromDocument(document),
    historyAdapter: historyAdapter(hooks),
    currentSelectionRevision: interaction.selection.revision,
  });
  if (result.status !== "applied") {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Range delete rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(result.diagnostics),
    };
  }
  applyMutableResult(hooks, document, result.state);
  clearSelectionKeepingCaret();
  return { status: "applied", diagnostics: [] };
}

export function duplicateFullScoreRangeViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreClipboardResult | null {
  const document = hooks.getDocument();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score duplicate requires an open score");
    return null;
  }
  const selection = rangeSelectionFromUi(document);
  const destination = pasteDestinationFromCaret(document);
  if (!selection || !destination) {
    setFullScoreInputDiagnostic("Select notes and place caret to duplicate");
    return { status: "rejected", diagnostics: [] };
  }
  const state = snapshotState(hooks, document);
  const { scope } = selectionScopeFromUi(document);
  const result = executeDuplicateRangeV1({
    state,
    payload: {
      selection,
      destination,
      options: topologyPasteOptions(
        document,
        destination,
        scope?.entities.map((entity, sourceStaffIndex) => ({
          sourceInstrumentId: entity.instrumentId,
          sourceStaffId: entity.staffId,
          sourceStaffIndex,
        })) ?? []
      ),
    },
    pasteContext: pasteContextFor(document, destination.instrumentId),
    scoreDocument: {
      instruments: document.instruments,
      staves: document.staves,
      staffTrackMappings: document.staffTrackMappings,
    },
    voiceDefinitions: collectVoiceDefinitions(
      document,
      document.instruments.map((instrument) => instrument.id)
    ),
    measures: measuresFromDocument(document),
    historyAdapter: historyAdapter(hooks),
  });
  if (result.status !== "applied") {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Duplicate rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(result.diagnostics),
    };
  }
  applyMutableResult(hooks, document, result.state);
  return { status: "applied", diagnostics: [] };
}

export function transposeFullScoreRangeViaStore(
  hooks: FullScoreEditStoreHooks,
  interval: TransposeRangeInterval
): CommitFullScoreClipboardResult | null {
  const document = hooks.getDocument();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score transpose requires an open score");
    return null;
  }
  const selection = rangeSelectionFromUi(document);
  if (!selection) {
    setFullScoreInputDiagnostic("Select notes to transpose");
    return { status: "rejected", diagnostics: [] };
  }
  const instruments = selection.instrumentIds.map(String);
  const state = snapshotState(hooks, document);
  const result = executeTransposeRangeV1({
    state,
    payload: {
      selection,
      interval,
      preserveSpellingPolicy:
        interval.type === "chromatic" ? "chromatic" : "bestEffort",
    },
    measures: measuresFromDocument(document),
    historyAdapter: historyAdapter(hooks),
    scoreDocument: {
      instruments: document.instruments,
      staves: document.staves,
      staffTrackMappings: document.staffTrackMappings,
    },
    voiceDefinitions: collectVoiceDefinitions(document, instruments),
  });
  if (result.status !== "applied") {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Transpose rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(result.diagnostics),
    };
  }
  applyMutableResult(hooks, document, result.state);
  return { status: "applied", diagnostics: [] };
}
