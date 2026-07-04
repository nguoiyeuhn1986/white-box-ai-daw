import { HarmonicTensionEngine, VoiceLeadingAfterTranspositionEngine } from "@/harmony";
import { RomanNumeralEngine } from "@/harmony";
import {
  detectCadenceLabel,
  voiceLeadingLabelFromStatus,
  voiceLeadingStatusFromScore,
} from "@/lib/harmonyTimelineFramework";
import { generateHarmonization } from "@/lib/generateHarmonization";
import { analyzeMusicIntelligence } from "@/lib/musicIntelligence";
import { parsePitch, pitchToMidi } from "@/lib/pitchUtils";
import type { Note, TrackFamily, Tracks } from "@/types/music";
import type { ProjectNode } from "@/types/projectExplorer";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";
import type { InspectorAiSuggestion } from "@/types/compositionInspector";

const rn = new RomanNumeralEngine();

export function chordExtensionsLabel(symbol: string): string {
  const match = symbol.match(
    /(maj7|m7b5|dim7|hdim7|m7|7|9|11|13|sus4|sus2|add9|Δ)/i
  );
  return match ? match[0] : "Triad";
}

export function enharmonicLabel(pitchOrChord: string): string {
  const flat = pitchOrChord.match(/^([A-G])b(\d)?$/);
  if (flat) {
    const sharpPc: Record<string, string> = {
      Cb: "B",
      Db: "C#",
      Eb: "D#",
      Gb: "F#",
      Ab: "G#",
      Bb: "A#",
    };
    const alt = sharpPc[`${flat[1]}b`];
    if (alt) return `${pitchOrChord} ≡ ${alt}${flat[2] ?? ""}`;
  }
  return pitchOrChord.includes("b") || pitchOrChord.includes("#")
    ? "Enharmonic equivalents available"
    : "—";
}

export function parallelMotionLabel(tracks: Tracks, start: number, end: number, measureBeats: number): string {
  const intervals: number[] = [];
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    const inRange = tracks[family]
      .filter((n) => n.velocity > 0)
      .filter((n) => {
        const m = Math.floor(n.time / measureBeats);
        return m >= start && m <= end;
      })
      .sort((a, b) => a.time - b.time);
    for (let i = 1; i < inRange.length; i++) {
      intervals.push(parsePitch(inRange[i]!.pitch) - parsePitch(inRange[i - 1]!.pitch));
    }
  }
  if (intervals.length < 2) return "—";
  const parallel = intervals.filter((v) => Math.abs(v) === Math.abs(intervals[0]!)).length;
  const ratio = parallel / intervals.length;
  if (ratio >= 0.7) return "Parallel motion detected";
  if (ratio <= 0.3) return "Contrary / oblique";
  return "Mixed motion";
}

export function chordResolutionLabel(
  measureChords: Record<number, string>,
  measure: number,
  key: string
): string {
  const curr = measureChords[measure]?.trim();
  const next = measureChords[measure + 1]?.trim();
  if (!curr || !next) return "—";
  try {
    const currRoman = rn.analyzeChordSymbol(curr, key).roman;
    const nextRoman = rn.analyzeChordSymbol(next, key).roman;
    if (/V/i.test(currRoman) && /^I/i.test(nextRoman)) return "Resolves to tonic";
    if (/V/i.test(currRoman) && /^vi/i.test(nextRoman)) return "Deceptive resolution";
    if (/vii/i.test(currRoman) && /^I/i.test(nextRoman)) return "Leading-tone resolution";
    return `→ ${next} (${nextRoman})`;
  } catch {
    return next ? `→ ${next}` : "—";
  }
}

export function cadenceAtMeasure(
  measureChords: Record<number, string>,
  measure: number,
  key: string
): string {
  const entries = Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord && e.measure <= measure)
    .sort((a, b) => a.measure - b.measure)
    .slice(-4);
  if (entries.length < 2) return "—";
  const romans = entries.map((e) => {
    try {
      return rn.analyzeChordSymbol(e.chord, key).roman;
    } catch {
      return e.chord;
    }
  });
  return detectCadenceLabel(romans);
}

export function notesInMeasureRange(
  tracks: Tracks,
  start: number,
  end: number,
  measureBeats: number
): Note[] {
  const out: Note[] = [];
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    for (const note of tracks[family]) {
      if (note.velocity <= 0) continue;
      const measure = Math.floor(note.time / measureBeats);
      if (measure >= start && measure <= end) out.push(note);
    }
  }
  return out;
}

