export type OrchestralScoreFeatureFlags = {
  useOrchestralScoreRenderer: boolean;
};

export const ORCHESTRAL_SCORE_FEATURE_FLAGS: OrchestralScoreFeatureFlags = {
  useOrchestralScoreRenderer: false,
};

export function defaultLayoutFeatureFlags() {
  return { ...ORCHESTRAL_SCORE_FEATURE_FLAGS };
}
