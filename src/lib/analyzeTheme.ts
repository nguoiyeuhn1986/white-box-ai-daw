import { detectKey, parsePitch } from "@/lib/pitchUtils";
import type { Note, ThemeAnalysis } from "@/types/music";

export function analyzeTheme(notes: Note[]): ThemeAnalysis {
  if (notes.length === 0) {
    return { suggestedKey: "C", suggestedTempo: 120, confidence: 0 };
  }

  const suggestedKey = detectKey(notes);

  const intervals: number[] = [];
  const sorted = [...notes].sort((a, b) => a.time - b.time);
  for (let i = 1; i < sorted.length; i++) {
    intervals.push(sorted[i].time - sorted[i - 1].time);
  }

  const avgInterval =
    intervals.length > 0
      ? intervals.reduce((a, b) => a + b, 0) / intervals.length
      : 1;

  let suggestedTempo = 120;
  if (avgInterval < 0.5) suggestedTempo = 140;
  else if (avgInterval < 1) suggestedTempo = 120;
  else if (avgInterval < 2) suggestedTempo = 96;
  else suggestedTempo = 72;

  const pitchRange =
    Math.max(...notes.map((n) => parsePitch(n.pitch))) -
    Math.min(...notes.map((n) => parsePitch(n.pitch)));
  const confidence = Math.min(1, notes.length / 8) * (pitchRange > 5 ? 1 : 0.7);

  return { suggestedKey, suggestedTempo, confidence };
}
