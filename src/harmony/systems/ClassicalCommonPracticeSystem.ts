import { parsePitch } from "@/lib/pitchUtils";
import { MAJOR_PC_ROMAN } from "../knowledge/HarmonyKnowledgeBase";
import type { HarmonyKnowledgeBase } from "../knowledge/HarmonyKnowledgeBase";
import type {
  CadenceResult,
  ChordDefinition,
  HarmonyContext,
  HarmonySystemId,
  ProgressionResult,
  ScaleResult,
} from "../types";
import { AbstractHarmonySystem } from "./AbstractHarmonySystem";

/**
 * Default system — matches legacy {@link generateHarmonization} roman mapping.
 */
export class ClassicalCommonPracticeSystem extends AbstractHarmonySystem {
  readonly id: HarmonySystemId = "classical_common_practice";
  readonly name = "Classical Common Practice";

  constructor(knowledge: HarmonyKnowledgeBase) {
    super(knowledge);
  }

  generateScale(context: HarmonyContext): ScaleResult {
    return this.scaleResult(context.key);
  }

  generateChords(context: HarmonyContext): ChordDefinition[] {
    return this.diatonicChordDefs(context.key);
  }

  generateCadence(context: HarmonyContext): CadenceResult {
    const { isMinor } = this.knowledge.parseTonic(context.key);
    if (isMinor) {
      return {
        type: "authentic",
        label: "Minor authentic (V → i)",
        degrees: ["V", "i"],
        chords: ["V", "i"],
      };
    }
    return {
      type: "authentic",
      label: "Major authentic (V → I)",
      degrees: ["V", "I"],
      chords: ["V", "I"],
    };
  }

  generateProgression(context: HarmonyContext): ProgressionResult {
    const melody = context.melody ?? [];
    const scale = this.knowledge.scalePitchClasses(context.key);
    const romans: string[] = [];

    for (const note of melody) {
      const pc = parsePitch(note.pitch) % 12;
      const chordRoot = this.knowledge.nearestScaleDegree(pc, scale);
      romans.push(MAJOR_PC_ROMAN[chordRoot] ?? "I");
    }

    if (romans.length === 0) {
      return {
        chords: ["I", "IV", "V", "I"],
        romans: ["I", "IV", "V", "I"],
        length: 4,
      };
    }

    const chords = romans.map((r) =>
      this.knowledge.chordSymbolForRoman(r, context.key)
    );
    return { chords, romans, length: romans.length };
  }

  /** Roman numeral for a single melody note (legacy engine behavior). */
  romanForMelodyNote(pitch: string, key: string): string {
    const scale = this.knowledge.scalePitchClasses(key);
    const pc = parsePitch(pitch) % 12;
    const chordRoot = this.knowledge.nearestScaleDegree(pc, scale);
    return MAJOR_PC_ROMAN[chordRoot] ?? "I";
  }
}
