import { analyzeTheme } from "@/lib/analyzeTheme";
import { parseTimeSignature } from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import { tempoWordFromBpm } from "@/lib/tempoOptions";
import {
  extractMotifNotes,
  extractPhraseNotes,
} from "@/lib/themeLibrary";
import type { TempoWord } from "@/lib/tempoOptions";
import { HarmonicTensionEngine, HarmonicSimilarityEngine } from "@/harmony";
import type { HarmonySystemId } from "@/harmony/types";
import { RUNTIME_SYSTEM_LABELS } from "@/lib/harmonyPanel";
import type {
  GlobalSettings,
  Note,
  Tracks,
} from "@/types/music";
import type { MusicIntelligenceSnapshot } from "@/types/musicIntelligence";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";

const NOTE_VI: Record<string, string> = {
  C: "Đô",
  "C#": "Đô thăng",
  D: "Rê",
  "D#": "Rê thăng",
  E: "Mi",
  F: "Fa",
  "F#": "Fa thăng",
  G: "Sol",
  "G#": "Sol thăng",
  A: "La",
  "A#": "La thăng",
  B: "Si",
  Bb: "Si giáng",
  Db: "Đô thăng",
  Eb: "Mi giáng",
  Ab: "La giáng",
};

const TEMPO_VI: Record<TempoWord, string> = {
  Largo: "Largo — rất chậm",
  Adagio: "Adagio — chậm",
  Andante: "Andante — đi bộ",
  Moderato: "Moderato — vừa phải",
  Allegro: "Allegro — nhanh",
  Vivace: "Vivace — sôi nổi",
  Presto: "Presto — rất nhanh",
};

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

export interface MusicIntelligenceInput {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  tempoWord: TempoWord;
  leitmotif: string | null;
  themeLibrary: ThemeLibraryEntry[];
  harmonySystemId?: HarmonySystemId;
}

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function stringsPitched(tracks: Tracks): Note[] {
  return tracks.strings.filter((n) => n.velocity > 0);
}

function formatKeyVi(detected: string): { key: string; mode: string } {
  const isMinor = detected.endsWith("m");
  const tonic = detected.replace("m", "");
  const tonicVi = NOTE_VI[tonic] ?? tonic;
  return {
    key: `${tonicVi} ${isMinor ? "thứ" : "trưởng"}`,
    mode: isMinor ? "Thứ (minor)" : "Trưởng (major)",
  };
}

function describePhrase(notes: Note[]): string {
  if (notes.length === 0) return "Chưa có cụm nhạc";
  const sorted = [...notes].sort((a, b) => a.time - b.time);
  const span =
    sorted[sorted.length - 1].time +
    sorted[sorted.length - 1].duration -
    sorted[0].time;
  const pitches = sorted
    .slice(0, 6)
    .map((n) => n.pitch)
    .join(" → ");
  return `${notes.length} nốt · ${span.toFixed(1)} phách · ${pitches}`;
}

function describeTheme(strings: Note[], measureBeats: number): string {
  if (strings.length === 0) return "Chưa hình thành chủ đề";
  const span = computeSpan(strings);
  const measures = Math.max(1, Math.ceil(span / measureBeats));
  const range = pitchRange(strings);

  if (strings.length < 4) return `Mô-típ sơ khai · ${strings.length} nốt`;
  if (strings.length < 8 || measures < 2) {
    return `Cụm giai điệu · ${strings.length} nốt · ${measures} ô`;
  }
  if (strings.length < 16) {
    return `Chủ đề đang phát triển · ${strings.length} nốt · quãng ${range} nửa cung`;
  }
  return `Chủ đề hoàn chỉnh · ${strings.length} nốt · ${measures} ô · quãng ${range} nửa cung`;
}

function computeSpan(notes: Note[]): number {
  if (notes.length === 0) return 0;
  return (
    Math.max(...notes.map((n) => n.time + n.duration)) -
    Math.min(...notes.map((n) => n.time))
  );
}

function pitchRange(notes: Note[]): number {
  if (notes.length === 0) return 0;
  const midis = notes.map((n) => parsePitch(n.pitch));
  return Math.max(...midis) - Math.min(...midis);
}

function describeHarmony(measureChords: Record<number, string>): string {
  const entries = Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord)
    .sort((a, b) => a.measure - b.measure);

  if (entries.length === 0) return "Chưa gán hợp âm";
  const unique = [...new Set(entries.map((e) => e.chord))];
  const progression = entries.map((e) => e.chord).join(" – ");
  return `${unique.length} loại · ${progression}`;
}

