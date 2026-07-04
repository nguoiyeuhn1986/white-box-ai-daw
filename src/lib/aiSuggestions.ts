import { analyzeTheme } from "@/lib/analyzeTheme";
import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import type {
  GlobalSettings,
  MixerLevels,
  Note,
  Tracks,
} from "@/types/music";
import type { AiSuggestion, AiSuggestionKind } from "@/types/aiSuggestions";

/** Base suggestion from rule engine — enriched by unifiedAiSuggestions */
export type AiSuggestionDraft = Omit<
  AiSuggestion,
  "category" | "measureRange" | "confidence" | "actionSummary" | "reasonBullets"
>;

const DOMINANT_BY_TONIC: Record<string, string> = {
  C: "G",
  G: "D",
  D: "A",
  A: "E",
  E: "B",
  B: "F#",
  F: "C",
  Bb: "F",
  Eb: "Bb",
  Ab: "Eb",
  Am: "E",
  Em: "B",
  Bm: "F#",
  Dm: "A",
  Gm: "D",
  Cm: "G",
};

export interface AiSuggestionsInput {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  mixerLevels: MixerLevels;
}

export interface SuggestionApplyState {
  tracks: Tracks;
  measureChords: Record<number, string>;
  mixerLevels: MixerLevels;
  globalSettings: GlobalSettings;
  timeSignature: string;
}

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function familyCount(tracks: Tracks, family: keyof Tracks): number {
  return tracks[family].filter((n) => n.velocity > 0).length;
}

function chordEntries(measureChords: Record<number, string>) {
  return Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord)
    .sort((a, b) => a.measure - b.measure);
}

function hasAuthenticCadence(
  measureChords: Record<number, string>,
  detectedKey: string
): boolean {
  const entries = chordEntries(measureChords);
  if (entries.length < 2) return false;
  const tonic = detectedKey.replace("m", "");
  const dominant = DOMINANT_BY_TONIC[detectedKey] ?? DOMINANT_BY_TONIC[tonic] ?? "G";
  const last = entries[entries.length - 1].chord.toUpperCase();
  const prev = entries[entries.length - 2].chord.toUpperCase();
  return (
    prev.startsWith(dominant.toUpperCase()) &&
    last.startsWith(tonic.toUpperCase())
  );
}

function mixerSpread(levels: MixerLevels): number {
  const vals = [levels.strings, levels.woodwinds, levels.brass, levels.percussion];
  return Math.max(...vals) - Math.min(...vals);
}

