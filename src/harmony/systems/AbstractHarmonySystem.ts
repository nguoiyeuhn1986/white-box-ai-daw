import type { HarmonyKnowledgeBase } from "../knowledge/HarmonyKnowledgeBase";
import type { IHarmonySystem } from "../IHarmonySystem";
import type {
  CadenceResult,
  ChordDefinition,
  HarmonyAnalysisResult,
  HarmonyContext,
  HarmonySystemId,
  ProgressionResult,
  ScaleResult,
} from "../types";
import { melodyLength, scoreFromAnalysis } from "../utils/voiceLeading";

export abstract class AbstractHarmonySystem implements IHarmonySystem {
  abstract readonly id: HarmonySystemId;
  abstract readonly name: string;

  constructor(protected readonly knowledge: HarmonyKnowledgeBase) {}

  abstract generateScale(context: HarmonyContext): ScaleResult;
  abstract generateChords(context: HarmonyContext): ChordDefinition[];
  abstract generateCadence(context: HarmonyContext): CadenceResult;
  abstract generateProgression(context: HarmonyContext): ProgressionResult;

  analyze(context: HarmonyContext): HarmonyAnalysisResult {
    const progression = this.generateProgression(context);
    const cadence = this.generateCadence(context);
    const score = this.score(context);
    return {
      systemId: this.id,
      key: context.key,
      detectedChords: progression.chords,
      cadence,
      progressionQuality: score,
      voiceLeadingHints: this.voiceLeadingHints(context),
      score,
      details: {
        system: this.name,
        chordCount: progression.chords.length,
        hasMelody: melodyLength(context) > 0,
      },
    };
  }

  score(context: HarmonyContext): number {
    const progression = this.generateProgression(context);
    const cadence = this.generateCadence(context);
    const hasCadence =
      cadence.type === "authentic" || cadence.type === "jazz_turnaround";
    return scoreFromAnalysis(
      progression.chords.length,
      hasCadence,
      progression.chords.length >= 4 ? 25 : 10
    );
  }

  protected voiceLeadingHints(context: HarmonyContext): string[] {
    const hints: string[] = [];
    if (melodyLength(context) === 0) {
      hints.push("Provide a melody for voice-leading analysis.");
    }
    return hints;
  }

  protected scaleResult(key: string): ScaleResult {
    const pitchClasses = this.knowledge.scalePitchClasses(key);
    const { tonic, label } = this.knowledge.parseTonic(key);
    return { pitchClasses, label, tonic };
  }

  protected diatonicChordDefs(key: string): ChordDefinition[] {
    const scale = this.knowledge.scalePitchClasses(key);
    const { isMinor } = this.knowledge.parseTonic(key);
    return scale.map((root, i) => {
      const roman = isMinor
        ? ["i", "ii°", "III", "iv", "v", "VI", "VII"][i] ?? "i"
        : ["I", "ii", "iii", "IV", "V", "vi", "vii°"][i] ?? "I";
      return {
        symbol: this.knowledge.chordSymbolForRoman(roman, key),
        roman,
        pitchClasses: this.knowledge.buildTriadPitchClasses(root, scale),
        root,
      };
    });
  }
}
