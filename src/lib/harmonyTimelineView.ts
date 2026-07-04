import { RomanNumeralEngine } from "@/harmony";
import {
  detectMeasureCadence,
  formatChordSubLabel,
} from "@/lib/chordTimelineDisplay";
import { buildHarmonicTimeline } from "@/lib/harmonicTimeline";
import {
  buildHarmonyTimelineFrameworkSnapshot,
  detectCadenceLabel,
} from "@/lib/harmonyTimelineFramework";
import { parallelMotionLabel } from "@/lib/inspectorContextAnalysis";
import { buildTensionCurve, fillMeasureChords } from "@/lib/tensionCurve";
import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import type { HarmonyTimelineMeasureCell, HarmonyTimelineModel } from "@/types/harmonyTimeline";
import type { Note, Tracks } from "@/types/music";
import type { HarmonySystemId } from "@/harmony/types";

const rn = new RomanNumeralEngine();

export interface BuildHarmonyTimelineModelInput {
  tracks: Tracks;
  measureChords: Record<number, string>;
  timeSignature: string;
  homeKey: string;
  harmonySystemId: HarmonySystemId;
  activeMeasure?: number | null;
}

function melodyNotes(tracks: Tracks): Note[] {
  return [...tracks.strings]
    .filter((n) => n.velocity > 0)
    .sort((a, b) => a.time - b.time);
}

function voiceLeadingScoreForMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number
): number {
  const start = measure * measureBeats;
  const end = start + measureBeats;
  const inMeasure = notes.filter((n) => n.time >= start && n.time < end);
  if (inMeasure.length < 2) return 75;
  let largeLeaps = 0;
  for (let i = 1; i < inMeasure.length; i++) {
    const interval = Math.abs(
      parsePitchClass(inMeasure[i]!.pitch) - parsePitchClass(inMeasure[i - 1]!.pitch)
    );
    if (interval > 7) largeLeaps++;
  }
  return Math.max(40, 90 - largeLeaps * 12);
}

