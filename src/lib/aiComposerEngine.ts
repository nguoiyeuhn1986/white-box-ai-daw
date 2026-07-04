import { analyzeTheme } from "@/lib/analyzeTheme";
import { generateHarmonization } from "@/lib/generateHarmonization";
import { mockAIGenerate } from "@/lib/mockAI";
import { orchestrate } from "@/lib/orchestrate";
import { HarmonicTensionEngine, HarmonicSimilarityEngine } from "@/harmony";
import type {
  AiComposerGoal,
  AiComposerResult,
  AiComposerSettings,
} from "@/types/aiComposer";
import {
  createNote,
  type GlobalSettings,
  type Note,
  type Tracks,
  type WorkflowStep,
} from "@/types/music";

export interface AiComposerInput {
  goal: AiComposerGoal;
  instruction: string;
  settings: AiComposerSettings;
  tracks: Tracks;
  globalSettings: GlobalSettings;
  leitmotif: string | null;
  measureChords?: Record<number, string>;
  regenerate?: boolean;
}

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function themeNotes(tracks: Tracks): Note[] {
  return tracks.strings.filter((n) => n.velocity > 0);
}

export function effectiveDensity(settings: AiComposerSettings): number {
  return Math.round(
    Math.min(100, Math.max(10, settings.instrumentDensity * 0.6 + settings.complexity * 0.4))
  );
}

function styleFromSettings(
  settings: AiComposerSettings,
  leitmotif: string | null,
  instruction: string
): string {
  if (leitmotif === "U buồn") return "sad cinematic";
  if (leitmotif === "Kịch tính") return "dramatic symphonic";
  if (leitmotif === "Vui") return "happy";
  if (instruction.toLowerCase().includes("epic")) return "epic";
  return settings.style;
}

function mapCreativityToDurationFactor(creativity: number): number {
  return 0.7 + (creativity / 100) * 0.8;
}

