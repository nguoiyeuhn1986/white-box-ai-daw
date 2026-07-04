import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import { collectNotesForInstrument } from "@/lib/orchestrationHeatmap";
import { parsePitch, midiToPitch } from "@/lib/pitchUtils";
import type {
  InstrumentInspectorSnapshot,
  InstrumentRegisterStatus,
  InstrumentRole,
  InstrumentVoice,
} from "@/types/instrumentInspector";
import type { Note, Tracks } from "@/types/music";

export interface InstrumentProfile {
  rangeLow: string;
  rangeHigh: string;
  comfortLow: string;
  comfortHigh: string;
  defaultArticulation: string;
  defaultRole: InstrumentRole;
  defaultVoice: InstrumentVoice;
}

export const INSTRUMENT_PROFILES: Record<string, InstrumentProfile> = {
  violin1: {
    rangeLow: "G3",
    rangeHigh: "E7",
    comfortLow: "A3",
    comfortHigh: "A6",
    defaultArticulation: "Legato",
    defaultRole: "Melody",
    defaultVoice: "Top",
  },
  violin2: {
    rangeLow: "G3",
    rangeHigh: "E7",
    comfortLow: "G3",
    comfortHigh: "G6",
    defaultArticulation: "Legato",
    defaultRole: "Harmony",
    defaultVoice: "Upper",
  },
  viola: {
    rangeLow: "C3",
    rangeHigh: "A6",
    comfortLow: "C3",
    comfortHigh: "E5",
    defaultArticulation: "Legato",
    defaultRole: "Harmony",
    defaultVoice: "Middle",
  },
  cello: {
    rangeLow: "C2",
    rangeHigh: "A5",
    comfortLow: "C2",
    comfortHigh: "G4",
    defaultArticulation: "Legato",
    defaultRole: "Bass",
    defaultVoice: "Lower",
  },
  contrabass: {
    rangeLow: "E1",
    rangeHigh: "G4",
    comfortLow: "E1",
    comfortHigh: "D3",
    defaultArticulation: "Legato",
    defaultRole: "Bass",
    defaultVoice: "Bottom",
  },
  harp: {
    rangeLow: "C1",
    rangeHigh: "G7",
    comfortLow: "C2",
    comfortHigh: "C6",
    defaultArticulation: "Arpeggiated",
    defaultRole: "Harmony",
    defaultVoice: "Middle",
  },
  pizzicato: {
    rangeLow: "G3",
    rangeHigh: "E6",
    comfortLow: "A3",
    comfortHigh: "A5",
    defaultArticulation: "Pizzicato",
    defaultRole: "Harmony",
    defaultVoice: "Middle",
  },
  tremolo_strings: {
    rangeLow: "G3",
    rangeHigh: "E7",
    comfortLow: "A3",
    comfortHigh: "A6",
    defaultArticulation: "Tremolo",
    defaultRole: "Pad",
    defaultVoice: "Middle",
  },
  flute: {
    rangeLow: "C4",
    rangeHigh: "C7",
    comfortLow: "D4",
    comfortHigh: "A6",
    defaultArticulation: "Legato",
    defaultRole: "Melody",
    defaultVoice: "Top",
  },
  piccolo: {
    rangeLow: "D5",
    rangeHigh: "C8",
    comfortLow: "D5",
    comfortHigh: "C7",
    defaultArticulation: "Staccato",
    defaultRole: "Countermelody",
    defaultVoice: "Top",
  },
  oboe: {
    rangeLow: "Bb3",
    rangeHigh: "A6",
    comfortLow: "C4",
    comfortHigh: "G5",
    defaultArticulation: "Legato",
    defaultRole: "Melody",
    defaultVoice: "Top",
  },
  clarinet: {
    rangeLow: "D3",
    rangeHigh: "Bb6",
    comfortLow: "E3",
    comfortHigh: "G5",
    defaultArticulation: "Legato",
    defaultRole: "Harmony",
    defaultVoice: "Middle",
  },
  bassoon: {
    rangeLow: "Bb1",
    rangeHigh: "Eb5",
    comfortLow: "Bb2",
    comfortHigh: "C4",
    defaultArticulation: "Legato",
    defaultRole: "Bass",
    defaultVoice: "Lower",
  },
  horn: {
    rangeLow: "B1",
    rangeHigh: "F5",
    comfortLow: "C3",
    comfortHigh: "G4",
    defaultArticulation: "Legato",
    defaultRole: "Harmony",
    defaultVoice: "Middle",
  },
  trumpet: {
    rangeLow: "F#3",
    rangeHigh: "C6",
    comfortLow: "G3",
    comfortHigh: "G5",
    defaultArticulation: "Legato",
    defaultRole: "Melody",
    defaultVoice: "Top",
  },
  trumpet2: {
    rangeLow: "F#3",
    rangeHigh: "C6",
    comfortLow: "G3",
    comfortHigh: "G5",
    defaultArticulation: "Legato",
    defaultRole: "Harmony",
    defaultVoice: "Upper",
  },
  trombone: {
    rangeLow: "E2",
    rangeHigh: "B4",
    comfortLow: "F2",
    comfortHigh: "G4",
    defaultArticulation: "Legato",
    defaultRole: "Harmony",
    defaultVoice: "Lower",
  },
  tuba: {
    rangeLow: "D1",
    rangeHigh: "F4",
    comfortLow: "E2",
    comfortHigh: "C3",
    defaultArticulation: "Legato",
    defaultRole: "Bass",
    defaultVoice: "Bottom",
  },
  timpani: {
    rangeLow: "D2",
    rangeHigh: "C4",
    comfortLow: "D2",
    comfortHigh: "A3",
    defaultArticulation: "Marcato",
    defaultRole: "Percussion",
    defaultVoice: "Bottom",
  },
};