function parsePitchClass(pitch: string): number {
  const match = pitch.match(/^([A-G])(#|b)?/);
  if (!match) return 0;
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  let name = match[1] + (match[2] ?? "");
  if (name.includes("b")) {
    const flatMap: Record<string, string> = {
      Bb: "A#",
      Eb: "D#",
      Ab: "G#",
      Db: "C#",
      Gb: "F#",
    };
    name = flatMap[name.slice(0, 2)] ?? name;
  }
  const idx = names.indexOf(name);
  return idx >= 0 ? idx : 0;
}

function detectSecondaryDominant(chord: string, key: string): string | null {
  if (chord.includes("/")) {
    const bass = chord.split("/")[1]?.trim();
    return bass ? `V/${bass}` : "Secondary V";
  }
  try {
    const analysis = rn.analyzeChordSymbol(chord, key);
    if (analysis.function === "D" && !analysis.isDiatonic) {
      return analysis.roman || "Sec. Dom.";
    }
  } catch {
    /* skip */
  }
  return null;
}

function detectModalMixture(chord: string, key: string): string | null {
  try {
    const analysis = rn.analyzeChordSymbol(chord, key);
    if (!analysis.isDiatonic && analysis.quality === "minor" && key.endsWith("major") === false) {
      return "Modal color";
    }
    if (!analysis.isDiatonic && /b|m/i.test(chord) && !key.endsWith("m")) {
      return "Modal interchange";
    }
  } catch {
    /* skip */
  }
  return null;
}

function detectBorrowed(chord: string, key: string): string | null {
  try {
    const analysis = rn.analyzeChordSymbol(chord, key);
    if (!analysis.isDiatonic) {
      if (/iv|bIV/i.test(analysis.roman)) return "Borrowed iv";
      return "Borrowed";
    }
  } catch {
    /* skip */
  }
  return null;
}

function buildWarnings(
  cell: Omit<HarmonyTimelineMeasureCell, "warnings">,
  isWeakTension: boolean
): string[] {
  const warnings: string[] = [];
  if (isWeakTension) warnings.push("Weak tension");
  if (cell.voiceLeadingScore < 60) warnings.push("Voice leading");
  if (cell.parallelMotion === "Parallel motion detected") {
    warnings.push("Parallel motion");
  }
  if (cell.borrowed) warnings.push("Chromatically altered");
  if (cell.secondaryDominant) warnings.push("Secondary dominant");
  return warnings;
}

export function buildHarmonyTimelineModel(
  input: BuildHarmonyTimelineModelInput
): HarmonyTimelineModel {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const pitched = melodyNotes(input.tracks);
  const measureCount = Math.max(
    4,
    getMeasureCount(pitched, measureBeats, 8),
    Object.keys(input.measureChords).length
  );

  const filled = fillMeasureChords(measureCount, input.measureChords, input.homeKey);
  const harmonic = buildHarmonicTimeline({
    tracks: input.tracks,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    homeKey: input.homeKey,
  });

  const framework = buildHarmonyTimelineFrameworkSnapshot({
    key: input.homeKey,
    harmonySystemId: input.harmonySystemId,
    measureChords: input.measureChords,
    tracks: input.tracks,
    timeSignature: input.timeSignature,
    activeMeasure: input.activeMeasure,
  });

  const tensionCurve = buildTensionCurve({
    tracks: input.tracks,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    homeKey: input.homeKey,
  });
  const tensionByMeasure = new Map(
    tensionCurve.points.map((p) => [p.measure, p.musicalTension])
  );

  const cells: HarmonyTimelineMeasureCell[] = [];

  for (let m = 0; m < measureCount; m++) {
    const chord = filled[m] ?? "";
    const prev = m > 0 ? filled[m - 1] ?? null : null;
    const roman = formatChordSubLabel(chord, input.homeKey, "roman");
    const functional = formatChordSubLabel(chord, input.homeKey, "functional");
    const jazz = chord || "—";

    const cadence = detectMeasureCadence(m, prev, chord, input.homeKey);

    const modEvent = harmonic.events.find(
      (e) =>
        e.measure === m &&
        (e.type === "modulation" || e.type === "key_change")
    );

    const vlScore = voiceLeadingScoreForMeasure(pitched, m, measureBeats);
    const parallel =
      m > 0
        ? parallelMotionLabel(input.tracks, m - 1, m, measureBeats)
        : null;

    const partial = {
      measure: m,
      chord,
      roman,
      functional,
      jazz,
      secondaryDominant: detectSecondaryDominant(chord, input.homeKey),
      modalMixture: detectModalMixture(chord, input.homeKey),
      borrowed: detectBorrowed(chord, input.homeKey),
      modulation: modEvent?.label ?? null,
      cadence,
      tension: tensionByMeasure.get(m) ?? 20,
      voiceLeadingScore: vlScore,
      parallelMotion: parallel === "—" ? null : parallel,
    };

    const isWeak =
      tensionCurve.weakMeasures.includes(m) || partial.tension < 35;
    cells.push({
      ...partial,
      warnings: buildWarnings(partial, isWeak),
    });
  }

  const romans = cells.map((c) => c.roman).filter((r) => r && r !== "—");
  const cadenceLabel = detectCadenceLabel(romans);

  return {
    homeKey: input.homeKey,
    measureCount,
    cells,
    globalVoiceLeadingScore: framework.voiceLeadingScore,
    globalVoiceLeadingLabel: framework.voiceLeadingLabel,
    modulationSummary: framework.currentModulation,
    suggestionTags: [
      ...framework.nextSuggestionChips,
      cadenceLabel !== "—" ? `Cadence: ${cadenceLabel}` : "",
    ].filter(Boolean),
  };
}

export function displayLabelForCell(
  cell: HarmonyTimelineMeasureCell,
  mode: import("@/types/harmonyTimeline").HarmonyDisplayMode
): string {
  if (mode === "roman") return cell.roman;
  if (mode === "functional") return cell.functional;
  return cell.jazz;
}