function continueTheme(
  notes: Note[],
  settings: AiComposerSettings,
  instruction: string,
  regenerate?: boolean
): Note[] {
  if (notes.length === 0) return notes;
  const maxEnd = Math.max(...notes.map((n) => n.time + n.duration));
  const seed = [...notes].sort((a, b) => a.time - b.time);
  const factor = mapCreativityToDurationFactor(settings.creativity);
  const extra = Math.max(2, Math.round((settings.complexity / 100) * 8));
  const added: Note[] = [];

  for (let i = 0; i < extra; i++) {
    const ref = seed[i % seed.length];
    const shift = regenerate ? (i % 3) - 1 : 0;
    const match = ref.pitch.match(/^([A-G]#?)(\d)$/);
    const pitch = match
      ? `${match[1]}${Math.min(7, Math.max(2, parseInt(match[2], 10) + shift))}`
      : ref.pitch;

    added.push(
      createNote({
        pitch,
        duration: ref.duration * factor,
        velocity: ref.velocity,
        time: maxEnd + i * 0.5,
        instrument: ref.instrument,
        track: "strings",
      })
    );
  }

  void instruction;
  return [...notes, ...added];
}

function developTheme(notes: Note[], settings: AiComposerSettings): Note[] {
  if (notes.length === 0) return notes;
  const developed = notes.flatMap((n, i) => {
    const variants: Note[] = [n];
    if (i % 2 === 0 && settings.creativity > 40) {
      variants.push(
        createNote({
          ...n,
          id: undefined,
          pitch: n.pitch.replace(/(\d)$/, (_, o) => String(Math.min(7, +o + 1))),
          time: n.time + n.duration * 0.5,
          velocity: Math.min(127, n.velocity + 8),
        })
      );
    }
    return variants;
  });
  return developed;
}

function simplifyTracks(tracks: Tracks): Tracks {
  const thin = (notes: Note[]) =>
    notes
      .filter((n) => n.velocity > 0)
      .filter((_, i) => i % 2 === 0)
      .map((n) => ({ ...n, velocity: Math.max(40, n.velocity - 15) }));

  return {
    strings: thin(tracks.strings),
    woodwinds: thin(tracks.woodwinds).slice(0, Math.ceil(tracks.woodwinds.length / 2)),
    brass: thin(tracks.brass).slice(0, Math.ceil(tracks.brass.length / 2)),
    percussion: thin(tracks.percussion).slice(0, 1),
  };
}

function dramaticize(tracks: Tracks): Tracks {
  const boost = (notes: Note[]) =>
    notes.map((n) => ({
      ...n,
      velocity: Math.min(127, n.velocity + 22),
      duration: n.duration * 1.1,
    }));
  return {
    strings: boost(tracks.strings),
    woodwinds: boost(tracks.woodwinds),
    brass: boost(tracks.brass),
    percussion: boost(tracks.percussion),
  };
}

function emotionalize(tracks: Tracks, leitmotif: string | null): Tracks {
  const soften = leitmotif === "U buồn";
  const map = (notes: Note[]) =>
    notes.map((n) => ({
      ...n,
      velocity: soften
        ? Math.max(35, n.velocity - 10)
        : Math.min(110, n.velocity + 6),
      duration: n.duration * (soften ? 1.25 : 1.05),
    }));
  return {
    strings: map(tracks.strings),
    woodwinds: map(tracks.woodwinds),
    brass: map(tracks.brass),
    percussion: map(tracks.percussion),
  };
}

function buildExplanation(
  goal: AiComposerGoal,
  before: number,
  after: number,
  key: string,
  tempo: number,
  instruction: string
): { explanation: string; summary: string } {
  const delta = after - before;
  const summary = `${AI_GOAL_SUMMARY[goal]} · ${after} notes · ${key} @ ${tempo} BPM`;
  const explanation = [
    `Goal: ${goal.replace(/_/g, " ").toLowerCase()}.`,
    instruction.trim()
      ? `Instruction applied: “${instruction.trim().slice(0, 120)}${instruction.length > 120 ? "…" : ""}”.`
      : "No extra instruction — used motif and advanced settings.",
    `Material changed from ${before} to ${after} pitched notes (${delta >= 0 ? "+" : ""}${delta}).`,
    `Harmonic center suggested at ${key}, tempo ${tempo} BPM.`,
    AI_GOAL_HINT[goal],
  ].join(" ");
  return { explanation, summary };
}

const AI_GOAL_SUMMARY: Record<AiComposerGoal, string> = {
  COMPOSE: "New material composed from scratch",
  CONTINUE: "Phrase extended from existing motif",
  DEVELOP: "Motif developed with variations",
  HARMONIZE: "Harmonic voices added",
  REHARMONIZE: "Chord plan refreshed",
  ORCHESTRATE: "Full orchestral layout",
  SIMPLIFY: "Texture thinned",
  MAKE_MORE_DRAMATIC: "Dynamics intensified",
  MAKE_MORE_EPIC: "Epic orchestral scale",
  MAKE_MORE_EMOTIONAL: "Expressive shaping applied",
};

const AI_GOAL_HINT: Record<AiComposerGoal, string> = {
  COMPOSE: "Review the motif on the notation staff and refine in the Theme stage.",
  CONTINUE: "New notes were appended after your last phrase.",
  DEVELOP: "Parallel motion and rhythmic variants were added.",
  HARMONIZE: "Inner voices follow the detected key center.",
  REHARMONIZE: "Harmony was recomputed with higher creativity weight.",
  ORCHESTRATE: "Families were populated according to instrument density.",
  SIMPLIFY: "Every other event was removed for clarity.",
  MAKE_MORE_DRAMATIC: "Velocities and durations were boosted.",
  MAKE_MORE_EPIC: "Symphonic density and brass/percussion weight increased.",
  MAKE_MORE_EMOTIONAL: "Leitmotif color influenced dynamics and length.",
};

const GOAL_TO_STEP: Partial<Record<AiComposerGoal, WorkflowStep>> = {
  COMPOSE: "MOTIF",
  CONTINUE: "PHRASE",
  DEVELOP: "THEME",
  HARMONIZE: "HARMONY",
  REHARMONIZE: "HARMONY",
  ORCHESTRATE: "ORCHESTRATION",
  SIMPLIFY: "THEME",
  MAKE_MORE_DRAMATIC: "MOVEMENT",
  MAKE_MORE_EPIC: "SYMPHONY",
  MAKE_MORE_EMOTIONAL: "THEME",
};

export async function executeAiComposer(
  input: AiComposerInput
): Promise<AiComposerResult> {
  const {
    goal,
    instruction,
    settings,
    tracks: incoming,
    globalSettings,
    leitmotif,
    regenerate,
  } = input;

  const density = effectiveDensity(settings);
  const style = styleFromSettings(settings, leitmotif, instruction);
  const beforeCount = allPitched(incoming).length;
  let tracks: Tracks = { ...incoming };
  let key = globalSettings.key;
  let tempo = globalSettings.tempo;

  const mockInput = {
    text: instruction || "symphonic theme",
    density,
    year: globalSettings.year,
    style,
    leitmotif: leitmotif ?? undefined,
  };

  switch (goal) {
    case "COMPOSE": {
      tracks = await mockAIGenerate({
        ...mockInput,
        text: instruction || mockInput.text,
      });
      break;
    }
    case "CONTINUE": {
      const theme = themeNotes(tracks);
      const extended =
        theme.length > 0
          ? continueTheme(theme, settings, instruction, regenerate)
          : (await mockAIGenerate(mockInput)).strings;
      tracks = { ...tracks, strings: extended };
      break;
    }
    case "DEVELOP": {
      const theme = themeNotes(tracks);
      tracks = {
        ...tracks,
        strings:
          theme.length > 0 ? developTheme(theme, settings) : tracks.strings,
      };
      if (theme.length === 0) {
        tracks = await mockAIGenerate(mockInput);
      }
      break;
    }
    case "HARMONIZE":
    case "REHARMONIZE": {
      let theme = themeNotes(tracks);
      if (theme.length === 0) {
        tracks = await mockAIGenerate(mockInput);
        theme = tracks.strings;
      }
      const analysis = analyzeTheme(theme);
      key = analysis.suggestedKey;
      tempo = analysis.suggestedTempo;
      const harmony = generateHarmonization(theme, key);
      const orch = await orchestrate(
        theme,
        harmony,
        density,
        goal === "REHARMONIZE" ? `${style} reharm` : style
      );
      tracks = orch;
      break;
    }
    case "ORCHESTRATE":
    case "MAKE_MORE_EPIC": {
      let theme = themeNotes(tracks);
      if (theme.length === 0) {
        tracks = await mockAIGenerate(mockInput);
        theme = tracks.strings;
      }
      const analysis = analyzeTheme(theme);
      key = analysis.suggestedKey;
      tempo = analysis.suggestedTempo;
      const harmony = generateHarmonization(theme, key);
      tracks = await orchestrate(
        theme,
        harmony,
        goal === "MAKE_MORE_EPIC" ? Math.min(100, density + 15) : density,
        goal === "MAKE_MORE_EPIC" ? "epic" : style
      );
      break;
    }
    case "SIMPLIFY":
      tracks = simplifyTracks(tracks);
      break;
    case "MAKE_MORE_DRAMATIC":
      tracks = dramaticize(tracks);
      break;
    case "MAKE_MORE_EMOTIONAL":
      tracks = emotionalize(tracks, leitmotif);
      break;
    default:
      tracks = incoming;
  }

  if (regenerate && goal === "COMPOSE") {
    tracks = await mockAIGenerate({
      ...mockInput,
      text: `${instruction} variation ${Date.now() % 1000}`,
    });
  }

  const analysis = analyzeTheme([
    ...tracks.strings,
    ...tracks.woodwinds,
  ]);
  key = analysis.suggestedKey;
  tempo = analysis.suggestedTempo;

  const tensionEngine = new HarmonicTensionEngine();
  const baseChords =
    input.measureChords ??
    ({ 0: "C", 1: "F", 2: "G", 3: "C" } as Record<number, string>);
  let measureChords: Record<number, string> | undefined;
  let tensionGuidance: string | undefined;

  const tensionAwareGoals: AiComposerGoal[] = [
    "MAKE_MORE_DRAMATIC",
    "MAKE_MORE_EPIC",
    "REHARMONIZE",
    "HARMONIZE",
  ];

  if (tensionAwareGoals.includes(goal)) {
    const tension = tensionEngine.analyze({ key, measureChords: baseChords });
    tensionGuidance = tension.guidanceEn;
    if (
      tension.climax.shouldBuildClimax &&
      tension.climax.recommendedMeasure !== null
    ) {
      measureChords = tensionEngine.suggestClimaxChords(
        baseChords,
        key,
        tension.climax.recommendedMeasure
      );
    }
  }

  const similarityEngine = new HarmonicSimilarityEngine();
  const developGoals: AiComposerGoal[] = ["CONTINUE", "DEVELOP", "COMPOSE"];
  let similarityGuidance: string | undefined;
  if (developGoals.includes(goal)) {
    const beforeTheme = themeNotes(incoming);
    const afterTheme = themeNotes(tracks);
    if (beforeTheme.length > 0 && afterTheme.length > 0) {
      const sim = similarityEngine.compareThemes(
        { notes: beforeTheme },
        { notes: afterTheme }
      );
      if (sim.repetitionRisk === "high") {
        similarityGuidance =
          "High similarity to prior material — consider more variation in contour or rhythm.";
      } else if (sim.repetitionRisk === "low") {
        similarityGuidance =
          `Strong variation (${sim.variation}%) — material is sufficiently distinct.`;
      }
    }
  }

  const afterCount = allPitched(tracks).length;
  const { explanation, summary } = buildExplanation(
    goal,
    beforeCount,
    afterCount,
    key,
    tempo,
    instruction
  );

  const fullExplanation = [
    explanation,
    tensionGuidance ? `Harmonic tension: ${tensionGuidance}` : null,
    similarityGuidance ? `Similarity: ${similarityGuidance}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    tracks,
    explanation: fullExplanation,
    summary,
    suggestedStep: GOAL_TO_STEP[goal],
    measureChords,
    tensionGuidance,
  };
}

export function explainCurrentScore(
  tracks: Tracks,
  goal: AiComposerGoal,
  lastSummary: string | null
): string {
  const total = allPitched(tracks).length;
  const families = (["strings", "woodwinds", "brass", "percussion"] as const).filter(
    (f) => tracks[f].some((n) => n.velocity > 0)
  );
  return [
    lastSummary ?? "No generation run yet in this session.",
    `Current score: ${total} notes across ${families.length} families (${families.join(", ") || "none"}).`,
    `Last goal context: ${AI_GOAL_SUMMARY[goal]}.`,
    families.length < 4
      ? "Tip: run Orchestrate or Make More Epic to fill all sections."
      : "Ensemble is populated — refine in the notation editor or export.",
  ].join(" ");
}
