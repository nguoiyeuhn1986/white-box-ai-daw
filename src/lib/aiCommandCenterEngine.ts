import { executeAiComposer } from "@/lib/aiComposerEngine";
import { executePipelineStage } from "@/lib/aiPipeline";
import { applyAiSuggestion } from "@/lib/aiSuggestions";
import { cloneTracks } from "@/lib/themeLibrary";
import { midiToPitch, pitchToMidi } from "@/lib/pitchUtils";
import { useMusicStore } from "@/store/useMusicStore";
import type {
  AiCommandCompareSnapshot,
  AiCommandDefinition,
  AiCommandId,
  AiCommandVariation,
} from "@/types/aiCommandCenter";
import { AI_COMMAND_BY_ID } from "@/types/aiCommandCenter";
import type { Note, TrackFamily, Tracks } from "@/types/music";

const SEMITONE_SHIFTS = [0, 2, -2, 5, -5, 7];

function noteCounts(tracks: Tracks): Record<string, number> {
  return {
    strings: tracks.strings.filter((n) => n.velocity > 0).length,
    woodwinds: tracks.woodwinds.filter((n) => n.velocity > 0).length,
    brass: tracks.brass.filter((n) => n.velocity > 0).length,
    percussion: tracks.percussion.filter((n) => n.velocity > 0).length,
  };
}

function transposeTracks(tracks: Tracks, semitones: number): Tracks {
  const shift = (notes: Note[]) =>
    notes.map((n) => {
      if (n.velocity <= 0) return n;
      const midi = pitchToMidi(n.pitch) + semitones;
      return { ...n, pitch: midiToPitch(midi) };
    });
  return {
    strings: shift(tracks.strings),
    woodwinds: shift(tracks.woodwinds),
    brass: shift(tracks.brass),
    percussion: shift(tracks.percussion),
  };
}

function emphasizeFamily(tracks: Tracks, family: TrackFamily, factor = 1.15): Tracks {
  const boost = (notes: Note[]) =>
    notes.map((n) =>
      n.velocity > 0
        ? { ...n, velocity: Math.min(127, Math.round(n.velocity * factor)) }
        : n
    );
  const damp = (notes: Note[]) =>
    notes.map((n) =>
      n.velocity > 0
        ? { ...n, velocity: Math.max(1, Math.round(n.velocity * 0.85)) }
        : n
    );

  return {
    strings:
      family === "strings" ? boost(tracks.strings) : damp(tracks.strings),
    woodwinds:
      family === "woodwinds" ? boost(tracks.woodwinds) : damp(tracks.woodwinds),
    brass: family === "brass" ? boost(tracks.brass) : damp(tracks.brass),
    percussion:
      family === "percussion"
        ? boost(tracks.percussion)
        : damp(tracks.percussion),
  };
}

function previewText(tracks: Tracks, summary: string): string {
  const counts = noteCounts(tracks);
  const total =
    counts.strings + counts.woodwinds + counts.brass + counts.percussion;
  return `${summary} · ${total} notes (str ${counts.strings} · ww ${counts.woodwinds} · br ${counts.brass})`;
}

