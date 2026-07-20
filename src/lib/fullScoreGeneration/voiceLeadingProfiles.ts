/**
 * Phase 5.5 — Deterministic voice-leading rule profiles.
 *
 * Only rules with explicit, testable definitions. No global hard-coded style.
 */

import type {
  VoiceLeadingRuleConfig,
  VoiceLeadingRuleProfile,
} from "./voicingTypes";

const PROFILES: Record<VoiceLeadingRuleProfile, VoiceLeadingRuleConfig> = {
  classicalConservative: {
    profile: "classicalConservative",
    forbidParallelPerfectOctaves: true,
    forbidParallelPerfectFifths: true,
    forbidLeadingToneDoubling: true,
    maxAdjacentSpacingSemitones: 12,
    preferOpenSpacing: false,
    allowUnisonDoubling: false,
    allowOctaveDoubling: true,
    allowColorDoubling: false,
  },
  cinematicBalanced: {
    profile: "cinematicBalanced",
    forbidParallelPerfectOctaves: false,
    forbidParallelPerfectFifths: false,
    forbidLeadingToneDoubling: false,
    maxAdjacentSpacingSemitones: 19,
    preferOpenSpacing: true,
    allowUnisonDoubling: true,
    allowOctaveDoubling: true,
    allowColorDoubling: true,
  },
  openOrchestral: {
    profile: "openOrchestral",
    forbidParallelPerfectOctaves: false,
    forbidParallelPerfectFifths: true,
    forbidLeadingToneDoubling: true,
    maxAdjacentSpacingSemitones: 24,
    preferOpenSpacing: true,
    allowUnisonDoubling: false,
    allowOctaveDoubling: true,
    allowColorDoubling: true,
  },
};

export function resolveVoiceLeadingRuleConfig(
  profile: VoiceLeadingRuleProfile
): VoiceLeadingRuleConfig {
  return Object.freeze({ ...PROFILES[profile] });
}
