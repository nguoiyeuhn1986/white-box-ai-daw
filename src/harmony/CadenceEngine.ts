import type { HarmonyKnowledgeBase } from "./knowledge/HarmonyKnowledgeBase";
import type { HarmonySystemFactory } from "./HarmonySystemFactory";
import type { CadenceResult, HarmonyContext, HarmonySystemId } from "./types";

/**
 * Cadence planning and resolution strategies per harmony system.
 */
export class CadenceEngine {
  constructor(
    private readonly knowledge: HarmonyKnowledgeBase,
    private readonly factory: HarmonySystemFactory
  ) {}

  generate(
    context: HarmonyContext,
    systemId: HarmonySystemId = "classical_common_practice"
  ): CadenceResult {
    const system = this.factory.create(systemId);
    return system.generateCadence(context);
  }

  /** Suggest cadence chords as concrete symbols in the given key. */
  resolveSymbols(
    context: HarmonyContext,
    systemId?: HarmonySystemId
  ): string[] {
    const cadence = this.generate(context, systemId);
    return cadence.chords.map((roman) =>
      this.knowledge.chordSymbolForRoman(roman, context.key)
    );
  }
}
