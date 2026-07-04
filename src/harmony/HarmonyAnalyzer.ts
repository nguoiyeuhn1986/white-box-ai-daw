import type { HarmonySystemFactory } from "./HarmonySystemFactory";
import type { ProgressionEngine } from "./ProgressionEngine";
import type { CadenceEngine } from "./CadenceEngine";
import type {
  HarmonyAnalysisResult,
  HarmonyContext,
  HarmonySystemId,
} from "./types";

/**
 * Multi-system harmonic analysis facade.
 */
export class HarmonyAnalyzer {
  constructor(
    private readonly factory: HarmonySystemFactory,
    private readonly progressionEngine: ProgressionEngine,
    private readonly cadenceEngine: CadenceEngine
  ) {}

  analyze(
    context: HarmonyContext,
    systemId: HarmonySystemId = "classical_common_practice"
  ): HarmonyAnalysisResult {
    const system = this.factory.create(systemId);
    const analysis = system.analyze(context);
    return {
      ...analysis,
      cadence: analysis.cadence ?? this.cadenceEngine.generate(context, systemId),
    };
  }

  analyzeAll(context: HarmonyContext): HarmonyAnalysisResult[] {
    return this.factory.list().map((id) => this.analyze(context, id));
  }

  score(context: HarmonyContext, systemId?: HarmonySystemId): number {
    return this.factory.create(systemId ?? "classical_common_practice").score(context);
  }

  compareSystems(context: HarmonyContext): Array<{
    systemId: HarmonySystemId;
    score: number;
    progression: string[];
  }> {
    return this.factory.list().map((id) => ({
      systemId: id,
      score: this.score(context, id),
      progression: this.progressionEngine.generate(context, id).chords,
    }));
  }
}
