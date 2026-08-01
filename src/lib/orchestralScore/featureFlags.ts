export type OrchestralScoreFeatureFlags = {
  useOrchestralScoreRenderer: boolean;
};

export const ORCHESTRAL_SCORE_FEATURE_FLAGS: OrchestralScoreFeatureFlags = {
  // Phase 16: the production score surface is enabled by default. Persisted
  // documents still retain an explicit layout setting so legacy projects can
  // opt out without changing their canonical musical data.
  useOrchestralScoreRenderer: true,
};

export function defaultLayoutFeatureFlags() {
  return { ...ORCHESTRAL_SCORE_FEATURE_FLAGS };
}