const FAMILY_FALLBACK: InstrumentProfile = {
  rangeLow: "C2",
  rangeHigh: "C6",
  comfortLow: "C3",
  comfortHigh: "C5",
  defaultArticulation: "Legato",
  defaultRole: "Harmony",
  defaultVoice: "Middle",
};

export function velocityToDynamic(velocity: number): string {
  if (velocity < 25) return "pp";
  if (velocity < 40) return "p";
  if (velocity < 55) return "mp";
  if (velocity < 82) return "mf";
  if (velocity < 96) return "f";
  if (velocity < 112) return "ff";
  return "fff";
}

function profileFor(instrumentId: string): InstrumentProfile {
  return INSTRUMENT_PROFILES[instrumentId] ?? FAMILY_FALLBACK;
}

function registerStatus(
  notes: Note[],
  profile: InstrumentProfile
): InstrumentRegisterStatus {
  if (notes.length === 0) return "—";

  const midis = notes.map((n) => parsePitch(n.pitch));
  const low = parsePitch(profile.rangeLow);
  const high = parsePitch(profile.rangeHigh);
  const comfortLow = parsePitch(profile.comfortLow);
  const comfortHigh = parsePitch(profile.comfortHigh);
  const avg = midis.reduce((a, b) => a + b, 0) / midis.length;

  if (midis.some((m) => m < low || m > high)) return "Out of range";
  if (avg >= comfortLow && avg <= comfortHigh) return "Comfortable";
  if (avg > comfortHigh) return "High";
  if (avg < comfortLow) return "Low";
  return "Comfortable";
}

function inferArticulation(
  instrumentId: string,
  notes: Note[],
  profile: InstrumentProfile
): string {
  if (instrumentId === "pizzicato") return "Pizzicato";
  if (instrumentId === "tremolo_strings") return "Tremolo";

  if (notes.length === 0) return profile.defaultArticulation;

  const avgDuration =
    notes.reduce((s, n) => s + n.duration, 0) / notes.length;
  if (avgDuration < 0.35) return "Staccato";
  if (avgDuration < 0.75) return "Detached";
  return profile.defaultArticulation;
}

