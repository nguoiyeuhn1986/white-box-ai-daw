/**
 * Phase 5.8 — Compile projection plan into canonical child command envelopes.
 *
 * Minting uses EditingIdFactory only, in stable localId order.
 */

import {
  ADD_ARTICULATION_V1,
  ADD_DYNAMIC_V1,
  FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  type AddArticulationPayloadV1,
  type AddDynamicPayloadV1,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import {
  ADD_EXPRESSION_TEXT_V1,
  CREATE_HAIRPIN_V1,
  FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import {
  FULL_SCORE_INSERT_COMMAND_VERSION,
  INSERT_FULL_SCORE_NOTE_V1,
  type InsertFullScoreNotePayloadV1,
} from "@/lib/editing/commandBus/fullScoreInsertCommands";
import {
  INSERT_FULL_SCORE_CHORD_V1,
  type InsertFullScoreChordPayloadV1,
} from "@/lib/editing/commandBus/fullScoreChordCommands";
import {
  createEditCommandEnvelope,
  type EditingIdFactory,
  type EditCommandEnvelope,
  type EditCommandSource,
} from "@/lib/editing/commandBus";
import { asEditCommandId } from "@/lib/editing/commandBus/ids";
import { asNoteId, type NoteId } from "@/types/orchestralScore";
import type { GenerationLocalId } from "./types";
import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import {
  canonicalPitchToFullScorePitchInput,
  rationalToFullScoreInputDuration,
} from "./rationalToInputDuration";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  type GenerationDiagnostic,
} from "./diagnostics";
import type { ProposedGeneratedNote } from "./projectionTypes";

export type CompileGenerationApplyResult = {
  ok: boolean;
  diagnostics: readonly GenerationDiagnostic[];
  canonicalIdMap: Readonly<Record<GenerationLocalId, string>>;
  commands: readonly EditCommandEnvelope<string, unknown>[];
  /** localIds for mark commands in the same order as mark entries in `commands`. */
  markCommandLocalIds: readonly GenerationLocalId[];
};

function noteGroupKey(n: ProposedGeneratedNote): string {
  const p = n.position;
  const d = n.duration;
  return [
    String(n.instrumentId),
    String(n.staffId),
    String(n.voiceId),
    String(n.measureId),
    `${p.numerator}/${p.denominator}`,
    `${d.numerator}/${d.denominator}`,
  ].join("|");
}

/**
 * Mint canonical NoteIds then build INSERT + mark commands.
 * Call only after successful preflight.
 */
export function compileGenerationApplyCommands(args: {
  plan: ApplyableFullScoreGenerationPlan;
  idFactory: EditingIdFactory;
  source?: EditCommandSource;
}): CompileGenerationApplyResult {
  const diagnostics: GenerationDiagnostic[] = [];
  const source = args.source ?? "system";
  const notes = [...args.plan.projection.notes].sort((a, b) =>
    String(a.localId).localeCompare(String(b.localId))
  );

  const canonicalIdMap: Record<string, string> = {};
  for (const note of notes) {
    const noteId = asNoteId(`note-${String(args.idFactory.nextCommandId())}`);
    canonicalIdMap[String(note.localId)] = String(noteId);
  }

  const commands: EditCommandEnvelope<string, unknown>[] = [];
  const markCommandLocalIds: GenerationLocalId[] = [];
  let cmdSeq = 0;
  const nextCmdId = () =>
    asEditCommandId(`gen-child-${String(cmdSeq++).padStart(4, "0")}`);

  // Group chord candidates
  const groups = new Map<string, ProposedGeneratedNote[]>();
  for (const note of notes) {
    const key = noteGroupKey(note);
    const list = groups.get(key) ?? [];
    list.push(note);
    groups.set(key, list);
  }

  const groupKeys = [...groups.keys()].sort((a, b) => a.localeCompare(b));
  for (const key of groupKeys) {
    const group = groups.get(key)!;
    group.sort((a, b) => String(a.localId).localeCompare(String(b.localId)));
    const head = group[0]!;
    const duration = rationalToFullScoreInputDuration(head.duration);
    if (!duration) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_DURATION_UNSUPPORTED,
          "error",
          "Unsupported duration during compile",
          [String(head.localId)]
        )
      );
      continue;
    }

    if (group.length === 1) {
      const pitch = canonicalPitchToFullScorePitchInput(head.pitch);
      if (!pitch) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PREFLIGHT_FAILED,
            "error",
            "Unsupported pitch alter during compile",
            [String(head.localId)]
          )
        );
        continue;
      }
      const payload: InsertFullScoreNotePayloadV1 = {
        instrumentId: head.instrumentId,
        staffId: head.staffId,
        measureId: head.measureId,
        position: head.position,
        voiceId: head.voiceId,
        pitch,
        duration,
        noteId: asNoteId(canonicalIdMap[String(head.localId)]!),
      };
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: INSERT_FULL_SCORE_NOTE_V1,
          version: FULL_SCORE_INSERT_COMMAND_VERSION,
          source,
          payload,
        })
      );
    } else {
      const chordNotes: InsertFullScoreChordPayloadV1["notes"] = [];
      let ok = true;
      for (const n of group) {
        const pitch = canonicalPitchToFullScorePitchInput(n.pitch);
        if (!pitch) {
          ok = false;
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PREFLIGHT_FAILED,
              "error",
              "Unsupported pitch alter during chord compile",
              [String(n.localId)]
            )
          );
          break;
        }
        chordNotes.push({
          noteId: asNoteId(canonicalIdMap[String(n.localId)]!),
          pitch,
          staffId: n.staffId,
          voiceId: n.voiceId,
        });
      }
      if (!ok) continue;
      const payload: InsertFullScoreChordPayloadV1 = {
        instrumentId: head.instrumentId,
        defaultStaffId: head.staffId,
        defaultVoiceId: head.voiceId,
        measureId: head.measureId,
        position: head.position,
        duration,
        notes: chordNotes,
      };
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: INSERT_FULL_SCORE_CHORD_V1,
          version: FULL_SCORE_INSERT_COMMAND_VERSION,
          source,
          payload,
        })
      );
    }
  }

  // Marks
  const marks = [...args.plan.projection.marks].sort((a, b) =>
    String(a.localId).localeCompare(String(b.localId))
  );

  for (const mark of marks) {
    if (mark.mark === "articulation") {
      const noteIds: NoteId[] = [];
      for (const t of mark.targetLocalIds) {
        const id = canonicalIdMap[String(t)];
        if (!id) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_ID_MAP_INCOMPLETE,
              "error",
              "Missing canonical id for articulation target",
              [String(t)]
            )
          );
          continue;
        }
        noteIds.push(asNoteId(id));
      }
      if (noteIds.length === 0) continue;
      const targetNote = args.plan.projection.notes.find(
        (n) => String(n.localId) === String(mark.targetLocalIds[0])
      );
      if (!targetNote) continue;
      const payload: AddArticulationPayloadV1 = {
        noteIds,
        instrumentId: targetNote.instrumentId,
        kind: mark.kind,
      };
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: ADD_ARTICULATION_V1,
          version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
          source,
          payload,
        })
      );
      markCommandLocalIds.push(mark.localId);
    } else if (mark.mark === "dynamic") {
      const payload: AddDynamicPayloadV1 = {
        kind: mark.kind,
        caret: {
          instrumentId: mark.instrumentId,
          staffId: mark.staffId,
          measureId: mark.measureId,
          position: mark.position,
        },
      };
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: ADD_DYNAMIC_V1,
          version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
          source,
          payload,
        })
      );
      markCommandLocalIds.push(mark.localId);
    } else if (mark.mark === "hairpin") {
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: CREATE_HAIRPIN_V1,
          version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
          source,
          payload: {
            kind: mark.kind,
            start: {
              instrumentId: mark.instrumentId,
              staffId: mark.staffId,
              measureId: mark.start.measureId,
              position: mark.start.position,
            },
            end: {
              instrumentId: mark.instrumentId,
              staffId: mark.staffId,
              measureId: mark.end.measureId,
              position: mark.end.position,
            },
          },
        })
      );
      markCommandLocalIds.push(mark.localId);
    } else if (mark.mark === "expressionText") {
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: ADD_EXPRESSION_TEXT_V1,
          version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
          source,
          payload: {
            text: mark.text,
            category: mark.category,
            caret: {
              instrumentId: mark.instrumentId,
              staffId: mark.staffId,
              measureId: mark.measureId,
              position: mark.position,
            },
          },
        })
      );
      markCommandLocalIds.push(mark.localId);
    } else if (mark.mark === "sectionMode") {
      // Section-mode spans require topology handlers; compile as expression fallback
      // when lane-less — explicit CREATE_SECTION_MODE_SPAN is preferred when staff known.
      const staffId =
        args.plan.projection.notes.find(
          (n) => String(n.assignmentId) === String(mark.assignmentId)
        )?.staffId ??
        args.plan.projection.notes[0]?.staffId;
      if (!staffId) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PREFLIGHT_FAILED,
            "error",
            "Cannot resolve staff for section-mode span",
            [String(mark.localId)]
          )
        );
        continue;
      }
      // Use expression text for section label when topology not wired in child pass;
      // section CREATE is emitted when possible via topology command type string.
      commands.push(
        createEditCommandEnvelope({
          id: nextCmdId(),
          type: "CREATE_SECTION_MODE_SPAN_V1",
          version: 1,
          source,
          payload: {
            instrumentId: mark.instrumentId,
            staffIds: [staffId],
            start: {
              measureId: mark.start.measureId,
              position: mark.start.position,
            },
            end: {
              measureId: mark.end.measureId,
              position: mark.end.position,
            },
            mode: mark.mode === "unison" ? "unison" : mark.mode,
            assignment: mark.laneIds
              ? {
                  lanes: mark.laneIds.map((laneId) => ({ laneId })),
                }
              : undefined,
          },
        })
      );
      markCommandLocalIds.push(mark.localId);
    }
  }

  const frozenMap = Object.freeze({ ...canonicalIdMap }) as Readonly<
    Record<GenerationLocalId, string>
  >;

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
    canonicalIdMap: frozenMap,
    commands: Object.freeze(commands),
    markCommandLocalIds: Object.freeze(markCommandLocalIds),
  };
}