function describeCadence(
  measureChords: Record<number, string>,
  detectedKey: string
): string {
  const entries = Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord)
    .sort((a, b) => a.measure - b.measure);

  if (entries.length < 2) return "Chưa đủ dữ liệu cadence";

  const tonic = detectedKey.replace("m", "");
  const isMinor = detectedKey.endsWith("m");
  const dominant = DOMINANT_BY_TONIC[detectedKey] ?? DOMINANT_BY_TONIC[tonic] ?? "G";
  const last = entries[entries.length - 1].chord.toUpperCase();
  const prev = entries[entries.length - 2].chord.toUpperCase();
  const tonicMatch = last.startsWith(tonic.toUpperCase());
  const domMatch = prev.startsWith(dominant.toUpperCase());

  if (domMatch && tonicMatch) {
    return isMinor
      ? "Cadence xác lập thứ (V → i)"
      : "Cadence xác lập trưởng (V → I)";
  }
  if (tonicMatch) return "Kết thúc trên phân hệ I";
  if (last.includes("7") || prev.includes("7")) {
    return "Cadence hủy / chưa giải quyết (hợp âm 7)";
  }
  return `Tiến hành ${prev} → ${last}`;
}

function computeComplexity(notes: Note[], tracks: Tracks): number {
  if (notes.length === 0) return 0;

  const polyphony = maxPolyphony(notes);
  const families = [
    tracks.strings,
    tracks.woodwinds,
    tracks.brass,
    tracks.percussion,
  ].filter((f) => f.some((n) => n.velocity > 0)).length;

  const durations = new Set(notes.map((n) => n.duration.toFixed(2)));
  const range = pitchRange(notes);
  const density = Math.min(100, notes.length * 4);

  const score =
    Math.min(30, polyphony * 10) +
    Math.min(25, families * 6) +
    Math.min(20, durations.size * 4) +
    Math.min(15, range / 2) +
    Math.min(10, density / 10);

  return Math.round(Math.min(100, score));
}

function maxPolyphony(notes: Note[]): number {
  const events: { time: number; delta: number }[] = [];
  for (const note of notes) {
    events.push({ time: note.time, delta: 1 });
    events.push({ time: note.time + note.duration, delta: -1 });
  }
  events.sort((a, b) => a.time - b.time || b.delta - a.delta);

  let current = 0;
  let max = 0;
  for (const ev of events) {
    current += ev.delta;
    max = Math.max(max, current);
  }
  return max;
}

function computeSimilarity(
  motif: Note[],
  themeLibrary: ThemeLibraryEntry[]
): number {
  if (motif.length === 0 || themeLibrary.length === 0) return 0;

  const engine = new HarmonicSimilarityEngine();
  const { best } = engine.compareThemeToLibrary(
    { notes: motif },
    themeLibrary.map((e) => ({
      id: e.id,
      name: e.name,
      notes: e.sourceMotif,
    }))
  );

  return best?.result.score ?? 0;
}

function describeEmotion(
  leitmotif: string | null,
  mode: string,
  tempo: number,
  avgVelocity: number
): string {
  const parts: string[] = [];

  if (leitmotif === "U buồn") parts.push("buồn, trầm");
  else if (leitmotif === "Kịch tính") parts.push("kịch tính, căng thẳng");
  else if (leitmotif === "Vui") parts.push("tươi sáng, nhẹ nhàng");

  if (mode.includes("Thứ")) parts.push("sắc thái thứ");
  else parts.push("sắc thái trưởng");

  if (tempo < 80) parts.push("nhịp chậm");
  else if (tempo > 130) parts.push("nhịp nhanh");
  else parts.push("nhịp vừa");

  if (avgVelocity < 55) parts.push("nhẹ (piano)");
  else if (avgVelocity > 85) parts.push("mạnh (forte)");

  const label =
    leitmotif ??
    (mode.includes("Thứ") ? "Trầm lắng" : "Cân bằng");

  return `${label} — ${parts.join(", ")}`;
}

function describeBalance(tracks: Tracks): string {
  const families = [
    { label: "Dây", notes: tracks.strings },
    { label: "Gỗ", notes: tracks.woodwinds },
    { label: "Đồng", notes: tracks.brass },
    { label: "Gõ", notes: tracks.percussion },
  ];

  const counts = families.map((f) => ({
    label: f.label,
    count: f.notes.filter((n) => n.velocity > 0).length,
  }));
  const total = counts.reduce((s, c) => s + c.count, 0);
  if (total === 0) return "Chưa phân bổ bè";

  return counts
    .filter((c) => c.count > 0)
    .map((c) => `${c.label} ${Math.round((c.count / total) * 100)}%`)
    .join(" · ");
}

