import type {
  CadenceResult,
  ChordDefinition,
  HarmonyAnalysisResult,
  HarmonyContext,
  HarmonySystemId,
  ProgressionResult,
  ScaleResult,
} from "./types";

/**
 * Contract for pluggable harmony systems.
 * New systems implement this interface and register with {@link HarmonySystemFactory}.
 */
export interface IHarmonySystem {
  readonly id: HarmonySystemId;
  readonly name: string;

  generateScale(context: HarmonyContext): ScaleResult;
  generateChords(context: HarmonyContext): ChordDefinition[];
  generateCadence(context: HarmonyContext): CadenceResult;
  generateProgression(context: HarmonyContext): ProgressionResult;
  analyze(context: HarmonyContext): HarmonyAnalysisResult;
  score(context: HarmonyContext): number;
}