function repetitionScore(strings: Note[]): number {
  const sorted = [...strings]
    .filter((n) => n.velocity > 0)
    .sort((a, b) => a.time - b.time);
  if (sorted.length < 8) return 0;

  const motifLen = 4;
  const motifs: string[] = [];
  for (let i = 0; i <= sorted.length - motifLen; i++) {
    motifs.push(
      sorted
        .slice(i, i + motifLen)
        .map((n) => n.pitch)
        .join(",")
    );
  }
  const counts = new Map<string, number>();
  for (const m of motifs) {
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  return Math.max(...counts.values(), 0);
}

function earliestPercussionBeat(tracks: Tracks): number | null {
  const hits = tracks.percussion.filter((n) => n.velocity > 0);
  if (hits.length === 0) return null;
  return Math.min(...hits.map((n) => n.time));
}

function abruptTransition(measureChords: Record<number, string>): boolean {
  const entries = chordEntries(measureChords);
  if (entries.length < 2) return false;
  for (let i = 1; i < entries.length; i++) {
    const a = entries[i - 1].chord.charAt(0).toUpperCase();
    const b = entries[i].chord.charAt(0).toUpperCase();
    if (a !== b && !entries[i].chord.includes("7")) return true;
  }
  return false;
}

function climaxVelocity(tracks: Tracks): number {
  const notes = allPitched(tracks);
  if (notes.length === 0) return 0;
  const end = Math.max(...notes.map((n) => n.time + n.duration));
  const start = Math.min(...notes.map((n) => n.time));
  const threshold = start + (end - start) * 0.75;
  const climaxNotes = notes.filter((n) => n.time >= threshold);
  if (climaxNotes.length === 0) return 0;
  return climaxNotes.reduce((s, n) => s + n.velocity, 0) / climaxNotes.length;
}

export function generateAiSuggestions(input: AiSuggestionsInput): AiSuggestionDraft[] {
  const pitched = allPitched(input.tracks);
  const analysis = analyzeTheme(pitched);
  const detectedKey = analysis.suggestedKey;
  const total = pitched.length || 1;
  const brassShare = familyCount(input.tracks, "brass") / total;
  const suggestions: AiSuggestionDraft[] = [];

  if (
    pitched.length > 0 &&
    chordEntries(input.measureChords).length >= 2 &&
    !hasAuthenticCadence(input.measureChords, detectedKey)
  ) {
    suggestions.push({
      id: "improve_cadence",
      kind: "improve_cadence",
      title: "Strong Cadence",
      stars: 5,
      preview: `V → I cadence in ${detectedKey}`,
      explain:
        "Final chords do not form an authentic cadence — the ending may feel unresolved.",
      reason:
        "Hai hợp âm cuối chưa tạo cadence xác lập (V → I). Phần kết có thể thiếu cảm giác giải quyết.",
      expectedImprovement:
        "Gán hợp âm dominant ở ô áp chót và tonic ở ô cuối để kết rõ ràng hơn.",
    });
  }

  const tonic = detectedKey.replace("m", "");
  const isMajor = !detectedKey.endsWith("m");
  if (
    isMajor &&
    pitched.length > 0 &&
    chordEntries(input.measureChords).length >= 2 &&
    !Object.values(input.measureChords).some((c) => /m|min|dim/i.test(c))
  ) {
    suggestions.push({
      id: "borrow_iv_chord",
      kind: "borrow_iv_chord",
      title: "Borrow iv chord",
      stars: 5,
      preview: `Borrowed ${tonic === "C" ? "Fm" : `${tonic}m`} color mid-phrase`,
      explain:
        "A borrowed minor iv adds chromatic color and expressive weight before returning to the tonic area.",
      reason: "Thiếu sắc thái iv mượn từ song song minor — đoạn giữa có thể phẳng hòa âm.",
      expectedImprovement:
        "Chèn hợp âm iv mượn (minor iv) vào giữa cụm để tăng cảm xúc trước khi giải quyết.",
    });
  }

  if (pitched.length > 4 && mixerSpread(input.mixerLevels) < 18) {
    suggestions.push({
      id: "increase_orchestral_contrast",
      kind: "increase_orchestral_contrast",
      title: "Improve Brass Balance",
      stars: 4,
      preview: "Mixer: strings ↑ · brass ↓",
      explain:
        "Mixer levels are clustered — the orchestra lacks light-and-shade between families.",
      reason:
        "Mức mixer các bè đang gần nhau — dàn nhạc nghe đồng đều, ít lớp sáng–tối.",
      expectedImprovement:
        "Tăng dây/gỗ, giảm đồng/gõ để tạo vùng sáng và nền tối rõ hơn.",
    });
  }

  if (
    familyCount(input.tracks, "brass") >= 3 &&
    (brassShare > 0.28 || input.mixerLevels.brass > 72)
  ) {
    suggestions.push({
      id: "reduce_brass_density",
      kind: "reduce_brass_density",
      title: "Improve Brass Balance",
      stars: 4,
      preview: `Brass ~${Math.round(brassShare * 100)}% · thin doubles`,
      explain: `Brass occupies ~${Math.round(brassShare * 100)}% of notes or runs hot on the mixer — melody may be covered.`,
      reason: `Bè đồng chiếm ~${Math.round(brassShare * 100)}% nốt hoặc mixer cao — dễ che giai điệu.`,
      expectedImprovement:
        "Giảm velocity và mixer đồng, tỉa bớt nốt trùng để bố cục thoáng hơn.",
    });
  }

  if (pitched.length >= 6 && climaxVelocity(input.tracks) < 82) {
    suggestions.push({
      id: "strengthen_climax",
      kind: "strengthen_climax",
      title: "Strengthen Climax",
      stars: 4,
      preview: "Velocity boost in final quarter",
      explain:
        "The last 25% of material averages low dynamics — the ending lacks a clear climax.",
      reason:
        "Đoạn cuối (25% thời lượng) có dynamics trung bình thấp — thiếu nhấn kết.",
      expectedImprovement:
        "Tăng velocity ở đoạn cuối để tạo cao trào rõ ràng hơn.",
    });
  }

  const percStart = earliestPercussionBeat(input.tracks);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  if (percStart !== null && percStart < measureBeats * 0.5) {
    suggestions.push({
      id: "delay_percussion",
      kind: "delay_percussion",
      title: "Delay Climax",
      stars: 3,
      preview: `Percussion enters at beat ${percStart.toFixed(1)} → shift +1 bar`,
      explain:
        "Percussion enters early and can steal focus from the opening thematic statement.",
      reason: `Gõ xuất hiện sớm (beat ${percStart.toFixed(1)}) — có thể lấn át mở đầu.`,
      expectedImprovement:
        "Dời toàn bộ nốt gõ sang sau ~1 ô để mở bài trong hơn.",
    });
  }

  if (
    chordEntries(input.measureChords).length >= 2 &&
    abruptTransition(input.measureChords)
  ) {
    suggestions.push({
      id: "improve_transition",
      kind: "improve_transition",
      title: "Better Modulation",
      stars: 4,
      preview: "Bridge chord between distant key areas",
      explain:
        "Abrupt chord jumps between measures weaken phrase continuity.",
      reason:
        "Có nhảy hợp âm đột ngột giữa các ô — chuyển đoạn chưa mượt.",
      expectedImprovement:
        "Chèn hợp âm chuyển (ii hoặc V) giữa hai ô để liên kết hòa âm.",
    });
  }

  if (repetitionScore(input.tracks.strings) >= 3) {
    suggestions.push({
      id: "avoid_excessive_repetition",
      kind: "avoid_excessive_repetition",
      title: "Vary Repetition",
      stars: 3,
      preview: "Transpose repeated motif +2 semitones",
      explain:
        "The same four-note cell repeats too often on strings — listener fatigue risk.",
      reason:
        "Cùng một cụm 4 nốt lặp lại nhiều lần trên bè dây — dễ gây mệt mỏi.",
      expectedImprovement:
        "Biến tấu lần lặp thứ hai (dịch cao độ) để giữ nhận diện nhưng thêm mới mẻ.",
    });
  }

  return suggestions;
}

function cloneTracks(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

function detectedKeyFromState(state: SuggestionApplyState): string {
  return analyzeTheme(allPitched(state.tracks)).suggestedKey;
}

export function applyAiSuggestion(
  kind: AiSuggestionKind,
  state: SuggestionApplyState
): SuggestionApplyState {
  const next: SuggestionApplyState = {
    tracks: cloneTracks(state.tracks),
    measureChords: { ...state.measureChords },
    mixerLevels: { ...state.mixerLevels },
    globalSettings: { ...state.globalSettings },
    timeSignature: state.timeSignature,
  };

  const { measureBeats } = parseTimeSignature(state.timeSignature);
  const pitched = allPitched(next.tracks);
  const totalSpan =
    pitched.length > 0
      ? Math.max(...pitched.map((n) => n.time + n.duration)) -
        Math.min(...pitched.map((n) => n.time))
      : measureBeats * 4;

  switch (kind) {
    case "strong_cadence":
    case "improve_cadence": {
      const key = detectedKeyFromState(state);
      const tonic = key.replace("m", "");
      const isMinor = key.endsWith("m");
      const dominant = DOMINANT_BY_TONIC[key] ?? DOMINANT_BY_TONIC[tonic] ?? "G";
      const entries = chordEntries(next.measureChords);
      const lastMeasure =
        entries.length > 0
          ? entries[entries.length - 1].measure
          : Math.max(0, getMeasureCount(pitched, measureBeats, 2) - 1);
      const penultimate = Math.max(0, lastMeasure - 1);
      next.measureChords[penultimate] = dominant;
      next.measureChords[lastMeasure] = isMinor ? `${tonic}m` : tonic;
      break;
    }
    case "increase_orchestral_contrast":
      next.mixerLevels = {
        strings: 92,
        woodwinds: 78,
        brass: 42,
        percussion: 50,
      };
      break;
    case "improve_brass_balance":
    case "reduce_brass_density": {
      next.mixerLevels = { ...next.mixerLevels, brass: 48 };
      let pitchedIdx = 0;
      next.tracks.brass = next.tracks.brass.map((n) => {
        if (n.velocity <= 0) return n;
        pitchedIdx++;
        if (pitchedIdx % 2 === 0) {
          return { ...n, velocity: 0 };
        }
        return {
          ...n,
          velocity: Math.max(35, Math.round(n.velocity * 0.75)),
        };
      });
      break;
    }
    case "strengthen_climax": {
      const notes = allPitched(next.tracks);
      if (notes.length === 0) break;
      const start = Math.min(...notes.map((n) => n.time));
      const threshold = start + totalSpan * 0.75;
      const boost = (notes: Note[]) =>
        notes.map((n) =>
          n.velocity > 0 && n.time >= threshold
            ? { ...n, velocity: Math.min(115, n.velocity + 18) }
            : n
        );
      next.tracks = {
        strings: boost(next.tracks.strings),
        woodwinds: boost(next.tracks.woodwinds),
        brass: boost(next.tracks.brass),
        percussion: boost(next.tracks.percussion),
      };
      break;
    }
    case "delay_climax":
    case "delay_percussion": {
      const shift = measureBeats;
      next.tracks.percussion = next.tracks.percussion.map((n) =>
        n.velocity > 0 ? { ...n, time: n.time + shift } : n
      );
      break;
    }
    case "better_modulation":
    case "improve_transition": {
      const entries = chordEntries(next.measureChords);
      if (entries.length >= 2) {
        const a = entries[entries.length - 2];
        const b = entries[entries.length - 1];
        const bridgeMeasure = a.measure + Math.max(1, Math.floor((b.measure - a.measure) / 2));
        const key = detectedKeyFromState(state);
        const tonic = key.replace("m", "");
        const bridge = key.endsWith("m") ? `${tonic}dim` : "Dm";
        next.measureChords[bridgeMeasure] = bridge;
      }
      break;
    }
    case "borrow_iv_chord": {
      const entries = chordEntries(next.measureChords);
      const key = detectedKeyFromState(state);
      const tonic = key.replace("m", "");
      const targetMeasure =
        entries.length > 0
          ? entries[Math.floor(entries.length / 2)].measure
          : 2;
      const borrowed =
        key.endsWith("m") ? `${tonic}dim` : `${tonic === "C" ? "F" : tonic}m`;
      next.measureChords[targetMeasure] = borrowed;
      break;
    }
    case "avoid_excessive_repetition": {
      const strings = [...next.tracks.strings]
        .filter((n) => n.velocity > 0)
        .sort((a, b) => a.time - b.time);
      if (strings.length < 8) break;

      const motifLen = 4;
      const firstMotif = strings
        .slice(0, motifLen)
        .map((n) => n.pitch)
        .join(",");

      for (let i = motifLen; i <= strings.length - motifLen; i++) {
        const pattern = strings
          .slice(i, i + motifLen)
          .map((n) => n.pitch)
          .join(",");
        if (pattern === firstMotif) {
          const ids = new Set(strings.slice(i, i + motifLen).map((n) => n.id));
          next.tracks.strings = next.tracks.strings.map((n) =>
            ids.has(n.id)
              ? { ...n, pitch: transposePitchStep(n.pitch, 2) }
              : n
          );
          break;
        }
      }
      break;
    }
  }

  return next;
}

function transposePitchStep(pitch: string, semitones: number): string {
  const midi = parsePitch(pitch);
  const match = pitch.match(/^([A-G]#?)(\d)$/);
  const octave = match ? parseInt(match[2], 10) : 4;
  const newMidi = midi + semitones;
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const name = names[((newMidi % 12) + 12) % 12];
  const newOctave = Math.floor(newMidi / 12) - 1;
  return `${name}${Math.min(7, Math.max(2, newOctave || octave))}`;
}

export function compositionFingerprint(input: AiSuggestionsInput): string {
  const pitched = allPitched(input.tracks);
  return JSON.stringify({
    n: pitched.length,
    s: familyCount(input.tracks, "strings"),
    b: familyCount(input.tracks, "brass"),
    p: familyCount(input.tracks, "percussion"),
    c: Object.keys(input.measureChords).length,
    m: input.mixerLevels,
  });
}
