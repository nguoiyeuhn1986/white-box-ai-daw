import type { HarmonizationResult, Note } from "@/types/music";
import type { CadenceEngine } from "./CadenceEngine";
import type { HarmonyAnalyzer } from "./HarmonyAnalyzer";
import type { HarmonyGenerator } from "./HarmonyGenerator";
import type { HarmonySystemFactory } from "./HarmonySystemFactory";
import type { ProgressionEngine } from "./ProgressionEngine";
import type {
  CadenceResult,
  ChordDefinition,
  HarmonyAnalysisResult,
  HarmonyContext,
  HarmonySystemId,
  HarmonizeOptions,
  ProgressionResult,
  ScaleResult,
} from "./types";
import { defaultContext } from "./utils/voiceLeading";

/**
 * Primary façade for the Harmony Framework.
 * Coordinates analyzer, generator, progression, and cadence subsystems.
 */
export class HarmonyEngine {
  constructor(
    private readonly factory: HarmonySystemFactory,
    private readonly analyzer: HarmonyAnalyzer,
    private readonly generator: HarmonyGenerator,
    private readonly progressionEngine: ProgressionEngine,
    private readonly cadenceEngine: CadenceEngine,
    private readonly defaultSystemId: HarmonySystemId = "classical_common_practice"
  ) {}

  getDefaultSystemId(): HarmonySystemId {
    return this.defaultSystemId;
  }

  listSystems(): HarmonySystemId[] {
    return this.factory.list();
  }

  createSystem(id: HarmonySystemId) {
    return this.factory.create(id);
  }

  generateScale(
    key: string,
    systemId?: HarmonySystemId
  ): ScaleResult {
    const id = systemId ?? this.defaultSystemId;
    return this.factory.create(id).generateScale({ key });
  }

  generateChords(
    context: HarmonyContext,
    systemId?: HarmonySystemId
  ): ChordDefinition[] {
    const id = systemId ?? this.defaultSystemId;
    return this.factory.create(id).generateChords(context);
  }

  generateCadence(
    context: HarmonyContext,
    systemId?: HarmonySystemId
  ): CadenceResult {
    return this.cadenceEngine.generate(context, systemId ?? this.defaultSystemId);
  }

  generateProgression(
    context: HarmonyContext,
    systemId?: HarmonySystemId
  ): ProgressionResult {
    return this.progressionEngine.generate(
      context,
      systemId ?? this.defaultSystemId
    );
  }

  analyze(
    context: HarmonyContext,
    systemId?: HarmonySystemId
  ): HarmonyAnalysisResult {
    return this.analyzer.analyze(context, systemId ?? this.defaultSystemId);
  }

  score(context: HarmonyContext, systemId?: HarmonySystemId): number {
    return this.analyzer.score(context, systemId);
  }

  /**
   * Legacy-compatible harmonization entry point.
   */
  harmonize(
    melody: Note[],
    key: string,
    options?: HarmonizeOptions
  ): HarmonizationResult {
    return this.generator.harmonize(
      melody,
      key,
      options?.systemId ?? this.defaultSystemId
    );
  }

  harmonizeWithContext(
    context: HarmonyContext,
    options?: HarmonizeOptions
  ): HarmonizationResult {
    return this.harmonize(
      context.melody ?? [],
      context.key,
      options
    );
  }

  analyzeMelody(melody: Note[], key: string): HarmonyAnalysisResult {
    return this.analyze(defaultContext(key, melody));
  }
}
