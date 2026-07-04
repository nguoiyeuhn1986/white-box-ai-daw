import { JAZZ_TURNAROUND } from "../knowledge/HarmonyKnowledgeBase";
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

const JAZZ_EXTENSIONS = ["maj7", "m7", "7", "m7b5"] as const;

export class JazzHarmonySystem extends AbstractHarmonySystem {
  readonly id: HarmonySystemId = "jazz";
  readonly name = "Jazz Harmony";

  constructor(knowledge: HarmonyKnowledgeBase) {
    super(knowledge);
  }

  generateScale(context: HarmonyContext): ScaleResult {
    return this.scaleResult(context.key);
  }

  generateChords(context: HarmonyContext): ChordDefinition[] {
    const diatonic = this.diatonicChordDefs(context.key);
    return diatonic.map((chord, i) => {
      const ext = JAZZ_EXTENSIONS[i % JAZZ_EXTENSIONS.length];
      const symbol =
        ext === "maj7"
          ? `${chord.symbol.replace(/m$/, "")}maj7`
          : `${chord.symbol}${ext === "7" && !chord.symbol.endsWith("m") ? "7" : ext.replace("7", "")}`;
      return {
        ...chord,
        symbol: normalizeJazzSymbol(chord.symbol, i),
        roman: `${chord.roman}${ext === "maj7" ? "Δ" : "7"}`,
      };
    });
  }

  generateCadence(context: HarmonyContext): CadenceResult {
    return {
      type: "jazz_turnaround",
      label: "ii–V–I turnaround",
      degrees: ["ii", "V", "I"],
      chords: [...JAZZ_TURNAROUND],
    };
  }

  generateProgression(context: HarmonyContext): ProgressionResult {
    const len = Math.max(4, context.melody?.length ?? 4);
    const romans: string[] = [];
    const base = ["ii7", "V7", "Imaj7", "vi7"];
    for (let i = 0; i < len; i++) {
      romans.push(base[i % base.length]);
    }
    const chords = romans.map((r) => jazzSymbol(r, context.key));
    return { chords, romans, length: len };
  }

  score(context: HarmonyContext): number {
    const base = super.score(context);
    return Math.min(100, base + 5);
  }
}

function normalizeJazzSymbol(symbol: string, index: number): string {
  const root = symbol.replace(/dim|m/g, "") || "C";
  const qualities = ["maj7", "m7", "7", "m7b5"] as const;
  const q = qualities[index % qualities.length];
  if (q === "maj7") return `${root}maj7`;
  if (q === "m7") return `${symbol.includes("m") ? symbol : root + "m"}7`;
  if (q === "m7b5") return `${root}m7b5`;
  return `${root}7`;
}

function jazzSymbol(roman: string, key: string): string {
  const root = key.replace("m", "");
  if (roman.startsWith("ii")) return `Dm7`;
  if (roman.startsWith("V")) return `G7`;
  if (roman.startsWith("I")) return `${root}maj7`;
  if (roman.startsWith("vi")) return `Am7`;
  return root;
}
