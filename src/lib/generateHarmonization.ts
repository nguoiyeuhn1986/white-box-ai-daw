/**
 * Legacy harmonization API — delegates to Harmony Framework (Classical Common Practice).
 * @module generateHarmonization
 */
import type { HarmonizationResult, Note } from "@/types/music";
import { getDefaultHarmonyContainer } from "@/harmony/container";

/**
 * Generate four-part harmonization for a melody in the given key.
 * Behavior preserved from pre–Phase H1 implementation.
 */
export function generateHarmonization(
  melody: Note[],
  key = "C"
): HarmonizationResult {
  return getDefaultHarmonyContainer().engine.harmonize(melody, key, {
    systemId: "classical_common_practice",
  });
}
