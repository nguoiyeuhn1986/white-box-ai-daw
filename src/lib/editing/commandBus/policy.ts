/**
 * Phase 3A.5 — Command validation, permissions, and surface policies.
 *
 * Pure deterministic checks run before handler validate/execute.
 * Full Score remains read-only. MIDI/AI sources are disabled until later phases.
 */

import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import { asEditCommandId } from "./ids";
import type { EditCommandHandlerCapabilities } from "./handler";
import type {
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandSource,
} from "./types";
import { EDIT_COMMAND_SOURCES } from "./types";
import { SCORE_EVENT_COMMAND_TYPES } from "@/lib/scoreEventEditing/commands";
import { ENGRAVING_COMMAND_TYPES } from "@/lib/engravingLayoutEditing/commands";

export type EditPolicyDecision = {
  allowed: boolean;
  diagnostics: EditCommandDiagnostic[];
};

export type EditCommandScopeClaim = {
  projectId?: string;
  instrumentId?: string;
  /** Multi-instrument paste / transaction scope (Phase 3E.4). */
  instrumentIds?: readonly string[];
  noteIds?: readonly string[];
  staffIds?: readonly string[];
  voiceIds?: readonly string[];
  measureIds?: readonly string[];
  entityIds?: readonly string[];
};

/** Optional scoped fields recognized on command payloads. */
export type EditScopedPayload = {
  projectId?: string;
  instrumentId?: string;
  noteId?: string;
  noteIds?: readonly string[];
  staffId?: string;
  staffIds?: readonly string[];
  voiceId?: string;
  voiceIds?: readonly string[];
  measureId?: string;
  measureIds?: readonly string[];
  entityIds?: readonly string[];
};

export type EditCommandContextWithScope = EditCommandContext & {
  /** Known-valid entities for the current surface/session, when available. */
  availableScope?: EditCommandScopeClaim;
};

const FALLBACK_COMMAND_ID = asEditCommandId("edit-command-policy");

/** Sources disabled until a later phase (recognized but not executable). */
export const DISABLED_EDIT_COMMAND_SOURCES: readonly EditCommandSource[] = [
  "midi",
  "ai",
];

function decision(
  diagnostics: EditCommandDiagnostic[]
): EditPolicyDecision {
  const errors = diagnostics.filter((d) => d.severity === "error");
  return {
    allowed: errors.length === 0,
    diagnostics,
  };
}

function commandIdOf(
  command: Readonly<EditCommandEnvelope<string, unknown>>
) {
  return typeof command.id === "string" && command.id.length > 0
    ? command.id
    : FALLBACK_COMMAND_ID;
}

function asScopedPayload(payload: unknown): EditScopedPayload {
  if (!payload || typeof payload !== "object") return {};
  return payload as EditScopedPayload;
}

function collectIds(
  single: string | undefined,
  many: readonly string[] | undefined
): string[] {
  const out: string[] = [];
  if (typeof single === "string" && single.length > 0) out.push(single);
  if (many) {
    for (const id of many) {
      if (typeof id === "string" && id.length > 0) out.push(id);
    }
  }
  return out;
}

function scopeIncludes(
  available: readonly string[] | undefined,
  claimed: readonly string[]
): boolean {
  if (claimed.length === 0) return true;
  if (!available || available.length === 0) return false;
  const set = new Set(available);
  return claimed.every((id) => set.has(id));
}

/**
 * Structural envelope validation (type + version).
 */
export function validateCommandEnvelope(
  command: Readonly<EditCommandEnvelope<string, unknown>>
): EditPolicyDecision {
  const commandId = commandIdOf(command);
  const diagnostics: EditCommandDiagnostic[] = [];

  if (typeof command.type !== "string" || command.type.trim().length === 0) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_TYPE_MISSING,
      severity: "error",
      commandId,
      message: "Command type is required",
    });
  }

  if (
    typeof command.version !== "number" ||
    !Number.isInteger(command.version) ||
    command.version < 1
  ) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VERSION_INVALID,
      severity: "error",
      commandId,
      message: "Command version must be an integer >= 1",
    });
  }

  if (
    typeof command.source !== "string" ||
    !(EDIT_COMMAND_SOURCES as readonly string[]).includes(command.source)
  ) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_NOT_ALLOWED,
      severity: "error",
      commandId,
      message: "Command source is missing or unknown",
    });
  }

  return decision(diagnostics);
}

/**
 * Global + handler source policy.
 * MIDI/AI are disabled until a later phase.
 */