function describeTexture(notes: Note[]): string {
  if (notes.length === 0) return "Trống";
  const poly = maxPolyphony(notes);
  if (poly <= 1) return "Đơn thanh (monophonic)";
  if (poly === 2) return "Đồng thanh nhẹ (2 lớp)";
  if (poly <= 4) return "Đa thanh vừa (homophonic)";
  return `Dày đặc — tối đa ${poly} nốt đồng thời`;
}

function describeRegister(notes: Note[]): string {
  if (notes.length === 0) return "Chưa xác định";
  const midis = notes.map((n) => parsePitch(n.pitch));
  const low = Math.min(...midis);
  const high = Math.max(...midis);
  const avg = midis.reduce((a, b) => a + b, 0) / midis.length;

  const band =
    avg < 55 ? "thấp" : avg < 67 ? "trung bình" : "cao";
  const lowPitch = midiToName(low);
  const highPitch = midiToName(high);
  return `${band} (${lowPitch}–${highPitch})`;
}

function midiToName(midi: number): string {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(midi / 12) - 1;
  return `${names[((midi % 12) + 12) % 12]}${octave}`;
}

export function analyzeMusicIntelligence(
  input: MusicIntelligenceInput
): MusicIntelligenceSnapshot {
  const pitched = allPitched(input.tracks);
  const strings = stringsPitched(input.tracks);
  const themeAnalysis = analyzeTheme(pitched.length ? pitched : strings);
  const detected = themeAnalysis.suggestedKey;
  const { key, mode } = formatKeyVi(detected);
  const { measureBeats } = parseTimeSignature(input.timeSignature);

  const phraseNotes = extractPhraseNotes(strings);
  const motifNotes = extractMotifNotes(strings);

  const tempoBpm = input.globalSettings.tempo || themeAnalysis.suggestedTempo;
  const word = input.tempoWord || tempoWordFromBpm(tempoBpm);
  const tempo = `${tempoBpm} BPM · ${TEMPO_VI[word]}`;

  const avgVelocity =
    pitched.length > 0
      ? pitched.reduce((s, n) => s + n.velocity, 0) / pitched.length
      : 70;

  const similarityEngine = new HarmonicSimilarityEngine();
  const libraryMatch = similarityEngine.compareThemeToLibrary(
    { notes: motifNotes },
    input.themeLibrary.map((e) => ({
      id: e.id,
      name: e.name,
      notes: e.sourceMotif,
    }))
  );
  const similarity = libraryMatch.best?.result.score ?? computeSimilarity(motifNotes, input.themeLibrary);

  const internalTheme =
    motifNotes.length > 0 && phraseNotes.length > 0
      ? similarityEngine.compareThemes(
          { notes: motifNotes },
          { notes: phraseNotes }
        )
      : null;

  const repetitionRisk =
    libraryMatch.best?.result.repetitionRisk ??
    internalTheme?.repetitionRisk ??
    "low";
  const variationHint =
    internalTheme && internalTheme.score < 45
      ? `Motif→phrase: biến đổi ${internalTheme.variation}% — ${internalTheme.guidanceVi}`
      : libraryMatch.best?.result.guidanceVi ??
        internalTheme?.guidanceVi ??
        "Chưa đủ dữ liệu để đánh giá lặp lại.";

  const systemLabel = input.harmonySystemId
    ? RUNTIME_SYSTEM_LABELS[input.harmonySystemId]
    : "Cổ điển (CPP)";
  const chordLine = describeHarmony(input.measureChords);
  const tensionAnalysis = new HarmonicTensionEngine().analyze({
    key: detected,
    measureChords: input.measureChords,
    harmonySystemId: input.harmonySystemId,
  });

  return {
    key,
    mode,
    tempo,
    phrase: describePhrase(phraseNotes),
    theme: describeTheme(strings, measureBeats),
    harmony: `${systemLabel} · ${chordLine}`,
    cadence: describeCadence(input.measureChords, detected),
    complexity: computeComplexity(pitched, input.tracks),
    similarity,
    emotion: describeEmotion(
      input.leitmotif,
      mode,
      tempoBpm,
      avgVelocity
    ),
    balance: describeBalance(input.tracks),
    texture: describeTexture(pitched),
    register: describeRegister(pitched.length ? pitched : strings),
    confidence: Math.round(themeAnalysis.confidence * 100),
    tension: `Căng thẳng ${Math.round(tensionAnalysis.avgTension)} · Hấp dẫn tonic ${Math.round(tensionAnalysis.tonalGravity)} · Bất ổn ${Math.round(tensionAnalysis.instability)}`,
    climaxHint: tensionAnalysis.guidanceVi,
    repetitionRisk:
      repetitionRisk === "high"
        ? "Cao — nguy cơ lặp"
        : repetitionRisk === "moderate"
          ? "Vừa — còn liên hệ chủ đề"
          : "Thấp — khác biệt rõ",
    variationHint,
  };
}
