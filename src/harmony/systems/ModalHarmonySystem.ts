import { MODAL_PROGRESSION_DORIAN } from "../knowledge/HarmonyKnowledgeBase";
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

const DORIAN_INTERVALS = [0, 2, 3, 5, 7, 9, 10];

export class ModalHarmonySystem extends AbstractHarmonySystem {
  readonly id: HarmonySystemId = "modal";
  readonly name = "Modal Harmony";

  constructor(knowledge: HarmonyKnowledgeBase) {
    super(knowledge);
  }

  generateScale(context: HarmonyContext): ScaleResult {
    const { tonic, label } = this.knowledge.parseTonic(context.key);
    const mode = context.mode ?? "dorian";
    const intervals = mode === "dorian" ? DORIAN_INTERVALS : DORIAN_INTERVALS;
    const pitchClasses = intervals.map((i) => (tonic + i) % 12);
    return {
      pitchClasses,
      label: `${label} ${mode}`,
      tonic,
    };
  }

  generateChords(context: HarmonyContext): ChordDefinition[] {
    const scale = this.generateScale(context);
    return scale.pitchClasses.map((root, i) => {
      const roman = MODAL_PROGRESSION_DORIAN[i % MODAL_PROGRESSION_DORIAN.length] ?? "i";
      return {
        symbol: this.knowledge.chordSymbolForRoman(roman, context.key),
        roman,
        pitchClasses: this.knowledge.buildTriadPitchClasses(root, scale.pitchClasses),
        root,
      };
    });
  }

  generateCadence(context: HarmonyContext): CadenceResult {
    return {
      type: "modal",
      label: "Modal color cadence (no leading-tone resolution)",
      degrees: ["i", "IV"],
      chords: ["i", "IV"],
    };
  }

  generateProgression(context: HarmonyContext): ProgressionResult {
    const len = Math.max(4, context.melody?.length ?? 4);
    const romans: string[] = [];
    const cycle = [...MODAL_PROGRESSION_DORIAN];
    for (let i = 0; i < len; i++) {
      romans.push(cycle[i % cycle.length]);
    }
    const chords = romans.map((r) =>
      this.knowledge.chordSymbolForRoman(r, context.key)
    );
    return { chords, romans, length: len };
  }
}