export function phraseComplexityScore(notes: Note[]): number {
  if (notes.length === 0) return 0;
  const pitches = notes.map((n) => parsePitch(n.pitch));
  const range = Math.max(...pitches) - Math.min(...pitches);
  const unique = new Set(pitches.map((p) => p % 12)).size;
  return Math.min(100, Math.round(range * 2 + unique * 4 + notes.length * 0.5));
}

export function tensionCurveLabel(
  measureChords: Record<number, string>,
  start: number,
  end: number,
  key: string
): string {
  const engine = new HarmonicTensionEngine();
  const points: string[] = [];
  for (let m = start; m <= end; m++) {
    const chord = measureChords[m]?.trim();
    if (!chord) continue;
    try {
      const t = engine.analyze({
        key,
        measureChords: { [m]: chord },
        tracks: { strings: [], woodwinds: [], brass: [], percussion: [] },
        timeSignature: "4/4",
      });
      const level = t.instability > 60 ? "↑" : t.instability > 35 ? "→" : "↓";
      points.push(`m${m + 1}${level}`);
    } catch {
      points.push(`m${m + 1}?`);
    }
  }
  return points.length > 0 ? points.join(" ") : "—";
}

export function themeLibraryMatch(
  themeLibrary: ThemeLibraryEntry[],
  node: ProjectNode
): ThemeLibraryEntry | undefined {
  return themeLibrary.find(
    (t) => t.id === node.id || t.themeLineName === node.name || t.name === node.name
  );
}

export function themeVariationCount(
  themeLibrary: ThemeLibraryEntry[],
  entry?: ThemeLibraryEntry
): number {
  if (!entry?.themeGroupId) return entry ? 1 : 0;
  return themeLibrary.filter((t) => t.themeGroupId === entry.themeGroupId).length;
}

export function themeTypeLabel(node: ProjectNode, entry?: ThemeLibraryEntry): string {
  if (entry?.style) return entry.style;
  if (/theme\s*a/i.test(node.name)) return "Primary theme";
  if (/theme\s*b/i.test(node.name)) return "Secondary theme";
  return "Thematic section";
}

