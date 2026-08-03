/**
 * Phase 3C.6 — Pure Full Score note/chord input construction for UI wiring.
 *
 * Builds one allowlisted command envelope path. Does not mutate score.
 * Does not open other mutation policies.
 */

import type { InsertFullScoreChordPayloadV1 } from "@/lib/editing/commandBus/fullScoreChordCommands";
import type { InsertFullScoreNotePayloadV1 } from "@/lib/editing/commandBus/fullScoreInsertCommands";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import type { FullScoreCaretState } from "@/lib/fullScoreInteraction/types";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import type { NoteId } from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import {
  buildInsertFullScoreChordPayload,
  buildInsertFullScoreNotePayload,
} from "./buildInsertCommands";
import {
  fullScoreDurationFitsWithinMeasure,
  snapFullScoreInputPosition,
  type FullScoreMeasureCatalogEntry,
} from "./inputGrid";
import {
  coordinateFullScorePostInput,
  type CoordinateFullScorePostInputResult,
} from "./postInputCoordination";
import {
  resolveFullScoreInputRouting,
  type FullScoreInputRoutingDocument,
  type FullScoreInputStickyContext,
  type ResolveFullScoreInputRoutingInput,
} from "./resolveInputRouting";
import type {
  FullScoreEditSession,
  FullScoreInputDuration,
  FullScorePitchInput,
} from "./types";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";

export type BuildFullScoreNoteInputPlanInput = {
  session: FullScoreEditSession;
  caret: FullScoreCaretState;
  pitch: FullScorePitchInput;
  noteId: NoteId | string;
  document: FullScoreInputRoutingDocument;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  sticky?: FullScoreInputStickyContext;
  eventKind?: "note" | "rest";
};

export type FullScoreNoteInputPlan =
  | {
      ok: true;
      payload: InsertFullScoreNotePayloadV1;
      diagnostics: EditCommandDiagnostic[];
    }
  | {
      ok: false;
      diagnostics: EditCommandDiagnostic[];
    };

export function buildFullScoreNoteInputPlan(
  input: BuildFullScoreNoteInputPlanInput
): FullScoreNoteInputPlan {
  if (!input.session.active || !input.caret.visible) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "FULL_SCORE_INPUT_SESSION_INVALID",
          severity: "error",
          commandId: "fs-input" as never,
          message: "Full Score input session or caret is inactive",
        },
      ],
    };
  }

  const snapped = snapFullScoreInputPosition({
    measureId: input.session.measureId,
    position: input.session.position,
    grid: input.session.grid,
    timeline: input.timeline,
    meterMap: input.meterMap,
  });
  if (!snapped.ok) {
    return {
      ok: false,
      diagnostics: snapped.diagnostics.map((d) => ({
        code: d.code,
        severity: d.severity,
        commandId: "fs-input" as never,
        message: d.message,
        entityIds: d.entityId ? [d.entityId] : undefined,
      })),
    };
  }
  if (
    !fullScoreDurationFitsWithinMeasure({
      measureId: snapped.measureId,
      position: snapped.position,
      duration: input.session.duration,
      meterMap: input.meterMap,
    })
  ) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "INSERT_NOTE_MEASURE_OVERFULL",
          severity: "error",
          commandId: "fs-input" as never,
          message: "Note duration extends beyond the measure",
          entityIds: [String(snapped.measureId)],
        },
      ],
    };
  }

  const routingInput: ResolveFullScoreInputRoutingInput = {
    document: input.document,
    voiceDefinitions: input.voiceDefinitions,
    instrumentId: input.session.instrumentId,
    pitch: input.pitch,
    requestedStaffId: input.caret.staffId,
    session: input.session,
    sticky: input.sticky,
  };
  const routing = resolveFullScoreInputRouting(routingInput);
  const built = buildInsertFullScoreNotePayload({
    routing,
    instrumentId: input.session.instrumentId,
    measureId: snapped.measureId,
    position: snapped.position,
    pitch: input.pitch,
    duration: input.session.duration,
    noteId: input.noteId,
    eventKind: input.eventKind,
  });
  if (!built.ok) {
    return { ok: false, diagnostics: built.diagnostics };
  }
  return {
    ok: true,
    payload: built.payload,
    diagnostics: built.diagnostics,
  };
}

export type BuildFullScoreChordInputPlanInput = {
  session: FullScoreEditSession;
  caret: FullScoreCaretState;
  pitches: readonly FullScorePitchInput[];
  noteIds: readonly (NoteId | string)[];
  document: FullScoreInputRoutingDocument;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  sticky?: FullScoreInputStickyContext;
};

export type FullScoreChordInputPlan =
  | {
      ok: true;
      payload: InsertFullScoreChordPayloadV1;
      diagnostics: EditCommandDiagnostic[];
    }
  | {
      ok: false;
      diagnostics: EditCommandDiagnostic[];
    };