export function validateCommandSource(
  command: Readonly<EditCommandEnvelope<string, unknown>>,
  capabilities: EditCommandHandlerCapabilities
): EditPolicyDecision {
  const commandId = commandIdOf(command);
  const diagnostics: EditCommandDiagnostic[] = [];

  if (
    (DISABLED_EDIT_COMMAND_SOURCES as readonly string[]).includes(
      command.source
    )
  ) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_DISABLED,
      severity: "error",
      commandId,
      message: `Command source "${command.source}" is disabled until a later phase`,
      entityIds: [command.source],
    });
    return decision(diagnostics);
  }

  if (!capabilities.allowedSources.includes(command.source)) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_NOT_ALLOWED,
      severity: "error",
      commandId,
      message: `Handler does not allow source "${command.source}"`,
      entityIds: [command.source],
    });
  }

  return decision(diagnostics);
}

/**
 * Phase 3D.7 note-edit (8) + Phase 3E.9 clipboard/range (6) + Phase 3F.9 structural (6)
 * + Phase 3G.2 tie/slur (6).
 * Membership is exact string match only — never inferred by prefix.
 * All other Full Score mutations remain EDIT_SURFACE_READ_ONLY.
 */
export const FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST = Object.freeze([
  "INSERT_FULL_SCORE_NOTE_V1",
  "INSERT_FULL_SCORE_CHORD_V1",
  "DELETE_FULL_SCORE_NOTES_V1",
  "REPITCH_FULL_SCORE_NOTES_V1",
  "SET_FULL_SCORE_NOTE_DURATION_V1",
  "MOVE_FULL_SCORE_NOTES_IN_TIME_V1",
  "REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1",
  "REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1",
] as const);

/** Phase 3E.9 — Clipboard / range orchestration command types. */
export const FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST = Object.freeze([
  "COPY_SELECTION_V1",
  "CUT_SELECTION_V1",
  "PASTE_CLIPBOARD_V1",
  "DELETE_RANGE_V1",
  "DUPLICATE_RANGE_V1",
  "TRANSPOSE_RANGE_V1",
] as const);

/** Phase 3F.9 — Structural measure command types (exact names). */
export const FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST = Object.freeze([
  "INSERT_MEASURE_V1",
  "DELETE_MEASURE_V1",
  "DUPLICATE_MEASURE_V1",
  "SPLIT_MEASURE_V1",
  "JOIN_MEASURES_V1",
  "INSERT_MEASURE_RANGE_V1",
  "DELETE_MEASURE_RANGE_V1",
] as const);

/** Phase 3G.2 — Tie/slur relation command types (exact names). */
export const FULL_SCORE_RELATION_SURFACE_ALLOWLIST = Object.freeze([
  "CREATE_TIE_V1",
  "REMOVE_TIE_V1",
  "SET_TIE_PLACEMENT_V1",
  "CREATE_SLUR_V1",
  "REMOVE_SLUR_V1",
  "SET_SLUR_PLACEMENT_V1",
] as const);

/** Phase 3G.3 — Tuplet/beam command types (exact names). */
export const FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST = Object.freeze([
  "CREATE_TUPLET_V1",
  "UPDATE_TUPLET_V1",
  "REMOVE_TUPLET_V1",
  "CREATE_BEAM_GROUP_V1",
  "BREAK_BEAM_V1",
  "REMOVE_BEAM_OVERRIDE_V1",
  "RESTORE_AUTOMATIC_BEAMING_V1",
  "CREATE_CROSS_STAFF_BEAM_V1",
  "REMOVE_CROSS_STAFF_BEAM_V1",
] as const);

/** Phase 3G.4 — Articulation/dynamic command types (exact names). */
export const FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST = Object.freeze([
  "ADD_ARTICULATION_V1",
  "REMOVE_ARTICULATION_V1",
  "SET_ARTICULATION_KIND_V1",
  "SET_ARTICULATION_PLACEMENT_V1",
  "ADD_DYNAMIC_V1",
  "REPLACE_DYNAMIC_V1",
  "REMOVE_DYNAMIC_V1",
  "SET_DYNAMIC_KIND_V1",
  "SET_DYNAMIC_PLACEMENT_V1",
] as const);

/** Phase 3G.5 — Hairpin / expression-text command types (exact names). */
export const FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST = Object.freeze([
  "CREATE_HAIRPIN_V1",
  "REMOVE_HAIRPIN_V1",
  "SET_HAIRPIN_KIND_V1",
  "SET_HAIRPIN_PLACEMENT_V1",
  "UPDATE_HAIRPIN_RANGE_V1",
  "ADD_EXPRESSION_TEXT_V1",
  "UPDATE_EXPRESSION_TEXT_V1",
  "REMOVE_EXPRESSION_TEXT_V1",
  "SET_EXPRESSION_CATEGORY_V1",
  "SET_EXPRESSION_PLACEMENT_V1",
  "SET_EXPRESSION_STYLE_V1",
] as const);

