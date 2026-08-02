/**
 * Phase 3C.4 — Build insert command payloads from resolved routing.
 *
 * Session / sticky / caret objects never enter the payload — only explicit IDs.
 * Handlers must not re-run routing heuristics for redo / deterministic replay.
 */

import type {
  InsertFullScoreChordNoteV1,
  InsertFullScoreChordPayloadV1,
} from "@/lib/editing/commandBus/fullScoreChordCommands";
import type { InsertFullScoreNotePayloadV1 } from "@/lib/editing/commandBus/fullScoreInsertCommands";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { FullScoreInputDuration, FullScorePitchInput } from "./types";
import {
  resolveFullScoreInputRouting,
  type FullScoreInputRoutingResult,
  type ResolveFullScoreInputRoutingInput,
} from "./resolveInputRouting";

export type BuildInsertFullScoreNotePayloadInput = {
  routing: FullScoreInputRoutingResult;
  instrumentId: InstrumentId | string;
  measureId: MeasureId | string;
  position: Rational;
  pitch: FullScorePitchInput;
  duration: FullScoreInputDuration;
  noteId: NoteId | string;
  eventKind?: "note" | "rest";
};

export type BuildInsertFullScoreNotePayloadResult =
  | {
      ok: true;
      payload: InsertFullScoreNotePayloadV1;
      routing: Extract<FullScoreInputRoutingResult, { status: "resolved" }>;
      diagnostics: EditCommandDiagnostic[];
    }
  | {
      ok: false;
      payload?: undefined;
      routing: FullScoreInputRoutingResult;
      diagnostics: EditCommandDiagnostic[];
    };

/**
 * Map a resolved routing result → INSERT_FULL_SCORE_NOTE_V1 payload.
 * Rejects when routing failed; never embeds session objects.
 */
export function buildInsertFullScoreNotePayload(
  input: BuildInsertFullScoreNotePayloadInput
): BuildInsertFullScoreNotePayloadResult {
  const { routing } = input;
  if (routing.status !== "resolved") {
    return {
      ok: false,
      routing,
      diagnostics: routing.diagnostics,
    };
  }

  const payload: InsertFullScoreNotePayloadV1 = {
    instrumentId: asInstrumentId(String(input.instrumentId)),
    staffId: routing.staffId,
    measureId: asMeasureId(String(input.measureId)),
    position: {
      numerator: input.position.numerator,
      denominator: input.position.denominator,
    },
    voiceId: routing.voiceId,
    pitch: { ...input.pitch },
    duration: { base: input.duration.base, dots: input.duration.dots },
    noteId: asNoteId(String(input.noteId)),
    ...(input.eventKind ? { eventKind: input.eventKind } : {}),
  };

  return {
    ok: true,
    payload,
    routing,
    diagnostics: routing.diagnostics,
  };
}

/**
 * Resolve routing then build a note payload in one step (command construction).
 */
export function resolveAndBuildInsertFullScoreNotePayload(
  routingInput: ResolveFullScoreInputRoutingInput,
  rest: Omit<BuildInsertFullScoreNotePayloadInput, "routing">
): BuildInsertFullScoreNotePayloadResult {
  const routing = resolveFullScoreInputRouting(routingInput);
  return buildInsertFullScoreNotePayload({ ...rest, routing });
}

export type BuildInsertFullScoreChordMemberInput = {
  noteId: NoteId | string;
  pitch: FullScorePitchInput;
  /** Optional explicit per-note staff (already resolved). */
  staffId?: StaffId | string;
  /** Optional explicit per-note voice (already resolved). */
  voiceId?: VoiceId | string;
};

export type BuildInsertFullScoreChordPayloadInput = {
  routing: FullScoreInputRoutingResult;
  instrumentId: InstrumentId | string;
  measureId: MeasureId | string;
  position: Rational;
  duration: FullScoreInputDuration;
  notes: readonly BuildInsertFullScoreChordMemberInput[];
};

export type BuildInsertFullScoreChordPayloadResult =
  | {
      ok: true;
      payload: InsertFullScoreChordPayloadV1;
      routing: Extract<FullScoreInputRoutingResult, { status: "resolved" }>;
      diagnostics: EditCommandDiagnostic[];
    }
  | {
      ok: false;
      payload?: undefined;
      routing: FullScoreInputRoutingResult;
      diagnostics: EditCommandDiagnostic[];
    };

/**
 * Map resolved default routing → INSERT_FULL_SCORE_CHORD_V1 payload.
 * Per-note staff/voice overrides stay explicit when provided; otherwise omitted
 * so the handler applies defaultStaffId / defaultVoiceId.
 */
export function buildInsertFullScoreChordPayload(
  input: BuildInsertFullScoreChordPayloadInput
): BuildInsertFullScoreChordPayloadResult {
  const { routing } = input;
  if (routing.status !== "resolved") {
    return {
      ok: false,
      routing,
      diagnostics: routing.diagnostics,
    };
  }

  const notes: InsertFullScoreChordNoteV1[] = input.notes.map((member) => {
    const note: InsertFullScoreChordNoteV1 = {
      noteId: asNoteId(String(member.noteId)),
      pitch: { ...member.pitch },
    };
    if (member.staffId != null && String(member.staffId).length > 0) {
      note.staffId = asStaffId(String(member.staffId));
    }
    if (member.voiceId != null && String(member.voiceId).length > 0) {
      note.voiceId = asVoiceId(String(member.voiceId));
    }
    return note;
  });

  const payload: InsertFullScoreChordPayloadV1 = {
    instrumentId: asInstrumentId(String(input.instrumentId)),
    defaultStaffId: routing.staffId,
    defaultVoiceId: routing.voiceId,
    measureId: asMeasureId(String(input.measureId)),
    position: {
      numerator: input.position.numerator,
      denominator: input.position.denominator,
    },
    duration: { base: input.duration.base, dots: input.duration.dots },
    notes,
  };

  return {
    ok: true,
    payload,
    routing,
    diagnostics: routing.diagnostics,
  };
}

export function resolveAndBuildInsertFullScoreChordPayload(
  routingInput: ResolveFullScoreInputRoutingInput,
  rest: Omit<BuildInsertFullScoreChordPayloadInput, "routing">
): BuildInsertFullScoreChordPayloadResult {
  const routing = resolveFullScoreInputRouting(routingInput);
  return buildInsertFullScoreChordPayload({ ...rest, routing });
}
