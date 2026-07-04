import type { HarmonySystemFactory } from "./HarmonySystemFactory";
import type { HarmonyContext, HarmonySystemId, ProgressionResult } from "./types";

/**
 * Chord progression generation across harmony systems.
 */
export class ProgressionEngine {
  constructor(private readonly factory: HarmonySystemFactory) {}

  generate(
    context: HarmonyContext,
    systemId: HarmonySystemId = "classical_common_practice"
  ): ProgressionResult {
    const system = this.factory.create(systemId);
    return system.generateProgression(context);
  }

  generateAll(context: HarmonyContext): Record<HarmonySystemId, ProgressionResult> {
    const out = {} as Record<HarmonySystemId, ProgressionResult>;
    for (const id of this.factory.list()) {
      out[id] = this.generate(context, id);
    }
    return out;
  }
}