export function developmentMapLabel(node: ProjectNode): string {
  const phrases = node.children.filter((c) => c.type === "phrase");
  const motifs = node.children.filter((c) => c.type === "motif");
  const parts: string[] = [];
  if (phrases.length) parts.push(`${phrases.length} phrase${phrases.length === 1 ? "" : "s"}`);
  if (motifs.length) parts.push(`${motifs.length} motif${motifs.length === 1 ? "" : "s"}`);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function keyAreasInRange(
  measureChords: Record<number, string>,
  start: number,
  end: number,
  defaultKey: string
): string {
  const keys = new Set<string>([defaultKey]);
  for (let m = start; m <= end; m++) {
    const chord = measureChords[m]?.trim();
    if (!chord) continue;
    try {
      const analysis = rn.analyzeChordSymbol(chord, defaultKey);
      if (!analysis.isDiatonic) keys.add(`${chord} (chromatic)`);
    } catch {
      /* skip */
    }
  }
  return [...keys].join(" · ");
}

export function uniqueInstrumentsInRange(
  tracks: Tracks,
  start: number,
  end: number,
  measureBeats: number
): string {
  const ids = new Set<string>();
  for (const note of notesInMeasureRange(tracks, start, end, measureBeats)) {
    if (note.instrument) ids.add(note.instrument);
  }
  if (ids.size === 0) return "—";
  return `${ids.size} parts · ${[...ids].slice(0, 4).join(", ")}${ids.size > 4 ? "…" : ""}`;
}

export function movementThemeCount(node: ProjectNode): number {
  let count = 0;
  const walk = (n: ProjectNode) => {
    if (n.type === "theme") count++;
    for (const c of n.children) walk(c);
  };
  for (const child of node.children) walk(child);
  return count;
}

export function movementProgressLabel(step: import("@/types/music").WorkflowStep): string {
  const order = ["COMPOSE", "HARMONY", "COUNTERPOINT", "ORCHESTRATION", "MIX", "EXPORT"];
  const idx = order.indexOf(step);
  if (idx < 0) return "—";
  return `${Math.round(((idx + 1) / order.length) * 100)}% · ${step}`;
}

export function notePlaybackLabel(note: Note, tempo: number): string {
  const seconds = ((note.duration * 60) / tempo).toFixed(2);
  return `${note.instrument} · ${seconds}s @ ${tempo} BPM`;
}

export function noteMidiLabel(pitch: string): string {
  return String(pitchToMidi(pitch));
}

export function measureVoiceLeadingScore(
  tracks: Tracks,
  measure: number,
  measureBeats: number,
  key: string
): number {
  const notes = notesInMeasureRange(tracks, Math.max(0, measure - 1), measure + 1, measureBeats);
  if (notes.length < 2) return 75;
  const melody = [...notes].sort((a, b) => a.time - b.time);
  const harm = generateHarmonization(melody, key);
  const vl = new VoiceLeadingAfterTranspositionEngine().analyze(harm, key);
  return Math.round(vl.score ?? 70);
}

export function buildContextAiSuggestions(
  contextKind: import("@/types/compositionInspector").InspectorContextKind,
  scores?: { harmony?: number; counterpoint?: number; complexity?: number }
): InspectorAiSuggestion[] {
  const suggestions: InspectorAiSuggestion[] = [];

  if (contextKind === "note") {
    suggestions.push({
      id: "note-voice-leading",
      title: "Smooth voice leading",
      detail: "Transpose this pitch to the nearest chord tone in the current harmony.",
    });
  }

  if (contextKind === "chord") {
    suggestions.push({
      id: "chord-secondary-dominant",
      title: "Secondary dominant",
      detail: "Approach the next chord with a V/V or applied dominant.",
    });
    suggestions.push({
      id: "chord-improve-resolution",
      title: "Improve resolution",
      detail: "Voice-lead to the expected tonic or deceptive target.",
    });
  }

  if (contextKind === "measure") {
    suggestions.push({
      id: "measure-validation",
      title: "Validate measure",
      detail: "Check harmony, voice leading, and orchestration for this bar.",
    });
  }

  if (contextKind === "phrase" || contextKind === "theme") {
    if ((scores?.harmony ?? 100) < 70) {
      suggestions.push({
        id: "phrase-harmony",
        title: "Strengthen cadence",
        detail: "Add a clearer V–I or deceptive cadence at the phrase end.",
      });
    }
    if ((scores?.counterpoint ?? 100) < 65) {
      suggestions.push({
        id: "phrase-counterpoint",
        title: "Balance voices",
        detail: "Reduce parallel fifths and widen registral spacing.",
      });
    }
  }

  if (contextKind === "movement") {
    suggestions.push({
      id: "movement-development",
      title: "Development section",
      detail: "Fragment the main theme and sequence it through related keys.",
    });
  }

  return suggestions;
}

export function analyzePhraseIntelligence(
  tracks: Tracks,
  measureChords: Record<number, string>,
  timeSignature: string,
  themeLibrary: ThemeLibraryEntry[],
  leitmotif: string | null,
  harmonySystemId: import("@/harmony/types").HarmonySystemId | undefined,
  globalSettings: { key: string; tempo: number },
  tempoWord: import("@/lib/tempoOptions").TempoWord,
  start: number,
  end: number,
  measureBeats: number
) {
  const notes = notesInMeasureRange(tracks, start, end, measureBeats);
  const intelligence = analyzeMusicIntelligence({
    tracks,
    globalSettings,
    measureChords,
    timeSignature,
    tempoWord,
    leitmotif,
    themeLibrary,
    harmonySystemId,
  });

  const melody = [...tracks.strings]
    .filter((n) => n.velocity > 0)
    .sort((a, b) => a.time - b.time);
  let counterpointScore = 70;
  let voiceLeading = "—";
  if (melody.length >= 2) {
    const harm = generateHarmonization(melody, globalSettings.key);
    const vl = new VoiceLeadingAfterTranspositionEngine().analyze(harm, globalSettings.key);
    counterpointScore = vl.score ?? 70;
    voiceLeading = voiceLeadingLabelFromStatus(voiceLeadingStatusFromScore(vl.score));
  }

  const tension = new HarmonicTensionEngine().analyze({
    key: globalSettings.key,
    measureChords,
    tracks,
    timeSignature,
  });

  return {
    complexity: phraseComplexityScore(notes) || intelligence.complexity,
    harmonyScore: Math.round(100 - tension.instability * 0.5),
    counterpointScore: Math.round(counterpointScore),
    voiceLeading,
    tensionLevel: Math.round(tension.instability),
  };
}
