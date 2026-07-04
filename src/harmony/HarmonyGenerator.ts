import { parsePitch } from "@/lib/pitchUtils";
import type { HarmonizationResult, Note } from "@/types/music";
import { MAJOR_PC_ROMAN } from "./knowledge/HarmonyKnowledgeBase";
import type { HarmonyKnowledgeBase } from "./knowledge/HarmonyKnowledgeBase";
import type { HarmonySystemFactory } from "./HarmonySystemFactory";
import type { ProgressionEngine } from "./ProgressionEngine";
import type { HarmonySystemId } from "./types";
import { buildSatbFromMelody, defaultContext } from "./utils/voiceLeading";

/**
 * SATB harmonization generator — preserves legacy voice-leading output.
 */
export class HarmonyGenerator {
  constructor(
    private readonly knowledge: HarmonyKnowledgeBase,
    private readonly factory: HarmonySystemFactory,
    private readonly progressionEngine: ProgressionEngine
  ) {}

  /**
   * Full four-part harmonization (public legacy behavior when using classical system).
   */
  harmonize(
    melody: Note[],
    key: string,
    systemId: HarmonySystemId = "classical_common_practice"
  ): HarmonizationResult {
    const context = defaultContext(key, melody);

    if (systemId === "classical_common_practice") {
      return buildSatbFromMelody(melody, key, this.knowledge, (note, scale) => {
        const pc = parsePitch(note.pitch) % 12;
        const chordRoot = this.knowledge.nearestScaleDegree(pc, scale);
        return MAJOR_PC_ROMAN[chordRoot] ?? "I";
      });
    }

    const progression = this.progressionEngine.generate(context, systemId);
    const scale = this.knowledge.scalePitchClasses(key);
    let romanIndex = 0;

    return buildSatbFromMelody(melody, key, this.knowledge, () => {
      const roman =
        progression.romans[romanIndex % progression.romans.length] ?? "I";
      romanIndex++;
      void scale;
      return roman.replace(/7|Δ|maj/g, "");
    });
  }
}