export function buildFullScoreChordInputPlan(
  input: BuildFullScoreChordInputPlanInput
): FullScoreChordInputPlan {
  if (!input.session.active || !input.caret.visible) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "FULL_SCORE_INPUT_SESSION_INVALID",
          severity: "error",
          commandId: "fs-input" as never,
          message: "Full Score input session or caret is inactive",
        },
      ],
    };
  }
  if (input.pitches.length < 2 || input.noteIds.length !== input.pitches.length) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "INSERT_CHORD_TOO_FEW_NOTES",
          severity: "error",
          commandId: "fs-input" as never,
          message: "Chord commit requires ≥2 pitches with matching note IDs",
        },
      ],
    };
  }

  const snapped = snapFullScoreInputPosition({
    measureId: input.session.measureId,
    position: input.session.position,
    grid: input.session.grid,
    timeline: input.timeline,
    meterMap: input.meterMap,
  });
  if (!snapped.ok) {
    return {
      ok: false,
      diagnostics: snapped.diagnostics.map((d) => ({
        code: d.code,
        severity: d.severity,
        commandId: "fs-input" as never,
        message: d.message,
        entityIds: d.entityId ? [d.entityId] : undefined,
      })),
    };
  }
  if (
    !fullScoreDurationFitsWithinMeasure({
      measureId: snapped.measureId,
      position: snapped.position,
      duration: input.session.duration,
      meterMap: input.meterMap,
    })
  ) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "INSERT_CHORD_MEASURE_OVERFULL",
          severity: "error",
          commandId: "fs-input" as never,
          message: "Chord duration extends beyond the measure",
          entityIds: [String(snapped.measureId)],
        },
      ],
    };
  }

  const routing = resolveFullScoreInputRouting({
    document: input.document,
    voiceDefinitions: input.voiceDefinitions,
    instrumentId: input.session.instrumentId,
    pitch: input.pitches[0]!,
    requestedStaffId: input.caret.staffId,
    session: input.session,
    sticky: input.sticky,
  });
  const built = buildInsertFullScoreChordPayload({
    routing,
    instrumentId: input.session.instrumentId,
    measureId: snapped.measureId,
    position: snapped.position,
    duration: input.session.duration,
    notes: input.pitches.map((pitch, i) => ({
      noteId: input.noteIds[i]!,
      pitch,
    })),
  });
  if (!built.ok) {
    return { ok: false, diagnostics: built.diagnostics };
  }
  return {
    ok: true,
    payload: built.payload,
    diagnostics: built.diagnostics,
  };
}

export type ApplyFullScorePostInputUiInput = {
  insertApplied: boolean;
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState;
  session: FullScoreEditSession;
  insertedNoteId?: NoteId | string;
  insertedNoteIds?: readonly (NoteId | string)[];
  insertedKind?: "note" | "rest";
  duration: FullScoreInputDuration;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  measures: readonly FullScoreMeasureCatalogEntry[];
};

export function applyFullScorePostInputUi(
  input: ApplyFullScorePostInputUiInput
): CoordinateFullScorePostInputResult {
  const insertedEntity =
    input.insertedNoteIds && input.insertedNoteIds.length >= 2
      ? {
          type: "chord" as const,
          noteIds: input.insertedNoteIds.map(String) as never,
          instrumentId: input.caret.instrumentId,
          staffId: input.caret.staffId,
          voiceId: input.session.voiceId,
          measureId: input.caret.measureId,
          systemId: input.caret.systemId,
          position: input.caret.position,
        }
      : input.insertedKind === "rest"
        ? {
            type: "rest" as const,
            eventId: `rest:${String(input.insertedNoteId ?? "")}`,
            noteId: String(input.insertedNoteId ?? "") as never,
            instrumentId: input.caret.instrumentId,
            staffId: input.caret.staffId,
            voiceId: input.session.voiceId,
            measureId: input.caret.measureId,
            systemId: input.caret.systemId,
            position: input.caret.position,
          }
        : {
            type: "note" as const,
            eventId: `note:${String(input.insertedNoteId ?? "")}`,
            noteId: String(input.insertedNoteId ?? "") as never,
            instrumentId: input.caret.instrumentId,
            staffId: input.caret.staffId,
            voiceId: input.session.voiceId,
            measureId: input.caret.measureId,
            systemId: input.caret.systemId,
            position: input.caret.position,
          };

  return coordinateFullScorePostInput({
    insertApplied: input.insertApplied,
    selection: input.selection,
    caret: input.caret,
    session: input.session,
    insertedEntity,
    duration: input.duration,
    timeline: input.timeline,
    meterMap: input.meterMap,
    measures: input.measures,
  });
}
