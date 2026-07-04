import type { HarmonizationResult } from "@/types/music";
import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";

export interface OrchestratePayload {
  theme: Note[];
  harmony: HarmonizationResult;
  density: number;
  style: string;
}

const MOCK_LLM_RESPONSE: Record<string, Partial<Record<keyof Tracks, string[]>>> = {
  cinematic: {
    strings: ["violin1", "violin2", "viola", "cello"],
    woodwinds: ["flute", "oboe", "clarinet"],
    brass: ["horn", "trumpet", "trombone"],
    percussion: ["timpani", "cymbal"],
  },
  minimalist: {
    strings: ["violin"],
    woodwinds: ["flute"],
    brass: [],
    percussion: [],
  },
  symphonic: {
    strings: ["violin1", "violin2", "viola", "cello", "contrabass"],
    woodwinds: ["flute", "oboe", "clarinet", "bassoon"],
    brass: ["horn", "trumpet", "trombone", "tuba"],
    percussion: ["timpani", "cymbal", "tubular_bells"],
  },
};

async function mockLlmOrchestrate(
  payload: OrchestratePayload
): Promise<{ assignments: Record<keyof Tracks, string[]> }> {
  await new Promise((r) => setTimeout(r, 300));

  const styleKey = payload.style.toLowerCase();
  const template =
    MOCK_LLM_RESPONSE[styleKey] ??
    (payload.density < 30
      ? MOCK_LLM_RESPONSE.minimalist
      : payload.density > 80
        ? MOCK_LLM_RESPONSE.symphonic
        : MOCK_LLM_RESPONSE.cinematic);

  return {
    assignments: {
      strings: template.strings ?? ["violin1"],
      woodwinds: template.woodwinds ?? ["flute"],
      brass: template.brass ?? ["horn"],
      percussion: template.percussion ?? ["timpani"],
    },
  };
}

function distributeNotes(
  notes: Note[],
  instruments: string[],
  velocityScale = 1
): Note[] {
  if (instruments.length === 0) return [];
  const result: Note[] = [];

  notes.forEach((note, i) => {
    const instrument = instruments[i % instruments.length];
    result.push(
      createNote({
        pitch: note.pitch,
        duration: note.duration,
        velocity: Math.min(127, Math.round(note.velocity * velocityScale)),
        time: note.time,
        instrument,
      })
    );
  });

  return result;
}

export async function orchestrate(
  theme: Note[],
  harmony: HarmonizationResult,
  density: number,
  style: string
): Promise<Tracks> {
  const payload: OrchestratePayload = { theme, harmony, density, style };

  const response = await fetch("/api/orchestrate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => null);

  let assignments: Record<keyof Tracks, string[]>;
  if (response?.ok) {
    const data = await response.json();
    assignments = data.assignments;
  } else {
    const mock = await mockLlmOrchestrate(payload);
    assignments = mock.assignments;
  }

  const tracks = emptyTracks();

  if (density < 30) {
    tracks.strings = distributeNotes(theme, ["violin"], 0.9);
    tracks.woodwinds = distributeNotes(harmony.alto.slice(0, 4), ["flute"], 0.8);
    return tracks;
  }

  tracks.strings = [
    ...distributeNotes(harmony.soprano, assignments.strings, 1),
    ...distributeNotes(harmony.alto, assignments.strings, 0.85),
    ...distributeNotes(harmony.tenor, ["cello", "viola"], 0.8),
  ];
  tracks.woodwinds = distributeNotes(
    harmony.alto,
    assignments.woodwinds,
    density > 80 ? 1 : 0.7
  );
  tracks.brass = distributeNotes(
    harmony.tenor,
    assignments.brass,
    density > 50 ? 0.9 : 0.6
  );
  tracks.percussion = distributeNotes(
    harmony.bass.map((n) => ({
      ...n,
      pitch: "C2",
      velocity: Math.min(110, n.velocity + 20),
    })),
    assignments.percussion,
    1
  );

  return tracks;
}
