import { analyzeTheme } from "@/lib/analyzeTheme";
import { generateHarmonization } from "@/lib/generateHarmonization";
import { orchestrate } from "@/lib/orchestrate";
import { createNote, type Note, type Tracks } from "@/types/music";

export interface MockAIInput {
  text: string;
  density: number;
  year: number;
  style: string;
  leitmotif?: string;
}

const STYLE_SCALES: Record<string, string[]> = {
  dramatic: ["E4", "G4", "A4", "B4", "D5", "E5"],
  happy: ["C4", "E4", "G4", "A4", "C5"],
  sad: ["A3", "C4", "D4", "E4", "G4"],
  dune: ["D3", "F3", "G3", "A3", "C4", "D4", "F4", "A4"],
  default: ["C4", "D4", "E4", "G4", "A4"],
};

function detectStyle(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("dune") || lower.includes("cao trào")) return "dune";
  if (lower.includes("vui") || lower.includes("happy")) return "happy";
  if (lower.includes("buồn") || lower.includes("sad")) return "sad";
  if (lower.includes("kịch") || lower.includes("dramatic")) return "dramatic";
  return "default";
}

function densityToNoteCount(density: number): number {
  if (density < 30) return 8;
  if (density < 60) return 14;
  if (density < 80) return 20;
  return 28;
}

function buildTheme(input: MockAIInput): Note[] {
  const styleKey = detectStyle(
    `${input.text} ${input.style} ${input.leitmotif ?? ""}`
  );
  const scale = STYLE_SCALES[styleKey] ?? STYLE_SCALES.default;
  const noteCount = densityToNoteCount(input.density);
  const eraFactor = input.year < 1900 ? 1.4 : input.year > 2000 ? 0.8 : 1;
  const baseDuration = 0.5 * eraFactor;
  const theme: Note[] = [];

  for (let i = 0; i < noteCount; i++) {
    theme.push(
      createNote({
        pitch: scale[i % scale.length],
        duration: baseDuration * (i % 3 === 0 ? 2 : 1),
        velocity: 68 + (i % 5) * 4,
        time: i * baseDuration * 0.9,
        instrument: styleKey === "dune" ? "oboe" : "violin",
      })
    );
  }

  return theme;
}

/** Inject out-of-range notes so Constraint Checker can demo fixes. */
function injectStressNotes(tracks: Tracks, styleKey: string): Tracks {
  if (styleKey !== "dune" && styleKey !== "dramatic") return tracks;

  return {
    ...tracks,
    woodwinds: [
      ...tracks.woodwinds,
      createNote({
        pitch: "C8",
        duration: 1,
        velocity: 75,
        time: 2,
        instrument: "flute",
      }),
    ],
    brass: [
      ...tracks.brass,
      createNote({
        pitch: "C2",
        duration: 0.5,
        velocity: 90,
        time: 4,
        instrument: "trumpet",
      }),
    ],
  };
}

/**
 * Mock AI: Text + Density → multi-track Note arrays (Text-to-MIDI JSON flow).
 */
export async function mockAIGenerate(input: MockAIInput): Promise<Tracks> {
  const styleKey = detectStyle(
    `${input.text} ${input.style} ${input.leitmotif ?? ""}`
  );
  const theme = buildTheme(input);
  const analysis = analyzeTheme(theme);
  const harmony = generateHarmonization(theme, analysis.suggestedKey);

  let tracks = await orchestrate(
    theme,
    harmony,
    input.density,
    input.style || styleKey
  );

  tracks = injectStressNotes(tracks, styleKey);
  return tracks;
}

export async function mockCallAndResponse(
  selectedNotes: Note[]
): Promise<Note[]> {
  if (selectedNotes.length === 0) return [];

  const maxTime = Math.max(...selectedNotes.map((n) => n.time + n.duration));
  const ORDER = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  return selectedNotes.map((note, i) => {
    const match = note.pitch.match(/^([A-G]#?)(\d)$/);
    const midi = match
      ? (parseInt(match[2], 10) + 1) * 12 +
        ORDER.indexOf(match[1]) +
        (i % 2 === 0 ? 4 : 7)
      : 60;
    const pitch = `${ORDER[midi % 12]}${Math.floor(midi / 12) - 1}`;

    return createNote({
      pitch,
      duration: note.duration,
      velocity: Math.max(40, note.velocity - 12),
      time: maxTime + 0.5 + note.time * 0.5,
      instrument: note.instrument,
      track: note.track === "strings" ? "woodwinds" : "strings",
    });
  });
}

export function getDensityLabel(density: number): string {
  if (density < 30) return "Minimalist — Piano + Solo";
  if (density > 80) return "Full Symphony";
  return "Chamber Ensemble";
}
