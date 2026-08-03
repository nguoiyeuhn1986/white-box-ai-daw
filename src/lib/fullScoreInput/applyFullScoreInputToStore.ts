/**
 * Phase 3C.6/3C.7 — Apply Full Score insert results to music store + interaction UI.
 *
 * Wires history side-effects (invalidation) and records the undo/redo bridge.
 */

import {
  applyFullScoreInputPostResultAction,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { resolveFullScoreInputSelectionAuthority } from "@/lib/fullScoreInteraction/selectionAuthority";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import type { Tracks } from "@/types/music";
import {
  asInstrumentId,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { ScoreEventsState } from "@/types/scoreEvents";
import { canCommitFullScoreChordPreview } from "./chordPreview";
import {
  commitFullScoreChordInput,
  commitFullScoreNoteInput,
  defaultMeasureCatalogFromTimeline,
  mintFullScoreInputNoteId,
  type CommitFullScoreInputResult,
} from "./commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "./historyBridge";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "./historySync";
import {
  cancelFullScoreChordPreviewAction,
  getFullScoreInputUiSnapshot,
  replaceFullScoreInputSession,
  setFullScoreInputDiagnostic,
} from "./inputSessionStore";
import type { FullScorePitchInput } from "./types";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";
import { resolveInstrumentTransposition } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import { concertPitchInputFromDisplayInput } from "@/lib/orchestralScore/transposition/editPitchAdapter";
import { CONCERT_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import type { InstrumentDefinition } from "@/types/orchestralScore";
import { createFullScoreEditSession } from "./session";
import { resolveFullScoreInputAuthorityTarget } from "./selectionAuthorityTarget";

function resolveSessionInstrument(
  document: OrchestralScoreDocument,
  instrumentId: string
): InstrumentDefinition | undefined {
  return document.instruments.find((i) => String(i.id) === String(instrumentId));
}

function concertPitchForActiveMode(
  document: OrchestralScoreDocument,
  instrumentId: string,
  displayed: FullScorePitchInput
): FullScorePitchInput | null {
  const instrument = resolveSessionInstrument(document, instrumentId);
  const transposition = instrument
    ? resolveInstrumentTransposition(instrument)
    : CONCERT_TRANSPOSITION;
  const pitchMode = getScoreEditorViewSnapshot().pitchMode;
  return concertPitchInputFromDisplayInput(displayed, transposition, pitchMode);
}

export type FullScoreInputStoreHooks = {
  getTracks: () => Tracks;
  getScoreEvents: () => ScoreEventsState;
  getDocument: () => OrchestralScoreDocument | null;
  pushHistory: () => void;
  setScoreState: (patch: {
    tracks: Tracks;
    orchestralDocument: OrchestralScoreDocument;
  }) => void;
  runValidation: () => void;
};

function meterMapFromDocument(
  document: OrchestralScoreDocument
): EffectiveMeterMap {
  const map: EffectiveMeterMap = new Map();
  for (const measure of document.timeline.measures) {
    map.set(
      measure.id,
      measure.timeSignature ?? { numerator: 4, denominator: 4 }
    );
  }
  return map;
}

function snapshotFrom(
  hooks: FullScoreInputStoreHooks,
  document: OrchestralScoreDocument
) {
  return {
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
  };
}

function recordAppliedBridge(result: CommitFullScoreInputResult): void {
  if (result.status !== "applied" || !result.execution) return;
  const changeSet = result.execution.transactionResult.changeSet;
  const mapping = buildFullScoreInputSystemMapping({
    measureCatalog: [],
    noteMeasurePairs: changeSet.measureIds.flatMap((measureId) =>
      changeSet.noteIds.map((noteId) => ({ noteId, measureId }))
    ),
    staffIds: changeSet.staffIds,
    instrumentIds: changeSet.instrumentIds,
  });
  // Prefer mapping already used during execute when present via invalidation plan systems.
  const afterRevision = getCurrentPartPilotEditRevision();
  const beforeRevision = Math.max(0, afterRevision - 1);
  recordFullScoreInputHistoryApplied({
    changeSet,
    systemMapping: {
      ...mapping,
      reliable: true,
      allSystemIds:
        result.execution.invalidationPlan.affectedSystemIds.length > 0
          ? result.execution.invalidationPlan.affectedSystemIds
          : mapping.allSystemIds,
      systemsByMeasureId: Object.fromEntries(
        changeSet.measureIds.map((mid) => [
          String(mid),
          result.execution!.invalidationPlan.affectedSystemIds,
        ])
      ),
      measureByNoteId: Object.fromEntries(
        changeSet.noteIds.map((nid, i) => [
          String(nid),
          changeSet.measureIds[Math.min(i, changeSet.measureIds.length - 1)]!,
        ])
      ),
    },
    beforeRevision,
    afterRevision,
    noteIds: changeSet.noteIds.map(String),
  });
}

function insertFullScoreEventViaStore(
  hooks: FullScoreInputStoreHooks,
  pitch: FullScorePitchInput,
  eventKind: "note" | "rest"
): CommitFullScoreInputResult | null {
  const document = hooks.getDocument();
  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  if (!document || !interaction.caret?.visible || !inputUi.session.active) {
    setFullScoreInputDiagnostic("Full Score input requires an active caret");
    return null;
  }
  if (inputUi.interactionMode !== "input") {
    setFullScoreInputDiagnostic("Enter Full Score input mode first");
    return null;
  }

  const target = resolveFullScoreInputAuthorityTarget({
    authority: resolveFullScoreInputSelectionAuthority(interaction),
    caret: interaction.caret,
    document,
  });
  if (!target) {
    setFullScoreInputDiagnostic("Full Score input target identity is unavailable");
    return null;
  }
  const session = createFullScoreEditSession({
    caret: target.caret,
    voiceId: target.voiceId,
    mode: eventKind,
    duration: inputUi.session.duration,
    grid: inputUi.session.grid,
  });

  const catalog = resolvePartVoiceCatalog({
    instrumentId: String(target.instrumentId),
    orchestralDocument: document,
  });
  if (!catalog) {
    setFullScoreInputDiagnostic("Voice catalog unavailable");
    return null;
  }

  const noteId = mintFullScoreInputNoteId(
    eventKind === "rest" ? "fs-rest" : "fs-in",
    `${Date.now()}-${inputUi.revision}`
  );
  const timeline = document.timeline;
  const measureCatalog = defaultMeasureCatalogFromTimeline(
    timeline,
    interaction.caret.systemId
  );
  const systemMapping = buildFullScoreInputSystemMapping({
    measureCatalog,
    noteMeasurePairs: [
      { noteId, measureId: session.measureId },
    ],
    staffIds: [session.staffId],
    instrumentIds: [session.instrumentId],
  });
  const sideEffects = createSystemCacheEditSideEffectAdapter(
    getSharedOrchestralSystemRenderCache()
  );

  const concertPitch =
    eventKind === "rest"
      ? pitch
      : concertPitchForActiveMode(document, String(session.instrumentId), pitch);
  if (!concertPitch) {
    setFullScoreInputDiagnostic("Unsupported written pitch spelling for this instrument");
    return null;
  }

  const result = commitFullScoreNoteInput({
    snapshot: snapshotFrom(hooks, document),
    document,
    voiceDefinitions: catalog.voices,
    measures: timeline.measures.map((m) => ({ id: m.id, order: m.order })),
    measureCatalog,
    measureBeats: 4,
    timeline,
    meterMap: meterMapFromDocument(document),
    session,
    caret: target.caret,
    selection: interaction.selection,
    pitch: concertPitch,
    noteId,
    activeInstrumentId: asInstrumentId(String(session.instrumentId)),
    captureBeforeMutation: () => hooks.pushHistory(),
    sideEffects,
    systemMapping,
    eventKind,
  });

  if (result.status !== "applied" || !result.execution) {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Note insert rejected"
    );
    return result;
  }

  hooks.setScoreState({
    tracks: result.execution.state.tracks,
    orchestralDocument: {
      ...document,
      noteRouting: result.execution.state.noteRouting,
      voiceRouting:
        result.execution.state.voiceRouting ?? document.voiceRouting,
    },
  });
  recordAppliedBridge(result);
  replaceFullScoreInputSession(result.post.session);
  applyFullScoreInputPostResultAction({
    selection: result.post.selection,
    caret: result.post.caret,
  });
  setFullScoreInputDiagnostic(null);
  hooks.runValidation();
  return result;
}

export function insertFullScoreNoteViaStore(
  hooks: FullScoreInputStoreHooks,
  pitch: FullScorePitchInput
): CommitFullScoreInputResult | null {
  return insertFullScoreEventViaStore(hooks, pitch, "note");
}

export function insertFullScoreRestViaStore(
  hooks: FullScoreInputStoreHooks
): CommitFullScoreInputResult | null {
  return insertFullScoreEventViaStore(
    hooks,
    { step: "B", octave: 4 },
    "rest"
  );
}

export function commitFullScoreChordViaStore(
  hooks: FullScoreInputStoreHooks
): CommitFullScoreInputResult | null {
  const document = hooks.getDocument();
  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  if (!document || !interaction.caret?.visible || !inputUi.session.active) {
    setFullScoreInputDiagnostic("Full Score input requires an active caret");
    return null;
  }
  if (inputUi.interactionMode !== "input" || inputUi.session.mode !== "chord") {
    setFullScoreInputDiagnostic("Enter Full Score chord input mode first");
    return null;
  }
  if (!canCommitFullScoreChordPreview(inputUi.chordPreview)) {
    setFullScoreInputDiagnostic("Chord commit needs at least two pitches");
    return null;
  }

  const target = resolveFullScoreInputAuthorityTarget({
    authority: resolveFullScoreInputSelectionAuthority(interaction),
    caret: interaction.caret,
    document,
  });
  if (!target) {
    setFullScoreInputDiagnostic("Full Score chord target identity is unavailable");
    return null;
  }
  const session = createFullScoreEditSession({
    caret: target.caret,
    voiceId: target.voiceId,
    mode: "chord",
    duration: inputUi.session.duration,
    grid: inputUi.session.grid,
  });

  const catalog = resolvePartVoiceCatalog({
    instrumentId: String(target.instrumentId),
    orchestralDocument: document,
  });
  if (!catalog) {
    setFullScoreInputDiagnostic("Voice catalog unavailable");
    return null;
  }

  const noteIds = inputUi.chordPreview.pitches.map((_, i) =>
    mintFullScoreInputNoteId("fs-ch", `${Date.now()}-${i}-${inputUi.revision}`)
  );
  const timeline = document.timeline;
  const measureCatalog = defaultMeasureCatalogFromTimeline(
    timeline,
    interaction.caret.systemId
  );
  const systemMapping = buildFullScoreInputSystemMapping({
    measureCatalog,
    noteMeasurePairs: noteIds.map((noteId) => ({
      noteId,
      measureId: session.measureId,
    })),
    staffIds: [session.staffId],
    instrumentIds: [session.instrumentId],
  });
  const sideEffects = createSystemCacheEditSideEffectAdapter(
    getSharedOrchestralSystemRenderCache()
  );

  const concertPitches: FullScorePitchInput[] = [];
  for (const displayed of inputUi.chordPreview.pitches) {
    const concert = concertPitchForActiveMode(
      document,
      String(session.instrumentId),
      displayed
    );
    if (!concert) {
      setFullScoreInputDiagnostic(
        "Unsupported written chord pitch spelling for this instrument"
      );
      return null;
    }
    concertPitches.push(concert);
  }

  const result = commitFullScoreChordInput({
    snapshot: snapshotFrom(hooks, document),
    document,
    voiceDefinitions: catalog.voices,
    measures: timeline.measures.map((m) => ({ id: m.id, order: m.order })),
    measureCatalog,
    measureBeats: 4,
    timeline,
    meterMap: meterMapFromDocument(document),
    session,
    caret: target.caret,
    selection: interaction.selection,
    pitches: concertPitches,
    noteIds,
    activeInstrumentId: asInstrumentId(String(session.instrumentId)),
    captureBeforeMutation: () => hooks.pushHistory(),
    sideEffects,
    systemMapping,
  });

  if (result.status !== "applied" || !result.execution) {
    setFullScoreInputDiagnostic(
      result.diagnostics[0]?.message ?? "Chord insert rejected"
    );
    return result;
  }

  hooks.setScoreState({
    tracks: result.execution.state.tracks,
    orchestralDocument: {
      ...document,
      noteRouting: result.execution.state.noteRouting,
      voiceRouting:
        result.execution.state.voiceRouting ?? document.voiceRouting,
    },
  });
  recordAppliedBridge(result);
  cancelFullScoreChordPreviewAction();
  replaceFullScoreInputSession(result.post.session);
  applyFullScoreInputPostResultAction({
    selection: result.post.selection,
    caret: result.post.caret,
  });
  setFullScoreInputDiagnostic(null);
  hooks.runValidation();
  return result;
}
