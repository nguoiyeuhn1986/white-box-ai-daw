import type { TrackFamily } from "@/types/music";
import type { SoundFontName } from "@/services/sampleManifest";
import { getOrchestraTrackDef } from "@/lib/orchestraTrackCatalog";

export interface OrchestraInstrument {
  id: string;
  label: string;
  family: TrackFamily;
  sample: SoundFontName;
  previewPitch: string;
  /** Lệch cents để phân biệt (vd. Violin 1 / Violin 2) */
  detune?: number;
  icon?: string;
}

const strings: OrchestraInstrument[] = [
  { id: "violin1", label: "Violin I", family: "strings", sample: "violin", previewPitch: "A4", detune: -10, icon: "🎻" },
  { id: "violin2", label: "Violin II", family: "strings", sample: "violin", previewPitch: "A4", detune: 10, icon: "🎻" },
  { id: "viola", label: "Viola", family: "strings", sample: "viola", previewPitch: "C4", icon: "🎻" },
  { id: "cello", label: "Cello", family: "strings", sample: "cello", previewPitch: "G2", icon: "🎻" },
  { id: "contrabass", label: "Contrabass", family: "strings", sample: "contrabass", previewPitch: "E2", icon: "🎻" },
  { id: "harp", label: "Harp", family: "strings", sample: "orchestral_harp", previewPitch: "C4", icon: "🎼" },
  { id: "string_ensemble", label: "Dàn dây", family: "strings", sample: "string_ensemble_1", previewPitch: "C4", icon: "🎶" },
  { id: "string_ensemble_2", label: "Dàn dây 2", family: "strings", sample: "string_ensemble_2", previewPitch: "C4", icon: "🎶" },
  { id: "pizzicato", label: "Pizzicato", family: "strings", sample: "pizzicato_strings", previewPitch: "G3", icon: "✋" },
  { id: "tremolo_strings", label: "Tremolo", family: "strings", sample: "tremolo_strings", previewPitch: "A4", icon: "≋" },
];

const woodwinds: OrchestraInstrument[] = [
  { id: "flute", label: "Flute", family: "woodwinds", sample: "flute", previewPitch: "A5", icon: "🎵" },
  { id: "piccolo", label: "Piccolo", family: "woodwinds", sample: "piccolo", previewPitch: "C6", icon: "🎵" },
  { id: "oboe", label: "Oboe", family: "woodwinds", sample: "oboe", previewPitch: "A4", icon: "🎵" },
  { id: "english_horn", label: "English Horn", family: "woodwinds", sample: "english_horn", previewPitch: "G4", icon: "🎵" },
  { id: "clarinet", label: "Clarinet", family: "woodwinds", sample: "clarinet", previewPitch: "G4", icon: "🎵" },
  { id: "bass_clarinet", label: "Bass Clarinet", family: "woodwinds", sample: "bass_clarinet", previewPitch: "D3", icon: "🎵" },
  { id: "bassoon", label: "Bassoon", family: "woodwinds", sample: "bassoon", previewPitch: "B2", icon: "🎵" },
  { id: "contrabassoon", label: "Contrabassoon", family: "woodwinds", sample: "bassoon", previewPitch: "A1", detune: -12, icon: "🎵" },
];

const brass: OrchestraInstrument[] = [
  { id: "horn", label: "Horn", family: "brass", sample: "french_horn", previewPitch: "F4", icon: "🎺" },
  { id: "trumpet", label: "Trumpet", family: "brass", sample: "trumpet", previewPitch: "C5", icon: "🎺" },
  { id: "trumpet2", label: "Trumpet 2", family: "brass", sample: "trumpet", previewPitch: "C5", detune: 8, icon: "🎺" },
  { id: "trombone", label: "Trombone", family: "brass", sample: "trombone", previewPitch: "G3", icon: "🎺" },
  { id: "bass_trombone", label: "Bass Trombone", family: "brass", sample: "trombone", previewPitch: "D3", detune: -12, icon: "🎺" },
  { id: "tuba", label: "Tuba", family: "brass", sample: "tuba", previewPitch: "F2", icon: "🎺" },
];

const percussion: OrchestraInstrument[] = [
  { id: "timpani", label: "Timpani", family: "percussion", sample: "timpani", previewPitch: "C3", icon: "🥁" },
  { id: "cymbal", label: "Cymbal", family: "percussion", sample: "reverse_cymbal", previewPitch: "G4", icon: "🥁" },
  { id: "tubular_bells", label: "Chuông ống", family: "percussion", sample: "tubular_bells", previewPitch: "C5", icon: "🔔" },
  { id: "bass_drum", label: "Trống lớn", family: "percussion", sample: "timpani", previewPitch: "C2", detune: -24, icon: "🥁" },
  { id: "snare", label: "Trống nhỏ", family: "percussion", sample: "timpani", previewPitch: "G3", detune: 12, icon: "🥁" },
  { id: "triangle", label: "Tam giác", family: "percussion", sample: "tubular_bells", previewPitch: "C6", detune: 24, icon: "△" },
];

export const ORCHESTRA_BY_FAMILY: Record<TrackFamily, OrchestraInstrument[]> = {
  strings,
  woodwinds,
  brass,
  percussion,
};

export const ALL_ORCHESTRA_INSTRUMENTS: OrchestraInstrument[] = [
  ...strings,
  ...woodwinds,
  ...brass,
  ...percussion,
];

const byId = new Map(ALL_ORCHESTRA_INSTRUMENTS.map((i) => [i.id, i]));

export function getOrchestraInstrument(id: string): OrchestraInstrument | undefined {
  const legacy = byId.get(id);
  if (legacy) return legacy;
  const def = getOrchestraTrackDef(id);
  if (!def || def.isFolder) return undefined;
  return {
    id: def.id,
    label: def.label,
    family: def.storageFamily,
    sample: (def.sample ?? "violin") as SoundFontName,
    previewPitch: "C4",
    icon: def.icon,
    detune: def.detune,
  };
}

export function getDefaultInstrumentForFamily(family: TrackFamily): string {
  return ORCHESTRA_BY_FAMILY[family][0]?.id ?? "violin1";
}

export function getInstrumentPlaybackOptions(instrumentId: string): {
  detune: number;
  sample: SoundFontName;
} {
  const inst = getOrchestraInstrument(instrumentId);
  if (inst) {
    return { detune: inst.detune ?? 0, sample: inst.sample };
  }
  return { detune: 0, sample: "acoustic_grand_piano" };
}

export function allOrchestraSampleNames(): SoundFontName[] {
  return [...new Set(ALL_ORCHESTRA_INSTRUMENTS.map((i) => i.sample))];
}
