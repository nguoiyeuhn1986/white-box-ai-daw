/**
 * Phase 3C.6 — Commit Full Score note/chord input through the command bus.
 *
 * One command → one transaction → one history entry → one caret advance.
 */

import {
  createInsertFullScoreChordTransaction,
  createInsertFullScoreNoteTransaction,
  createStorePushHistoryAdapter,
  runFullScoreInsertTransaction,
} from "@/lib/editing/commandBus/fullScoreInsertAdapter";
import type { CommandBusExecutionResult } from "@/lib/editing/commandBus/executeWithHistory";
import type { EditHistoryAdapter } from "@/lib/editing/commandBus/historyAdapter";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import type {
  FullScoreCaretState,
  FullScoreSelectionState,
} from "@/lib/fullScoreInteraction/types";
import {
  asNoteId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type SystemId,
} from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { FullScoreMeasureCatalogEntry } from "./inputGrid";
import {
  applyFullScorePostInputUi,
  buildFullScoreChordInputPlan,
  buildFullScoreNoteInputPlan,
} from "./noteInputController";
import type { FullScoreInputRoutingDocument } from "./resolveInputRouting";
import type { FullScoreEditSession, FullScorePitchInput } from "./types";

export type CommitFullScoreNoteInputInput = {
  snapshot: NotationHistorySnapshot;
  document: FullScoreInputRoutingDocument;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  measures: readonly { id: MeasureId; order: number }[];
  measureCatalog: readonly FullScoreMeasureCatalogEntry[];
  measureBeats?: number;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  session: FullScoreEditSession;
  caret: FullScoreCaretState;
  selection: FullScoreSelectionState;
  pitch: FullScorePitchInput;
  noteId: NoteId | string;
  activeInstrumentId: InstrumentId;
  historyAdapter?: EditHistoryAdapter;
  captureBeforeMutation?: () => void;
  sideEffects?: import("@/lib/editing/commandBus/sideEffects").EditSideEffectAdapter;
  systemMapping?: import("@/lib/editing/commandBus/invalidationPlan").EditSystemMapping;
  eventKind?: "note" | "rest";
};

export type CommitFullScoreInputResult = {
  status: "applied" | "rejected";
  execution: CommandBusExecutionResult | null;
  post: ReturnType<typeof applyFullScorePostInputUi>;
  commandCount: number;
  diagnostics: EditCommandDiagnostic[];
};

function historyOf(
  input: Pick<CommitFullScoreNoteInputInput, "historyAdapter" | "captureBeforeMutation">
): EditHistoryAdapter {
  return (
    input.historyAdapter ??
    createStorePushHistoryAdapter({
      captureBeforeMutation: input.captureBeforeMutation ?? (() => undefined),
    })
  );
}

export function commitFullScoreNoteInput(
  input: CommitFullScoreNoteInputInput
): CommitFullScoreInputResult {
  const plan = buildFullScoreNoteInputPlan({
    session: input.session,
    caret: input.caret,
    pitch: input.pitch,
    noteId: input.noteId,
    document: input.document,
    voiceDefinitions: input.voiceDefinitions,
    timeline: input.timeline,
    meterMap: input.meterMap,
    eventKind: input.eventKind,
  });

  const rejectedPost = () =>
    applyFullScorePostInputUi({
      insertApplied: false,
      selection: input.selection,
      caret: input.caret,
      session: input.session,
      insertedNoteId: input.noteId,
      duration: input.session.duration,
      insertedKind: input.eventKind,
      timeline: input.timeline,
      meterMap: input.meterMap,
      measures: input.measureCatalog,
    });

  if (!plan.ok) {
    return {
      status: "rejected",
      execution: null,
      post: rejectedPost(),
      commandCount: 0,
      diagnostics: plan.diagnostics,
    };
  }

  const transaction = createInsertFullScoreNoteTransaction({
    payload: plan.payload,
  });
  const execution = runFullScoreInsertTransaction({
    snapshot: input.snapshot,
    scoreDocument: input.document,
    voiceDefinitions: input.voiceDefinitions,
    measures: input.measures,
    measureBeats: input.measureBeats,
    transaction,
    historyAdapter: historyOf(input),
    activeInstrumentId: input.activeInstrumentId,
    source: "fullScore",
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  const applied = execution.status === "applied";
  return {
    status: applied ? "applied" : "rejected",
    execution,
    post: applyFullScorePostInputUi({
      insertApplied: applied,
      selection: input.selection,
      caret: input.caret,
      session: input.session,
      insertedNoteId: plan.payload.noteId,
      duration: input.session.duration,
      insertedKind: input.eventKind,
      timeline: input.timeline,
      meterMap: input.meterMap,
      measures: input.measureCatalog,
    }),
    commandCount: transaction.commands.length,
    diagnostics: execution.diagnostics,
  };
}

export type CommitFullScoreChordInputInput = Omit<
  CommitFullScoreNoteInputInput,
  "pitch" | "noteId"
> & {
  pitches: readonly FullScorePitchInput[];
  noteIds: readonly (NoteId | string)[];
};

export function commitFullScoreChordInput(
  input: CommitFullScoreChordInputInput
): CommitFullScoreInputResult {
  const plan = buildFullScoreChordInputPlan({
    session: input.session,
    caret: input.caret,
    pitches: input.pitches,
    noteIds: input.noteIds,
    document: input.document,
    voiceDefinitions: input.voiceDefinitions,
    timeline: input.timeline,
    meterMap: input.meterMap,
  });

  if (!plan.ok) {
    return {
      status: "rejected",
      execution: null,
      post: applyFullScorePostInputUi({
        insertApplied: false,
        selection: input.selection,
        caret: input.caret,
        session: input.session,
        insertedNoteIds: input.noteIds.map(String),
        duration: input.session.duration,
        timeline: input.timeline,
        meterMap: input.meterMap,
        measures: input.measureCatalog,
      }),
      commandCount: 0,
      diagnostics: plan.diagnostics,
    };
  }

  const transaction = createInsertFullScoreChordTransaction({
    payload: plan.payload,
  });
  const execution = runFullScoreInsertTransaction({
    snapshot: input.snapshot,
    scoreDocument: input.document,
    voiceDefinitions: input.voiceDefinitions,
    measures: input.measures,
    measureBeats: input.measureBeats,
    transaction,
    historyAdapter: historyOf(input),
    activeInstrumentId: input.activeInstrumentId,
    source: "fullScore",
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  const applied = execution.status === "applied";
  return {
    status: applied ? "applied" : "rejected",
    execution,
    post: applyFullScorePostInputUi({
      insertApplied: applied,
      selection: input.selection,
      caret: input.caret,
      session: input.session,
      insertedNoteIds: plan.payload.notes.map((n) => n.noteId),
      duration: input.session.duration,
      timeline: input.timeline,
      meterMap: input.meterMap,
      measures: input.measureCatalog,
    }),
    commandCount: transaction.commands.length,
    diagnostics: execution.diagnostics,
  };
}

export function mintFullScoreInputNoteId(
  prefix: string,
  salt: string | number
): NoteId {
  return asNoteId(`${prefix}-${salt}`);
}

export function defaultMeasureCatalogFromTimeline(
  timeline: ScoreTimeline,
  fallbackSystemId: SystemId | string = "sys-a"
): FullScoreMeasureCatalogEntry[] {
  return timeline.measures.map((m) => ({
    id: m.id,
    order: m.order,
    systemId: fallbackSystemId as SystemId,
  }));
}