/** Phase 3G.6 — Pedal / ottava / tremolo command types (exact names). */
export const FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST = Object.freeze([
  "CREATE_PEDAL_SPAN_V1",
  "REMOVE_PEDAL_SPAN_V1",
  "UPDATE_PEDAL_RANGE_V1",
  "SET_PEDAL_KIND_V1",
  "SET_PEDAL_STYLE_V1",
  "ADD_PEDAL_CHANGE_V1",
  "REMOVE_PEDAL_CHANGE_V1",
  "CREATE_OTTAVA_SPAN_V1",
  "REMOVE_OTTAVA_SPAN_V1",
  "UPDATE_OTTAVA_RANGE_V1",
  "SET_OTTAVA_KIND_V1",
  "SET_OTTAVA_PLACEMENT_V1",
  "SET_OTTAVA_TEXT_V1",
  "ADD_SINGLE_EVENT_TREMOLO_V1",
  "REMOVE_SINGLE_EVENT_TREMOLO_V1",
  "SET_TREMOLO_STROKES_V1",
  "CREATE_BETWEEN_EVENT_TREMOLO_V1",
  "REMOVE_BETWEEN_EVENT_TREMOLO_V1",
] as const);

/** Phase 3G.7 — Arpeggio / glissando / portamento command types (exact names). */
export const FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST = Object.freeze([
  "ADD_ARPEGGIO_V1",
  "REMOVE_ARPEGGIO_V1",
  "SET_ARPEGGIO_DIRECTION_V1",
  "SET_ARPEGGIO_STYLE_V1",
  "SET_ARPEGGIO_SPANS_STAVES_V1",
  "CREATE_GLISSANDO_V1",
  "REMOVE_GLISSANDO_V1",
  "SET_GLISSANDO_KIND_V1",
  "SET_GLISSANDO_LINE_STYLE_V1",
  "SET_GLISSANDO_TEXT_V1",
] as const);

/** Phase 3H.2–3H.8 — Project instrument topology command types (exact names). */
export const FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST = Object.freeze([
  "ADD_INSTRUMENT_V1",
  "REMOVE_INSTRUMENT_V1",
  "REORDER_INSTRUMENT_V1",
  "REORDER_FAMILY_V1",
  "ADD_AUXILIARY_STAFF_V1",
  "REMOVE_AUXILIARY_STAFF_V1",
  "CREATE_DIVISI_STRUCTURE_V1",
  "UPDATE_DIVISI_STRUCTURE_V1",
  "RETURN_TO_UNISON_V1",
  "REMOVE_DIVISI_STRUCTURE_V1",
  "SET_INSTRUMENT_DOUBLING_V1",
  "ADD_INSTRUMENT_CHANGE_V1",
  "UPDATE_INSTRUMENT_CHANGE_V1",
  "REMOVE_INSTRUMENT_CHANGE_V1",
  "SET_STAFF_CLEF_POLICY_V1",
  "SET_STAFF_TYPE_V1",
  "SET_INSTRUMENT_TRANSPOSITION_POLICY_V1",
  "SET_INSTRUMENT_VISIBILITY_V1",
  "CREATE_SECTION_MODE_SPAN_V1",
  "UPDATE_SECTION_MODE_SPAN_V1",
  "REMOVE_SECTION_MODE_SPAN_V1",
  "SET_DIVISI_ASSIGNMENT_V1",
  "CREATE_CUE_DIRECTIVE_V1",
  "UPDATE_CUE_DIRECTIVE_V1",
  "REMOVE_CUE_DIRECTIVE_V1",
  "CREATE_PART_DEFINITION_V1",
  "UPDATE_PART_DEFINITION_V1",
  "REMOVE_PART_DEFINITION_V1",
  "CREATE_CONDENSING_GROUP_V1",
  "UPDATE_CONDENSING_GROUP_V1",
  "REMOVE_CONDENSING_GROUP_V1",
  "CREATE_PERCUSSION_MAP_V1",
  "UPDATE_PERCUSSION_MAP_V1",
  "REMOVE_PERCUSSION_MAP_V1",
  "SET_PERCUSSION_SOUND_V1",
  "SET_PERCUSSION_NOTEHEAD_V1",
] as const);

/**
 * Phase 3I.9 — Canonical score-event command types (exact names).
 * Derived from SCORE_EVENT_COMMAND_TYPES — never prefix-matched / never hardcoded count.
 */
