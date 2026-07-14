/**
 * Phase 3A.7 — Current Part pilot commands (staff move + voice assign).
 *
 * Handlers delegate to existing pure helpers. No React / Zustand access.
 */

import { moveNotesToPartStaff } from "@/lib/notation/partStaffMoveCommands";
import { assignNotesToVoiceOrdinal } from "@/lib/notation/voices/partVoiceAssignmentCommands";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type NoteId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import { createEditChangeSet } from "./changeSet";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import type { EditCommandHandler, EditCommandHandlerCapabilities } from "./handler";
import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "./historyState";
import {
  registerEditCommandHandler,
  type EditCommandRegistry,
} from "./registry";
import {
  appliedEditResult,
  noopEditResult,
  rejectedEditResult,
} from "./result";
import type { EditCommandEnvelope, EditCommandDiagnostic } from "./types";

export const MOVE_NOTES_TO_STAFF_V1 = "MOVE_NOTES_TO_STAFF_V1" as const;
export const ASSIGN_NOTES_TO_VOICE_V1 = "ASSIGN_NOTES_TO_VOICE_V1" as const;
export const CURRENT_PART_PILOT_COMMAND_VERSION = 1 as const;

export const CURRENT_PART_PILOT_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["currentPart"],
    allowedSurfaces: ["currentPart", "headless"],
    requiresActiveInstrument: true,
    headlessSafe: true,
  };

export type MoveNotesToStaffV1Payload = {
  instrumentId: InstrumentId;
  noteIds: readonly NoteId[];
  targetStaffId: StaffId;
};

export type AssignNotesToVoiceV1Payload = {
  instrumentId: InstrumentId;
  noteIds: readonly NoteId[];
  targetVoiceId: VoiceId;
};

export type MoveNotesToStaffV1Command = EditCommandEnvelope<
  typeof MOVE_NOTES_TO_STAFF_V1,
  MoveNotesToStaffV1Payload
>;

export type AssignNotesToVoiceV1Command = EditCommandEnvelope<
  typeof ASSIGN_NOTES_TO_VOICE_V1,
  AssignNotesToVoiceV1Payload
>;

const STAFF_ERROR_CODES = new Set([
  "STAFF_MOVE_UNSUPPORTED_INSTRUMENT",
  "STAFF_MOVE_NOTE_NOT_FOUND",
  "STAFF_MOVE_WRONG_INSTRUMENT",
  "STAFF_MOVE_TARGET_NOT_FOUND",
]);

const VOICE_ERROR_CODES = new Set([
  "VOICE_ASSIGNMENT_NOTE_NOT_FOUND",
  "VOICE_ASSIGNMENT_WRONG_INSTRUMENT",
  "VOICE_ASSIGNMENT_STAFF_NOT_FOUND",
  "VOICE_ASSIGNMENT_TARGET_NOT_FOUND",
  "VOICE_ASSIGNMENT_TARGET_DISABLED",
  "VOICE_ASSIGNMENT_UNSUPPORTED_INSTRUMENT",
]);

function mapHelperDiagnostic(
  commandId: MoveNotesToStaffV1Command["id"] | AssignNotesToVoiceV1Command["id"],
  code: string,
  message: string,
  noteId?: string,
  severity: EditCommandDiagnostic["severity"] = "error"
): EditCommandDiagnostic {
  return {
    code,
    severity,
    commandId,
    message,
    entityIds: noteId ? [noteId] : undefined,
  };
}

function withUpdatedFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  return {
    ...state,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(
      toNotationHistorySnapshot(state)
    ),
  };
}

function validatePilotPayloadBasics(
  command: Readonly<MoveNotesToStaffV1Command | AssignNotesToVoiceV1Command>,
  context: { scoreDocument?: unknown; voiceDefinitions?: unknown },
  options: { requireVoiceDefinitions: boolean }
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const payload = command.payload;

  if (!payload || typeof payload !== "object") {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
      severity: "error",
      commandId: command.id,
      message: "Missing command payload",
    });
    return diagnostics;
  }

  if (!payload.instrumentId) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
      severity: "error",
      commandId: command.id,
      message: "instrumentId is required",
    });
  }

  if (!Array.isArray(payload.noteIds) || payload.noteIds.length === 0) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
      severity: "error",
      commandId: command.id,
      message: "noteIds must be a non-empty array",
    });
  }

  if (!context.scoreDocument) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
      severity: "error",
      commandId: command.id,
      message: "scoreDocument is required on edit context for Current Part pilots",
    });
  }

  if (options.requireVoiceDefinitions && !context.voiceDefinitions) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
      severity: "error",
      commandId: command.id,
      message: "voiceDefinitions are required on edit context for voice assignment",
    });
  }

  return diagnostics;
}