function inferRole(
  instrumentId: string,
  notes: Note[],
  profile: InstrumentProfile,
  tracks: Tracks
): InstrumentRole {
  if (profile.defaultRole === "Percussion") return "Percussion";
  if (notes.length === 0) return profile.defaultRole;

  const def = getOrchestraInstrument(instrumentId);
  if (!def) return profile.defaultRole;

  const familyNotes = tracks[def.family].filter((n) => n.velocity > 0);
  if (familyNotes.length === 0) return profile.defaultRole;

  const instAvg =
    notes.reduce((s, n) => s + parsePitch(n.pitch), 0) / notes.length;
  const familyAvg =
    familyNotes.reduce((s, n) => s + parsePitch(n.pitch), 0) /
    familyNotes.length;

  const isTopVoice = instAvg >= familyAvg + 2;
  const isBassVoice = instAvg <= familyAvg - 3;

  if (def.family === "percussion") return "Percussion";
  if (isBassVoice || profile.defaultRole === "Bass") return "Bass";
  if (
    isTopVoice &&
    (instrumentId === "violin1" ||
      instrumentId === "flute" ||
      instrumentId === "oboe" ||
      instrumentId === "trumpet")
  ) {
    return "Melody";
  }
  if (isTopVoice && notes.length >= familyNotes.length * 0.2) {
    return "Countermelody";
  }
  if (instrumentId === "tremolo_strings" || instrumentId === "string_ensemble") {
    return "Pad";
  }

  return profile.defaultRole;
}

function inferVoice(
  instrumentId: string,
  notes: Note[],
  profile: InstrumentProfile
): InstrumentVoice {
  if (notes.length === 0) return profile.defaultVoice;

  const avg = notes.reduce((s, n) => s + parsePitch(n.pitch), 0) / notes.length;
  if (avg >= 72) return "Top";
  if (avg >= 65) return profile.defaultVoice === "Bottom" ? "Middle" : "Upper";
  if (avg >= 55) return "Middle";
  if (avg >= 48) return "Lower";
  return "Bottom";
}

function buildHint(
  register: InstrumentRegisterStatus,
  role: InstrumentRole,
  noteCount: number
): string {
  if (noteCount === 0) return "No notes yet — compose to analyze orchestration role.";
  if (register === "Out of range")
    return "Some pitches exceed the written range — consider transposing.";
  if (register === "High") return "Register sits high — watch for strain or glare.";
  if (register === "Low") return "Register sits low — may lack projection.";
  if (role === "Melody") return "Primary melodic voice in the current score.";
  if (role === "Bass") return "Anchors the harmonic foundation.";
  return "Balanced for current orchestration context.";
}

export interface BuildInstrumentInspectorInput {
  tracks: Tracks;
  instrumentId: string;
}

export function buildInstrumentInspector(
  input: BuildInstrumentInspectorInput
): InstrumentInspectorSnapshot | null {
  const def = getOrchestraInstrument(input.instrumentId);
  if (!def) return null;

  const profile = profileFor(input.instrumentId);
  const notes = collectNotesForInstrument(input.tracks, input.instrumentId);
  const avgMidi =
    notes.length > 0
      ? notes.reduce((s, n) => s + parsePitch(n.pitch), 0) / notes.length
      : null;
  const avgVelocity =
    notes.length > 0
      ? notes.reduce((s, n) => s + n.velocity, 0) / notes.length
      : 72;

  const currentRegister = registerStatus(notes, profile);
  const role = inferRole(input.instrumentId, notes, profile, input.tracks);
  const voice = inferVoice(input.instrumentId, notes, profile);

  return {
    instrumentId: input.instrumentId,
    label: def.label,
    family: def.family,
    icon: def.icon,
    rangeLabel: `${profile.rangeLow}–${profile.rangeHigh}`,
    currentRegister,
    dynamics: notes.length > 0 ? velocityToDynamic(avgVelocity) : "mf",
    articulation: inferArticulation(input.instrumentId, notes, profile),
    role,
    voice,
    noteCount: notes.length,
    avgPitch: avgMidi !== null ? midiToPitch(Math.round(avgMidi)) : null,
    hint: buildHint(currentRegister, role, notes.length),
  };
}