export const FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST = Object.freeze([
  ...SCORE_EVENT_COMMAND_TYPES,
] as const);

/**
 * Phase 3J.9 — Canonical engraving-layout command types (exact names).
 * Derived from ENGRAVING_COMMAND_TYPES — never prefix-matched / never hardcoded count.
 */
export const FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST = Object.freeze([
  ...ENGRAVING_COMMAND_TYPES,
] as const);

export const FULL_SCORE_GENERATION_SURFACE_ALLOWLIST = Object.freeze([
  "APPLY_FULL_SCORE_GENERATION_PLAN_V1",
] as const);

export const FULL_SCORE_SURFACE_MUTATION_ALLOWLIST = Object.freeze([
  ...FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  ...FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  ...FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  ...FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  ...FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
  ...FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
  ...FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
  ...FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
  ...FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
  ...FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  ...FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  ...FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST,
  ...FULL_SCORE_GENERATION_SURFACE_ALLOWLIST,
] as const);

export type FullScoreSurfaceAllowedCommandType =
  (typeof FULL_SCORE_SURFACE_MUTATION_ALLOWLIST)[number];

export function isFullScoreSurfaceMutationAllowed(
  commandType: string
): boolean {
  return (FULL_SCORE_SURFACE_MUTATION_ALLOWLIST as readonly string[]).includes(
    commandType
  );
}

/**
 * Surface policy: Full Score is read-only except the Phase 3D.7 + 3E.9 + 3F.9
 * + 3G.2–3G.9 exact command allowlist; headless requires headlessSafe.
 *
 * Order: Full Score surface → allowlist check → non-allowlisted reject →
 * allowlisted continues to capability validation.
 */
export function validateCommandSurfacePolicy(
  command: Readonly<EditCommandEnvelope<string, unknown>>,
  context: Readonly<EditCommandContext>,
  capabilities: EditCommandHandlerCapabilities
): EditPolicyDecision {
  const commandId = commandIdOf(command);
  const diagnostics: EditCommandDiagnostic[] = [];

  if (context.readOnly) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY,
      severity: "error",
      commandId,
      message: "Editing surface is read-only",
      entityIds: [context.surface],
    });
    return decision(diagnostics);
  }

  if (context.surface === "fullScore") {
    if (!isFullScoreSurfaceMutationAllowed(command.type)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY,
        severity: "error",
        commandId,
        message:
          "Full Score is read-only; mutation commands are rejected unless allowlisted",
        entityIds: [context.surface, command.type],
      });
      return decision(diagnostics);
    }
    // Allowlisted Full Score mutation — continue to capability / headlessSafe checks.
  }

  if (context.surface === "headless" && !capabilities.headlessSafe) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_HANDLER_NOT_HEADLESS_SAFE,
      severity: "error",
      commandId,
      message: "Handler is not marked headless-safe",
      entityIds: [command.type],
    });
  }

  if (!capabilities.allowedSurfaces.includes(context.surface)) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_POLICY_REJECTED,
      severity: "error",
      commandId,
      message: `Handler does not allow surface "${context.surface}"`,
      entityIds: [context.surface],
    });
  }

  return decision(diagnostics);
}

/**
 * Scope / ownership checks when claims and available scope are present.
 */
