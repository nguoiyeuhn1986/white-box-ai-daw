export const ORCHESTRAL_SCORE_FEATURE_FLAGS = {
  useOrchestralScoreRenderer: false as const,
};

export type OrchestralScoreFeatureFlags = typeof ORCHESTRAL_SCORE_FEATURE_FLAGS;

export function defaultLayoutFeatureFlags() {
  return { ...ORCHESTRAL_SCORE_FEATURE_FLAGS };
}