export const moveNotesToStaffV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  MoveNotesToStaffV1Command
> = {
  type: MOVE_NOTES_TO_STAFF_V1,
  version: CURRENT_PART_PILOT_COMMAND_VERSION,
  capabilities: CURRENT_PART_PILOT_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const diagnostics = validatePilotPayloadBasics(command, context, {
      requireVoiceDefinitions: false,
    });
    const targetStaffId = command.payload?.targetStaffId;
    if (!targetStaffId) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
        severity: "error",
        commandId: command.id,
        message: "targetStaffId is required",
      });
    }
    void state;
    return diagnostics;
  },

  execute(state, command, context) {
    const scoreDocument = context.scoreDocument;
    if (!scoreDocument) {
      return rejectedEditResult(state, [
        {
          code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
          severity: "error",
          commandId: command.id,
          message: "scoreDocument is required",
        },
      ]);
    }

    const instrumentId = String(command.payload.instrumentId);
    const targetStaffId = asStaffId(String(command.payload.targetStaffId));
    const noteIds = command.payload.noteIds.map((id) => String(id));

    const moved = moveNotesToPartStaff({
      noteIds,
      instrumentId,
      targetStaffId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      document: scoreDocument,
    });

    const diagnostics = moved.diagnostics.map((d) =>
      mapHelperDiagnostic(
        command.id,
        d.code,
        d.message,
        d.noteId,
        STAFF_ERROR_CODES.has(d.code) ? "error" : "info"
      )
    );

    if (!moved.changed) {
      const hasHardError = moved.diagnostics.some((d) =>
        STAFF_ERROR_CODES.has(d.code)
      );
      if (hasHardError) {
        return rejectedEditResult(state, diagnostics);
      }
      return noopEditResult(state, diagnostics);
    }

    const nextBase: CommandBusHistoryState = {
      ...state,
      tracks: moved.tracks,
      noteRouting: moved.noteRouting,
      // Voice routing and other slices preserved untouched.
    };
    const next = withUpdatedFingerprint(nextBase);

    const priorStaffIds = moved.movedNoteIds
      .map((id) => state.noteRouting.assignments[id]?.staffId)
      .filter((id): id is StaffId => Boolean(id));

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds: moved.movedNoteIds.map((id) => asNoteId(id)),
        instrumentIds: [asInstrumentId(instrumentId)],
        staffIds: [targetStaffId, ...priorStaffIds],
      }),
      diagnostics
    );
  },
};

export const assignNotesToVoiceV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AssignNotesToVoiceV1Command
> = {
  type: ASSIGN_NOTES_TO_VOICE_V1,
  version: CURRENT_PART_PILOT_COMMAND_VERSION,
  capabilities: CURRENT_PART_PILOT_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const diagnostics = validatePilotPayloadBasics(command, context, {
      requireVoiceDefinitions: true,
    });
    if (!command.payload?.targetVoiceId) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
        severity: "error",
        commandId: command.id,
        message: "targetVoiceId is required",
      });
    }
    void state;
    return diagnostics;
  },

  execute(state, command, context) {
    const scoreDocument = context.scoreDocument;
    const voiceDefinitions = context.voiceDefinitions;
    if (!scoreDocument || !voiceDefinitions) {
      return rejectedEditResult(state, [
        {
          code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
          severity: "error",
          commandId: command.id,
          message: "scoreDocument and voiceDefinitions are required",
        },
      ]);
    }

    const targetVoiceId = asVoiceId(String(command.payload.targetVoiceId));
    const target = voiceDefinitions.find(
      (voice) => String(voice.id) === String(targetVoiceId)
    );
    if (!target) {
      return rejectedEditResult(state, [
        {
          code: "VOICE_ASSIGNMENT_TARGET_NOT_FOUND",
          severity: "error",
          commandId: command.id,
          message: `Target voice ${String(targetVoiceId)} is not in the part catalog`,
          entityIds: [String(targetVoiceId)],
        },
      ]);
    }
    if (!target.enabled) {
      return rejectedEditResult(state, [
        {
          code: "VOICE_ASSIGNMENT_TARGET_DISABLED",
          severity: "error",
          commandId: command.id,
          message: `Target voice ${String(targetVoiceId)} is disabled`,
          entityIds: [String(targetVoiceId)],
        },
      ]);
    }

    // Prefer Current Part legacy/active instrument id for note ownership checks.
    const instrumentId = String(
      context.activeInstrumentId ?? command.payload.instrumentId
    );
    const noteIds = command.payload.noteIds.map((id) => String(id));

    // Resolve VoiceId → ordinal on the target's home staff semantics via the
    // existing Current Part ordinal helper (no algorithm duplication).
    const assigned = assignNotesToVoiceOrdinal({
      noteIds,
      targetOrdinal: target.ordinal,
      instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions,
      document: scoreDocument,
    });

    const diagnostics = assigned.diagnostics.map((d) =>
      mapHelperDiagnostic(
        command.id,
        d.code,
        d.message,
        d.noteId,
        VOICE_ERROR_CODES.has(d.code) ? "error" : "info"
      )
    );

    if (!assigned.changed) {
      const hasHardError = assigned.diagnostics.some((d) =>
        VOICE_ERROR_CODES.has(d.code)
      );
      if (hasHardError) {
        return rejectedEditResult(state, diagnostics);
      }
      return noopEditResult(state, diagnostics);
    }

    const nextBase: CommandBusHistoryState = {
      ...state,
      // Physical staff / tracks unchanged during voice assignment.
      voiceRouting: assigned.voiceRouting,
    };
    const next = withUpdatedFingerprint(nextBase);

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds: assigned.changedNoteIds,
        instrumentIds: [asInstrumentId(instrumentId)],
      }),
      diagnostics
    );
  },
};

export function registerCurrentPartPilotHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  for (const result of [
    registerEditCommandHandler(registry, moveNotesToStaffV1Handler),
    registerEditCommandHandler(registry, assignNotesToVoiceV1Handler),
  ]) {
    if (!result.ok) {
      throw new Error(result.diagnostic.message ?? result.diagnostic.code);
    }
  }
}
