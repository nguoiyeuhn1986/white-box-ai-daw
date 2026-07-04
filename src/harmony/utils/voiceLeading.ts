import { parsePitch, midiToPitch } from "@/lib/pitchUtils";
import { createNote, type HarmonizationResult, type Note } from "@/types/music";
import type { HarmonyKnowledgeBase } from "../knowledge/HarmonyKnowledgeBase";
import type { IHarmonySystem } from "../IHarmonySystem";
import type { HarmonyContext } from "../types";

/**
 * Shared SATB voice-leading used by the legacy harmonization pipeline.
 * Preserves original generateHarmonization voice spacing behavior.
 */
export function buildSatbFromMelody(
  melody: Note[],
  key: string,
  knowledge: HarmonyKnowledgeBase,
  romanForNote: (note: Note, scale: number[]) => string
): HarmonizationResult {
  const scale = knowledge.scalePitchClasses(key);
  const chords: string[] = [];
  const soprano = [...melody];
  const alto: Note[] = [];
  const tenor: Note[] = [];
  const bass: Note[] = [];

  for (const note of melody) {
    const pc = parsePitch(note.pitch) % 12;
    const chordRoot = knowledge.nearestScaleDegree(pc, scale);
    const chordTones = knowledge.buildTriadPitchClasses(chordRoot, scale);
    const roman = romanForNote(note, scale);
    chords.push(roman);

    const baseMidi = parsePitch(note.pitch);
    const altoMidi = baseMidi - 3;
    const tenorMidi = baseMidi - 7;
    const bassMidi = (chordTones[0] % 12) + Math.floor(baseMidi / 12) * 12 - 12;

    alto.push(
      createNote({
        pitch: midiToPitch(altoMidi),
        duration: note.duration,
        velocity: Math.max(40, note.velocity - 15),
        time: note.time,
        instrument: "choir",
      })
    );
    tenor.push(
      createNote({
        pitch: midiToPitch(tenorMidi),
        duration: note.duration,
        velocity: Math.max(40, note.velocity - 20),
        time: note.time,
        instrument: "choir",
      })
    );
    bass.push(
      createNote({
        pitch: midiToPitch(Math.max(36, bassMidi)),
        duration: note.duration,
        velocity: Math.max(50, note.velocity - 10),
        time: note.time,
        instrument: "bass",
      })
    );
  }

  return { soprano, alto, tenor, bass, chords };
}

export function melodyLength(context: HarmonyContext): number {
  return context.melody?.length ?? 0;
}

export function defaultContext(key: string, melody?: Note[]): HarmonyContext {
  return { key, melody };
}

export function scoreFromAnalysis(
  chordCount: number,
  hasCadence: boolean,
  balance: number
): number {
  const base = chordCount > 0 ? 40 : 0;
  const cadenceBonus = hasCadence ? 30 : 0;
  const balanceScore = Math.min(30, balance);
  return Math.min(100, base + cadenceBonus + balanceScore);
}

export type RomanResolver = (
  note: Note,
  scale: number[],
  system: IHarmonySystem,
  context: HarmonyContext
) => string;
