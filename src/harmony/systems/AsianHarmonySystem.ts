import type { HarmonyKnowledgeBase } from "../knowledge/HarmonyKnowledgeBase";
import type { AsianTraditionId } from "../knowledge/knowledgeTypes";
import type {
  CadenceResult,
  ChordDefinition,
  HarmonyContext,
  HarmonySystemId,
  ProgressionResult,
  ScaleResult,
} from "../types";
import { melodyLength } from "../utils/voiceLeading";
import { AbstractHarmonySystem } from "./AbstractHarmonySystem";

/** Ánh xạ hệ thống runtime ↔ truyền thống châu Á */
export const ASIAN_SYSTEM_IDS: HarmonySystemId[] = [
  "asian_japanese",
  "asian_chinese",
  "asian_vietnamese",
  "asian_indian",
  "asian_arabic",
  "asian_persian",
];

const TRADITION_TO_SYSTEM: Record<AsianTraditionId, HarmonySystemId> = {
  japanese: "asian_japanese",
  chinese: "asian_chinese",
  vietnamese: "asian_vietnamese",
  indian: "asian_indian",
  arabic: "asian_arabic",
  persian: "asian_persian",
};

const SYSTEM_TO_TRADITION = Object.fromEntries(
  Object.entries(TRADITION_TO_SYSTEM).map(([t, s]) => [s, t])
) as Record<HarmonySystemId, AsianTraditionId>;

export function asianTraditionFromSystemId(
  systemId: HarmonySystemId
): AsianTraditionId | undefined {
  return SYSTEM_TO_TRADITION[systemId];
}

export function asianSystemIdFromTradition(
  traditionId: AsianTraditionId
): HarmonySystemId {
  return TRADITION_TO_SYSTEM[traditionId];
}

/**
 * Hệ thống hòa âm châu Á — Phase H3.
 * Mỗi instance gắn một truyền thống (Nhật, Trung, Việt, Ấn, Ả Rập, Ba Tư).
 */
export class AsianHarmonySystem extends AbstractHarmonySystem {
  readonly id: HarmonySystemId;
  readonly name: string;
  private readonly traditionId: AsianTraditionId;

  constructor(
    knowledge: HarmonyKnowledgeBase,
    traditionId: AsianTraditionId
  ) {
    super(knowledge);
    this.traditionId = traditionId;
    this.id = asianSystemIdFromTradition(traditionId);
    this.name = knowledge.getAsianProfile(traditionId).nameVi;
  }

  generateScale(context: HarmonyContext): ScaleResult {
    const profile = this.knowledge.getAsianProfile(this.traditionId);
    const { tonic, label } = this.knowledge.parseTonic(context.key);
    const pitchClasses = profile.scale.intervals.map((i) => (tonic + i) % 12);
    return {
      pitchClasses,
      label: `${label} — ${profile.scale.labelVi}`,
      tonic,
    };
  }

  generateChords(context: HarmonyContext): ChordDefinition[] {
    const profile = this.knowledge.getAsianProfile(this.traditionId);
    const { tonic } = this.knowledge.parseTonic(context.key);
    return profile.chords.map((entry) => ({
      symbol: entry.symbol,
      roman: entry.roman ?? entry.symbol,
      pitchClasses: entry.pitchClasses.map((pc) => (tonic + pc) % 12),
      root: entry.pitchClasses[0] !== undefined ? (tonic + entry.pitchClasses[0]) % 12 : tonic,
    }));
  }

  generateCadence(context: HarmonyContext): CadenceResult {
    const profile = this.knowledge.getAsianProfile(this.traditionId);
    const cadence = profile.cadences[0];
    return {
      type: "asian",
      label: cadence.labelVi,
      degrees: cadence.progression,
      chords: [...cadence.progression],
    };
  }

  generateProgression(context: HarmonyContext): ProgressionResult {
    const profile = this.knowledge.getAsianProfile(this.traditionId);
    const template =
      profile.commonProgressions[0]?.chords ?? profile.chords.map((c) => c.symbol);
    const len = Math.max(template.length, context.melody?.length ?? template.length);
    const chords: string[] = [];
    const romans: string[] = [];
    for (let i = 0; i < len; i++) {
      const chord = template[i % template.length];
      const entry = profile.chords[i % profile.chords.length];
      chords.push(chord);
      romans.push(entry?.roman ?? chord);
    }
    return { chords, romans, length: len };
  }

  score(context: HarmonyContext): number {
    const progression = this.generateProgression(context);
    const hasMelody = melodyLength(context) > 0;
    const base = progression.chords.length >= 3 ? 70 : 50;
    return hasMelody ? Math.min(100, base + 15) : base;
  }

  protected voiceLeadingHints(context: HarmonyContext): string[] {
    const profile = this.knowledge.getAsianProfile(this.traditionId);
    const hints = [...profile.voiceLeadingRules];
    if (melodyLength(context) === 0) {
      hints.push("Cung cấp melody để phân tích ornament và drone.");
    }
    return hints;
  }
}