export function validateCommandScope(
  command: Readonly<EditCommandEnvelope<string, unknown>>,
  context: Readonly<EditCommandContextWithScope>,
  capabilities: EditCommandHandlerCapabilities
): EditPolicyDecision {
  const commandId = commandIdOf(command);
  const diagnostics: EditCommandDiagnostic[] = [];
  const payload = asScopedPayload(command.payload);

  if (capabilities.requiresActiveInstrument && !context.activeInstrumentId) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ACTIVE_INSTRUMENT_REQUIRED,
      severity: "error",
      commandId,
      message: "Active instrument is required for this command",
    });
  }

  if (
    payload.instrumentId &&
    context.activeInstrumentId &&
    String(payload.instrumentId) !== String(context.activeInstrumentId)
  ) {
    const multi = context.availableScope?.instrumentIds;
    const allowedByMulti =
      Array.isArray(multi) &&
      multi.map(String).includes(String(payload.instrumentId));
    if (!allowedByMulti) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_INSTRUMENT_SCOPE_MISMATCH,
        severity: "error",
        commandId,
        message: "Command instrument does not match active instrument",
        entityIds: [
          String(payload.instrumentId),
          String(context.activeInstrumentId),
        ],
      });
    }
  }

  const available = context.availableScope;
  if (available) {
    if (
      payload.projectId &&
      available.projectId &&
      payload.projectId !== available.projectId
    ) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ENTITY_SCOPE_INVALID,
        severity: "error",
        commandId,
        message: "Command projectId is outside available scope",
        entityIds: [payload.projectId],
      });
    }

    if (payload.instrumentId) {
      const inSingle =
        available.instrumentId !== undefined &&
        String(payload.instrumentId) === String(available.instrumentId);
      const inMulti =
        Array.isArray(available.instrumentIds) &&
        available.instrumentIds
          .map(String)
          .includes(String(payload.instrumentId));
      if (
        (available.instrumentId !== undefined ||
          (available.instrumentIds !== undefined &&
            available.instrumentIds.length > 0)) &&
        !inSingle &&
        !inMulti
      ) {
        diagnostics.push({
          code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_INSTRUMENT_SCOPE_MISMATCH,
          severity: "error",
          commandId,
          message: "Command instrumentId is outside available scope",
          entityIds: [String(payload.instrumentId)],
        });
      }
    }

    const noteIds = collectIds(payload.noteId, payload.noteIds);
    const staffIds = collectIds(payload.staffId, payload.staffIds);
    const voiceIds = collectIds(payload.voiceId, payload.voiceIds);
    const measureIds = collectIds(payload.measureId, payload.measureIds);
    const entityIds = collectIds(undefined, payload.entityIds);

    if (!scopeIncludes(available.noteIds, noteIds)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ENTITY_SCOPE_INVALID,
        severity: "error",
        commandId,
        message: "One or more noteIds are outside available scope",
        entityIds: noteIds,
      });
    }
    if (!scopeIncludes(available.staffIds, staffIds)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ENTITY_SCOPE_INVALID,
        severity: "error",
        commandId,
        message: "One or more staffIds are outside available scope",
        entityIds: staffIds,
      });
    }
    if (!scopeIncludes(available.voiceIds, voiceIds)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ENTITY_SCOPE_INVALID,
        severity: "error",
        commandId,
        message: "One or more voiceIds are outside available scope",
        entityIds: voiceIds,
      });
    }
    if (!scopeIncludes(available.measureIds, measureIds)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ENTITY_SCOPE_INVALID,
        severity: "error",
        commandId,
        message: "One or more measureIds are outside available scope",
        entityIds: measureIds,
      });
    }
    if (!scopeIncludes(available.entityIds, entityIds)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ENTITY_SCOPE_INVALID,
        severity: "error",
        commandId,
        message: "One or more entityIds are outside available scope",
        entityIds: entityIds,
      });
    }
  }

  return decision(diagnostics);
}

/**
 * Optimistic concurrency: mismatched expectedRevision is rejected.
 */
export function validateExpectedRevision(
  command: Readonly<EditCommandEnvelope<string, unknown>>,
  context: Readonly<EditCommandContext>
): EditPolicyDecision {
  const commandId = commandIdOf(command);
  if (
    command.expectedRevision !== undefined &&
    command.expectedRevision !== context.currentRevision
  ) {
    return decision([
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_REVISION_CONFLICT,
        severity: "error",
        commandId,
        message: `expectedRevision ${String(command.expectedRevision)} does not match current revision ${String(context.currentRevision)}`,
        entityIds: [
          String(command.expectedRevision),
          String(context.currentRevision),
        ],
      },
    ]);
  }
  return decision([]);
}

/**
 * Run the full Phase 3A.5 policy suite for a resolved handler.
 */
export function evaluateEditCommandPolicies(
  command: Readonly<EditCommandEnvelope<string, unknown>>,
  context: Readonly<EditCommandContextWithScope>,
  capabilities: EditCommandHandlerCapabilities
): EditPolicyDecision {
  const diagnostics: EditCommandDiagnostic[] = [
    ...validateCommandEnvelope(command).diagnostics,
    ...validateCommandSource(command, capabilities).diagnostics,
    ...validateCommandSurfacePolicy(command, context, capabilities)
      .diagnostics,
    ...validateCommandScope(command, context, capabilities).diagnostics,
    ...validateExpectedRevision(command, context).diagnostics,
  ];

  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length === 0) {
    return { allowed: true, diagnostics };
  }

  const hasPolicyMarker = errors.some(
    (d) =>
      d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_POLICY_REJECTED
  );

  const marked = hasPolicyMarker
    ? diagnostics
    : [
        {
          code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_POLICY_REJECTED,
          severity: "error" as const,
          commandId: commandIdOf(command),
          message: "Command rejected by editing policy",
        },
        ...diagnostics,
      ];

  return { allowed: false, diagnostics: marked };
}
