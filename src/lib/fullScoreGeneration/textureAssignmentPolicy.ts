/**
 * Phase 5.3 — Texture-profile assignment budgets (conservative).
 *
 * Texture never authorizes unsafe / capability-violating assignments.
 */

import type { GenerationTextureProfile, OrchestralGenerationRole } from "./types";

export type TextureAssignmentBudget = {
  /** Max distinct instruments that may receive assignments. */
  maxInstruments: number;
  /** Max instruments sharing the same role (doubling). */
  maxDoublingPerRole: number;
  /** Whether optional colorDoubling roles may be filled. */
  allowColorDoubling: boolean;
  /** Whether secondaryMelody / countermelody may be filled. */
  allowSecondaryLines: boolean;
};

const TEXTURE_BUDGETS: Record<GenerationTextureProfile, TextureAssignmentBudget> = {
  transparent: {
    maxInstruments: 3,
    maxDoublingPerRole: 1,
    allowColorDoubling: false,
    allowSecondaryLines: false,
  },
  chamber: {
    maxInstruments: 5,
    maxDoublingPerRole: 1,
    allowColorDoubling: false,
    allowSecondaryLines: true,
  },
  balanced: {
    maxInstruments: 8,
    maxDoublingPerRole: 2,
    allowColorDoubling: true,
    allowSecondaryLines: true,
  },
  symphonic: {
    maxInstruments: 14,
    maxDoublingPerRole: 3,
    allowColorDoubling: true,
    allowSecondaryLines: true,
  },
  tutti: {
    maxInstruments: 24,
    maxDoublingPerRole: 4,
    allowColorDoubling: true,
    allowSecondaryLines: true,
  },
};

export function textureAssignmentBudget(
  profile: GenerationTextureProfile
): TextureAssignmentBudget {
  return TEXTURE_BUDGETS[profile];
}

export function isOptionalColorRole(role: OrchestralGenerationRole): boolean {
  return role === "colorDoubling" || role === "punctuation";
}

export function isSecondaryLineRole(role: OrchestralGenerationRole): boolean {
  return role === "secondaryMelody" || role === "countermelody";
}