async function runCommandHandler(
  command: AiCommandDefinition,
  variationIndex: number
): Promise<{
  tracks: Tracks;
  measureChords?: Record<number, string>;
  summary: string;
  explain: string;
}> {
  const state = useMusicStore.getState();
  const instruction = `${command.defaultInstruction ?? command.label} · variation ${variationIndex + 1}`;
  const pipelineInput = {
    instruction,
    settings: state.aiComposerSettings,
    tracks: cloneTracks(state.tracks),
    globalSettings: state.globalSettings,
    leitmotif: state.leitmotif,
    measureChords: state.measureChords,
  };

  if (command.handler === "transpose") {
    const semitones = SEMITONE_SHIFTS[variationIndex % SEMITONE_SHIFTS.length] ?? 2;
    const tracks = transposeTracks(pipelineInput.tracks, semitones);
    return {
      tracks,
      measureChords: pipelineInput.measureChords,
      summary: `Transposed ${semitones >= 0 ? "+" : ""}${semitones} semitones`,
      explain: `All pitched material shifted by ${semitones} semitones.`,
    };
  }

  if (command.handler === "cadence-fix") {
    const patched = applyAiSuggestion("improve_cadence", {
      tracks: pipelineInput.tracks,
      measureChords: pipelineInput.measureChords,
      globalSettings: pipelineInput.globalSettings,
      mixerLevels: state.mixerLevels,
      timeSignature: state.timeSignature,
    });
    return {
      tracks: patched.tracks,
      measureChords: patched.measureChords,
      summary: "Strong V–I cadence on phrase ending",
      explain: "Dominant–tonic cadence applied to closing measures.",
    };
  }

  if (command.handler === "balance-orchestra") {
    const patched = applyAiSuggestion("increase_orchestral_contrast", {
      tracks: pipelineInput.tracks,
      measureChords: pipelineInput.measureChords,
      globalSettings: pipelineInput.globalSettings,
      mixerLevels: state.mixerLevels,
      timeSignature: state.timeSignature,
    });
    return {
      tracks: patched.tracks,
      measureChords: patched.measureChords,
      summary: "Orchestral contrast rebalanced",
      explain: "Strings lifted, brass thinned for clearer balance.",
    };
  }

  if (command.handler === "family-strings") {
    const result = await executeAiComposer({
      goal: "ORCHESTRATE",
      instruction,
      settings: pipelineInput.settings,
      tracks: pipelineInput.tracks,
      globalSettings: pipelineInput.globalSettings,
      leitmotif: pipelineInput.leitmotif,
      measureChords: pipelineInput.measureChords,
      regenerate: variationIndex > 0,
    });
    return {
      tracks: emphasizeFamily(result.tracks, "strings"),
      measureChords: result.measureChords,
      summary: result.summary,
      explain: result.explanation,
    };
  }

  if (command.handler === "family-brass") {
    const result = await executeAiComposer({
      goal: "ORCHESTRATE",
      instruction,
      settings: pipelineInput.settings,
      tracks: pipelineInput.tracks,
      globalSettings: pipelineInput.globalSettings,
      leitmotif: pipelineInput.leitmotif,
      measureChords: pipelineInput.measureChords,
      regenerate: variationIndex > 0,
    });
    return {
      tracks: emphasizeFamily(result.tracks, "brass"),
      measureChords: result.measureChords,
      summary: result.summary,
      explain: result.explanation,
    };
  }

  if (command.handler === "family-woodwinds") {
    const result = await executeAiComposer({
      goal: "ORCHESTRATE",
      instruction,
      settings: pipelineInput.settings,
      tracks: pipelineInput.tracks,
      globalSettings: pipelineInput.globalSettings,
      leitmotif: pipelineInput.leitmotif,
      measureChords: pipelineInput.measureChords,
      regenerate: variationIndex > 0,
    });
    return {
      tracks: emphasizeFamily(result.tracks, "woodwinds"),
      measureChords: result.measureChords,
      summary: result.summary,
      explain: result.explanation,
    };
  }

  if (command.handler === "family-choir") {
    const result = await executeAiComposer({
      goal: "ORCHESTRATE",
      instruction: `${instruction} · choir ensemble`,
      settings: pipelineInput.settings,
      tracks: pipelineInput.tracks,
      globalSettings: pipelineInput.globalSettings,
      leitmotif: pipelineInput.leitmotif,
      measureChords: pipelineInput.measureChords,
      regenerate: variationIndex > 0,
    });
    const choirish = {
      ...result.tracks,
      strings: result.tracks.strings.map((n) =>
        n.velocity > 0 ? { ...n, instrument: "string_ensemble_1" } : n
      ),
    };
    return {
      tracks: emphasizeFamily(choirish, "strings", 1.08),
      measureChords: result.measureChords,
      summary: "Choir-like ensemble texture",
      explain: result.explanation,
    };
  }

  if (command.handler === "generate-bass") {
    const result = await executeAiComposer({
      goal: "HARMONIZE",
      instruction: `${instruction} · emphasize bass register`,
      settings: pipelineInput.settings,
      tracks: pipelineInput.tracks,
      globalSettings: pipelineInput.globalSettings,
      leitmotif: pipelineInput.leitmotif,
      measureChords: pipelineInput.measureChords,
      regenerate: variationIndex > 0,
    });
    const withBass = {
      ...result.tracks,
      strings: result.tracks.strings.map((n) =>
        n.velocity > 0 && parseInt(n.pitch.match(/\d+$/)?.[0] ?? "4", 10) <= 3
          ? { ...n, velocity: Math.min(127, n.velocity + 12) }
          : n
      ),
    };
    return {
      tracks: withBass,
      measureChords: result.measureChords,
      summary: result.summary,
      explain: result.explanation,
    };
  }

  if (command.pipelineStage) {
    const result = await executePipelineStage(command.pipelineStage, pipelineInput);
    return {
      tracks: result.tracks,
      measureChords: result.measureChords,
      summary: result.summary,
      explain: result.summary,
    };
  }

  if (command.goal) {
    const result = await executeAiComposer({
      goal: command.goal,
      instruction,
      settings: pipelineInput.settings,
      tracks: pipelineInput.tracks,
      globalSettings: pipelineInput.globalSettings,
      leitmotif: pipelineInput.leitmotif,
      measureChords: pipelineInput.measureChords,
      regenerate: variationIndex > 0,
    });
    return {
      tracks: result.tracks,
      measureChords: result.measureChords,
      summary: result.summary,
      explain: result.explanation,
    };
  }

  return {
    tracks: pipelineInput.tracks,
    measureChords: pipelineInput.measureChords,
    summary: "No changes",
    explain: "Command has no handler.",
  };
}

