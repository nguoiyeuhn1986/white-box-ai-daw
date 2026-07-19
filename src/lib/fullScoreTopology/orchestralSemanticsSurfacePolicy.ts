/**
 * Phase 4.9 — Current Part orchestral semantics surface policy.
 *
 * Full Score may mutate Phase 4 catalog/timeline semantics.
 * Current Part may edit canonical notes and display derived semantics,
 * but must not mutate global part catalog or condensing groups by default.
 */

import {
  CREATE_CONDENSING_GROUP_V1,
  UPDATE_CONDENSING_GROUP_V1,
  REMOVE_CONDENSING_GROUP_V1,
  CREATE_PART_DEFINITION_V1,
  UPDATE_PART_DEFINITION_V1,
  REMOVE_PART_DEFINITION_V1,
  CREATE_CUE_DIRECTIVE_V1,
  UPDATE_CUE_DIRECTIVE_V1,
  REMOVE_CUE_DIRECTIVE_V1,
  CREATE_SECTION_MODE_SPAN_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  CREATE_PERCUSSION_MAP_V1,
  UPDATE_PERCUSSION_MAP_V1,
  REMOVE_PERCUSSION_MAP_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  TOPOLOGY_COMMAND_TYPES,
  type TopologyCommandType,
} from "@/lib/instrumentTopology/commands";

/** Full Score — exact Phase 4 topology mutations (also on global topology allowlist). */
export const FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES = Object.freeze([
  CREATE_SECTION_MODE_SPAN_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  CREATE_CUE_DIRECTIVE_V1,
  UPDATE_CUE_DIRECTIVE_V1,
  REMOVE_CUE_DIRECTIVE_V1,
  CREATE_PART_DEFINITION_V1,
  UPDATE_PART_DEFINITION_V1,
  REMOVE_PART_DEFINITION_V1,
  CREATE_CONDENSING_GROUP_V1,
  UPDATE_CONDENSING_GROUP_V1,
  REMOVE_CONDENSING_GROUP_V1,
  CREATE_PERCUSSION_MAP_V1,
  UPDATE_PERCUSSION_MAP_V1,
  REMOVE_PERCUSSION_MAP_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
] as const);

/**
 * Current Part — limited part-facing overrides only when explicitly listed.
 * Empty by default: no global catalog / condensing / cue / map mutations.
 */
export const CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST = Object.freeze(
  [] as const
);

const FULL_SCORE_SET = new Set<string>(FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES);
const CURRENT_PART_SET = new Set<string>(CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST);
const TOPOLOGY_SET = new Set<string>(TOPOLOGY_COMMAND_TYPES);

export type OrchestralSemanticsSurface = "fullScore" | "currentPart" | "headless";

export type OrchestralSemanticsSurfaceDecision = {
  allowed: boolean;
  reason?: string;
};

export function isFullScoreOrchestralSemanticsCommand(type: string): boolean {
  return FULL_SCORE_SET.has(type);
}

export function isCurrentPartOrchestralSemanticsAllowed(type: string): boolean {
  return CURRENT_PART_SET.has(type);
}

/**
 * Exact allowlist check — never prefix-matched.
 */
export function resolveOrchestralSemanticsSurfacePolicy(input: {
  surface: OrchestralSemanticsSurface;
  commandType: string;
}): OrchestralSemanticsSurfaceDecision {
  const type = input.commandType;
  if (!TOPOLOGY_SET.has(type) && !FULL_SCORE_SET.has(type)) {
    // Non-topology commands are out of this policy's scope.
    return { allowed: true };
  }

  if (input.surface === "headless" || input.surface === "fullScore") {
    if (!TOPOLOGY_SET.has(type)) {
      return {
        allowed: false,
        reason: "Command not on exact topology allowlist",
      };
    }
    return { allowed: true };
  }

  // currentPart
  if (isCurrentPartOrchestralSemanticsAllowed(type)) {
    return { allowed: true };
  }

  if (
    type === CREATE_PART_DEFINITION_V1 ||
    type === UPDATE_PART_DEFINITION_V1 ||
    type === REMOVE_PART_DEFINITION_V1
  ) {
    return {
      allowed: false,
      reason: "Current Part must not mutate global part catalog by default",
    };
  }
  if (
    type === CREATE_CONDENSING_GROUP_V1 ||
    type === UPDATE_CONDENSING_GROUP_V1 ||
    type === REMOVE_CONDENSING_GROUP_V1
  ) {
    return {
      allowed: false,
      reason: "Current Part must not mutate condensing groups by default",
    };
  }
  if (FULL_SCORE_SET.has(type) || TOPOLOGY_SET.has(type)) {
    return {
      allowed: false,
      reason: "Full Score topology / orchestral semantics editing only",
    };
  }
  return { allowed: false, reason: "Command not allowlisted for Current Part" };
}

export function assertExactTopologyAllowlistMembership(
  commandType: TopologyCommandType | string
): boolean {
  return TOPOLOGY_SET.has(commandType);
}
