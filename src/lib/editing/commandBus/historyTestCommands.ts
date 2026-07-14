/**
 * Phase 3A.4 — Foundation handlers operating on CommandBusHistoryState.
 *
 * Test/infrastructure only — not product Current Part commands.
 */

import { asInstrumentId, asNoteId, asStaffId, asVoiceId } from "@/types/orchestralScore";
import { createNote } from "@/types/music";
import type { ArticulationAttachment, ArticulationId } from "@/types/expressiveMarks";
import { createEditChangeSet } from "./changeSet";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import {
  FOUNDATION_TEST_HANDLER_CAPABILITIES,
  type EditCommandHandler,
} from "./handler";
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
import type { EditCommandEnvelope } from "./types";

export const HISTORY_NOOP_TYPE = "HISTORY_TEST_NOOP" as const;
export const HISTORY_REJECT_TYPE = "HISTORY_TEST_REJECT" as const;
export const HISTORY_APPLY_TYPE = "HISTORY_TEST_APPLY" as const;
export const HISTORY_COMMAND_VERSION = 1 as const;

/** Side-effect counter for proving Redo does not re-run heuristics. */
export const historyHeuristicCounters = {
  applyExecuteCount: 0,
  reset() {
    this.applyExecuteCount = 0;
  },
};

export type HistoryNoopCommand = EditCommandEnvelope<
  typeof HISTORY_NOOP_TYPE,
  Record<string, never>
>;

export type HistoryRejectCommand = EditCommandEnvelope<
  typeof HISTORY_REJECT_TYPE,
  { reason?: string }
>;

export type HistoryApplyCommand = EditCommandEnvelope<
  typeof HISTORY_APPLY_TYPE,
  {
    noteId: string;
    staffId?: string;
    voiceId?: string;
    label?: string;
  }
>;

export const historyNoopHandler: EditCommandHandler<
  CommandBusHistoryState,
  HistoryNoopCommand
> = {
  type: HISTORY_NOOP_TYPE,
  version: HISTORY_COMMAND_VERSION,
  capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
  validate() {
    return [];
  },
  execute(state) {
    return noopEditResult(state);
  },
};

export const historyRejectHandler: EditCommandHandler<
  CommandBusHistoryState,
  HistoryRejectCommand
> = {
  type: HISTORY_REJECT_TYPE,
  version: HISTORY_COMMAND_VERSION,
  capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
  validate(_state, command) {
    return [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
        severity: "error",
        commandId: command.id,
        message: command.payload.reason ?? "HISTORY_TEST_REJECT",
      },
    ];
  },
  execute(state, command) {
    return rejectedEditResult(state, [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
        severity: "error",
        commandId: command.id,
        message: "should not execute",
      },
    ]);
  },
};

export const historyApplyHandler: EditCommandHandler<
  CommandBusHistoryState,
  HistoryApplyCommand
> = {
  type: HISTORY_APPLY_TYPE,
  version: HISTORY_COMMAND_VERSION,
  capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
  validate() {
    return [];
  },
  execute(state, command) {
    historyHeuristicCounters.applyExecuteCount += 1;

    const noteId = asNoteId(command.payload.noteId);
    const staffId = asStaffId(command.payload.staffId ?? "staff-upper");
    const voiceId = asVoiceId(command.payload.voiceId ?? "voice-1");
    const label = command.payload.label ?? command.payload.noteId;
    const articulationId = `art-${label}` as ArticulationId;

    const note = createNote({
      id: noteId,
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
      writtenDuration: "q",
      dotted: false,
      dynamic: "mf",
      accent: false,
    });

    const tracks = {
      ...state.tracks,
      strings: [...state.tracks.strings, note],
    };

    const noteRouting = {
      ...state.noteRouting,
      assignments: {
        ...state.noteRouting.assignments,
        [noteId]: {
          noteId,
          staffId,
          origin: "explicit" as const,
        },
      },
      contentFingerprint: `fp-${label}`,
    };

    const voiceRouting = {
      assignments: {
        ...(state.voiceRouting?.assignments ?? {}),
        [noteId]: {
          noteId,
          voiceId,
          origin: "explicit" as const,
        },
      },
    };

    const articulation: ArticulationAttachment = {
      mark: "articulation",
      id: articulationId,
      instrumentId: asInstrumentId("piano"),
      voiceId,
      target: { type: "note", noteId },
      kind: "staccato",
      placement: "auto",
      origin: "explicit",
    };

    const expressiveMarks = {
      articulations: {
        ...(state.expressiveMarks?.articulations ?? {}),
        [articulationId]: articulation,
      },
      dynamics: { ...(state.expressiveMarks?.dynamics ?? {}) },
      hairpins: { ...(state.expressiveMarks?.hairpins ?? {}) },
      expressionTexts: { ...(state.expressiveMarks?.expressionTexts ?? {}) },
    };

    const nextBase: CommandBusHistoryState = {
      ...state,
      tracks,
      noteRouting,
      voiceRouting,
      expressiveMarks,
    };

    const next: CommandBusHistoryState = {
      ...nextBase,
      engravingMetaFingerprint: computeEngravingMetaFingerprint(
        toNotationHistorySnapshot(nextBase)
      ),
    };

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds: [noteId],
        staffIds: [staffId],
        engravingMarkIds: [articulationId],
      })
    );
  },
};

export function registerHistoryTestHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  for (const result of [
    registerEditCommandHandler(registry, historyNoopHandler),
    registerEditCommandHandler(registry, historyRejectHandler),
    registerEditCommandHandler(registry, historyApplyHandler),
  ]) {
    if (!result.ok) {
      throw new Error(result.diagnostic.message ?? result.diagnostic.code);
    }
  }
}