export async function generateCommandVariations(
  commandId: AiCommandId,
  count = 1
): Promise<AiCommandVariation[]> {
  const command = AI_COMMAND_BY_ID[commandId];
  const variations: AiCommandVariation[] = [];

  for (let i = 0; i < count; i++) {
    const result = await runCommandHandler(command, i);
    variations.push({
      id: `${commandId}-v${i + 1}-${Date.now()}`,
      label: `Variation ${i + 1}`,
      preview: previewText(result.tracks, result.summary),
      explain: result.explain,
      summary: result.summary,
      tracks: result.tracks,
      measureChords: result.measureChords,
    });
  }

  return variations;
}

export function buildCommandCompare(
  variation: AiCommandVariation,
  command: AiCommandDefinition
): AiCommandCompareSnapshot {
  const state = useMusicStore.getState();
  return {
    title: command.label,
    preview: variation.preview,
    explain: variation.explain,
    noteCountsBefore: noteCounts(state.tracks),
    noteCountsAfter: noteCounts(variation.tracks),
    chordsBefore: { ...state.measureChords },
    chordsAfter: { ...(variation.measureChords ?? state.measureChords) },
  };
}

export function applyCommandVariation(variation: AiCommandVariation): void {
  const store = useMusicStore.getState();
  store.pushHistory();
  useMusicStore.setState({
    tracks: cloneTracks(variation.tracks),
    ...(variation.measureChords ? { measureChords: variation.measureChords } : {}),
    ...(variation.globalSettings
      ? {
          globalSettings: {
            ...store.globalSettings,
            ...variation.globalSettings,
          },
        }
      : {}),
    aiLastSummary: variation.summary,
    aiLastExplanation: variation.explain,
  });
  store.runValidation();
}

export function undoCommandApply(): void {
  useMusicStore.getState().undoNotation();
}
