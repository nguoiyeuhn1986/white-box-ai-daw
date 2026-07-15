/**
 * Phase 3C.6 — Apply Full Score insert results back to music store + interaction UI.
 */

import {
  applyFullScoreInputPostResultAction,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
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
import {
  cancelFullScoreChordPreviewAction,
  getFullScoreInputUiSnapshot,
  replaceFullScoreInputSession,
  setFullScoreInputDiagnostic,
} from "./inputSessionStore";
import type { FullScorePitchInput } from "./types";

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

function snapshotFrom(hooks: FullScoreInputStoreHooks, document: OrchestralScoreDocument) {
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

export function insertFullScoreNoteViaStore(
  hooks: FullScoreInputStoreHooks,
  pitch: FullScorePitchInput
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

  const catalog = resolvePartVoiceCatalog({
    instrumentId: String(inputUi.session.instrumentId),
    orchestralDocument: document,
  });
  if (!catalog) {
    setFullScoreInputDiagnostic("Voice catalog unavailable");
    return null;
  }

  const noteId = mintFullScoreInputNoteId(
    "fs-in",
    `${Date.now()}-${inputUi.revision}`
  );
  const timeline = document.timeline;
  const result = commitFullScoreNoteInput({
    snapshot: snapshotFrom(hooks, document),
    document,
    voiceDefinitions: catalog.voices,
    measures: timeline.measures.map((m) => ({ id: m.id, order: m.order })),
    measureCatalog: defaultMeasureCatalogFromTimeline(
      timeline,
      interaction.caret.systemId
    ),
    measureBeats: 4,
    timeline,
    meterMap: meterMapFromDocument(document),
    session: inputUi.session,
    caret: interaction.caret,
    selection: interaction.selection,
    pitch,
    noteId,
    activeInstrumentId: asInstrumentId(String(inputUi.session.instrumentId)),
    captureBeforeMutation: () => hooks.pushHistory(),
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
  replaceFullScoreInputSession(result.post.session);
  applyFullScoreInputPostResultAction({
    selection: result.post.selection,
    caret: result.post.caret,
  });
  setFullScoreInputDiagnostic(null);
  hooks.runValidation();
  return result;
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
  if (!canCommitFullScoreChordPreview(inputUi.chordPreview)) {
    setFullScoreInputDiagnostic("Chord commit needs at least two pitches");
    return null;
  }

  const catalog = resolvePartVoiceCatalog({
    instrumentId: String(inputUi.session.instrumentId),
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
  const result = commitFullScoreChordInput({
    snapshot: snapshotFrom(hooks, document),
    document,
    voiceDefinitions: catalog.voices,
    measures: timeline.measures.map((m) => ({ id: m.id, order: m.order })),
    measureCatalog: defaultMeasureCatalogFromTimeline(
      timeline,
      interaction.caret.systemId
    ),
    measureBeats: 4,
    timeline,
    meterMap: meterMapFromDocument(document),
    session: inputUi.session,
    caret: interaction.caret,
    selection: interaction.selection,
    pitches: inputUi.chordPreview.pitches,
    noteIds,
    activeInstrumentId: asInstrumentId(String(inputUi.session.instrumentId)),
    captureBeforeMutation: () => hooks.pushHistory(),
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
