import { FUNCTIONAL_PROGRESSION } from "../knowledge/HarmonyKnowledgeBase";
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

export class FunctionalHarmonySystem extends AbstractHarmonySystem {
  readonly id: HarmonySystemId = "functional";
  readonly name = "Functional Harmony";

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
    return {
      type: "authentic",
      label: "Tonic resolution (T → S → D → T)",
      degrees: ["T", "S", "D", "T"],
      chords: [...FUNCTIONAL_PROGRESSION],
    };
  }

  generateProgression(context: HarmonyContext): ProgressionResult {
    const len = Math.max(4, context.melody?.length ?? 4);
    const romans: string[] = [];
    const cycle = [...FUNCTIONAL_PROGRESSION];
    for (let i = 0; i < len; i++) {
      romans.push(cycle[i % cycle.length]);
    }
    const chords = romans.map((r) =>
      this.knowledge.chordSymbolForRoman(r, context.key)
    );
    return { chords, romans, length: len };
  }
}
