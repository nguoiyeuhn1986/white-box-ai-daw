import type { TrackFamily } from "@/types/music";
import type { SoundFontName } from "@/services/sampleManifest";
import type { InstrumentFamily } from "@/types/orchestralScore";
import type { OrchestraSection } from "@/types/orchestraTrackManager";

/**
 * Canonical instrument identity shared by:
 * - Current Part / compose picker (storageFamily)
 * - Track manager (section)
 * - Orchestral templates (scoreFamily + defaultVisible)
 *
 * One id only — no parallel aliases (e.g. no harp_kb alongside harp).
 */
export type CanonicalInstrumentDef = {
  id: string;
  label: string;
  shortName: string;
  scoreFamily: InstrumentFamily;
  storageFamily: TrackFamily;
  section: OrchestraSection;
  sample: SoundFontName;
  previewPitch: string;
  icon: string;
  detune?: number;
  /** Default `InstrumentDefinition.visible` in symphony-standard seeds. */
  defaultVisible: boolean;
  /**
   * When true, eligible for Current Part / compose family lists
   * (still filtered by project membership + visibility).
   */
  composeAvailable: boolean;
};

/** Deprecated catalog aliases → canonical id (no duplicate live IDs). */
export const CANONICAL_ID_ALIASES: Record<string, string> = {
  harp_kb: "harp",
};

export function resolveCanonicalInstrumentId(id: string): string {
  return CANONICAL_ID_ALIASES[id] ?? id;
}

/**
 * Compose-facing orchestra + keyboard instruments that participate in
 * Current Part editing. Divisi / solo / electronic catalog tracks stay
 * outside this list until explicitly added to a project template.
 */
export const CANONICAL_COMPOSE_INSTRUMENTS: readonly CanonicalInstrumentDef[] = [
  // Strings
  { id: "violin1", label: "Violin I", shortName: "Vln. I", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "violin", previewPitch: "A4", icon: "🎻", detune: -10, defaultVisible: true, composeAvailable: true },
  { id: "violin2", label: "Violin II", shortName: "Vln. II", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "violin", previewPitch: "A4", icon: "🎻", detune: 10, defaultVisible: true, composeAvailable: true },
  { id: "viola", label: "Viola", shortName: "Vla.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "viola", previewPitch: "C4", icon: "🎻", defaultVisible: true, composeAvailable: true },
  { id: "cello", label: "Cello", shortName: "Vc.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "cello", previewPitch: "G2", icon: "🎻", defaultVisible: true, composeAvailable: true },
  { id: "contrabass", label: "Contrabass", shortName: "Cb.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "contrabass", previewPitch: "E2", icon: "🎻", defaultVisible: true, composeAvailable: true },
  { id: "harp", label: "Harp", shortName: "Hp.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "orchestral_harp", previewPitch: "C4", icon: "🎼", defaultVisible: true, composeAvailable: true },
  { id: "string_ensemble", label: "Dàn dây", shortName: "Str.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "string_ensemble_1", previewPitch: "C4", icon: "🎶", defaultVisible: false, composeAvailable: true },
  { id: "string_ensemble_2", label: "Dàn dây 2", shortName: "Str. 2", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "string_ensemble_2", previewPitch: "C4", icon: "🎶", defaultVisible: false, composeAvailable: true },
  { id: "pizzicato", label: "Pizzicato", shortName: "Pizz.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "pizzicato_strings", previewPitch: "G3", icon: "✋", defaultVisible: false, composeAvailable: true },
  { id: "tremolo_strings", label: "Tremolo", shortName: "Trem.", scoreFamily: "strings", storageFamily: "strings", section: "strings", sample: "tremolo_strings", previewPitch: "A4", icon: "≋", defaultVisible: false, composeAvailable: true },

  // Keyboard (notes stored in strings bucket; track-manager section = keyboard)
  { id: "piano", label: "Piano", shortName: "Pno.", scoreFamily: "keyboard", storageFamily: "strings", section: "keyboard", sample: "acoustic_grand_piano", previewPitch: "C4", icon: "🎹", defaultVisible: true, composeAvailable: true },
  { id: "celesta", label: "Celesta", shortName: "Cel.", scoreFamily: "keyboard", storageFamily: "strings", section: "keyboard", sample: "tubular_bells", previewPitch: "C5", icon: "🔔", defaultVisible: true, composeAvailable: true },
  { id: "organ", label: "Organ", shortName: "Org.", scoreFamily: "keyboard", storageFamily: "strings", section: "keyboard", sample: "string_ensemble_1", previewPitch: "C3", icon: "🎹", defaultVisible: false, composeAvailable: true },

  // Woodwinds
  { id: "flute", label: "Flute", shortName: "Fl.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "flute", previewPitch: "A5", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "piccolo", label: "Piccolo", shortName: "Picc.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "piccolo", previewPitch: "C6", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "oboe", label: "Oboe", shortName: "Ob.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "oboe", previewPitch: "A4", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "english_horn", label: "English Horn", shortName: "E.Hn.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "english_horn", previewPitch: "G4", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "clarinet", label: "Clarinet", shortName: "Cl.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "clarinet", previewPitch: "G4", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "bass_clarinet", label: "Bass Clarinet", shortName: "B.Cl.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "bass_clarinet", previewPitch: "D3", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "bassoon", label: "Bassoon", shortName: "Bn.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "bassoon", previewPitch: "B2", icon: "🎵", defaultVisible: true, composeAvailable: true },
  { id: "contrabassoon", label: "Contrabassoon", shortName: "Cbn.", scoreFamily: "woodwinds", storageFamily: "woodwinds", section: "woodwinds", sample: "bassoon", previewPitch: "A1", icon: "🎵", detune: -12, defaultVisible: true, composeAvailable: true },

  // Brass
  { id: "horn", label: "Horn", shortName: "Hn.", scoreFamily: "brass", storageFamily: "brass", section: "brass", sample: "french_horn", previewPitch: "F4", icon: "🎺", defaultVisible: true, composeAvailable: true },
  { id: "trumpet", label: "Trumpet", shortName: "Tpt.", scoreFamily: "brass", storageFamily: "brass", section: "brass", sample: "trumpet", previewPitch: "C5", icon: "🎺", defaultVisible: true, composeAvailable: true },
  { id: "trumpet2", label: "Trumpet 2", shortName: "Tpt. 2", scoreFamily: "brass", storageFamily: "brass", section: "brass", sample: "trumpet", previewPitch: "C5", icon: "🎺", detune: 8, defaultVisible: true, composeAvailable: true },
  { id: "trombone", label: "Trombone", shortName: "Tbn.", scoreFamily: "brass", storageFamily: "brass", section: "brass", sample: "trombone", previewPitch: "G3", icon: "🎺", defaultVisible: true, composeAvailable: true },
  { id: "bass_trombone", label: "Bass Trombone", shortName: "B.Tbn.", scoreFamily: "brass", storageFamily: "brass", section: "brass", sample: "trombone", previewPitch: "D3", icon: "🎺", detune: -12, defaultVisible: true, composeAvailable: true },
  { id: "tuba", label: "Tuba", shortName: "Tba.", scoreFamily: "brass", storageFamily: "brass", section: "brass", sample: "tuba", previewPitch: "F2", icon: "🎺", defaultVisible: true, composeAvailable: true },

  // Percussion
  { id: "timpani", label: "Timpani", shortName: "Timp.", scoreFamily: "percussion", storageFamily: "percussion", section: "percussion", sample: "timpani", previewPitch: "C3", icon: "🥁", defaultVisible: true, composeAvailable: true },
  { id: "cymbal", label: "Cymbal", shortName: "Cym.", scoreFamily: "percussion", storageFamily: "percussion", section: "percussion", sample: "reverse_cymbal", previewPitch: "G4", icon: "🥁", defaultVisible: true, composeAvailable: true },
  { id: "tubular_bells", label: "Chuông ống", shortName: "Tub.", scoreFamily: "percussion", storageFamily: "percussion", section: "percussion", sample: "tubular_bells", previewPitch: "C5", icon: "🔔", defaultVisible: true, composeAvailable: true },
  { id: "bass_drum", label: "Trống lớn", shortName: "B.D.", scoreFamily: "percussion", storageFamily: "percussion", section: "percussion", sample: "timpani", previewPitch: "C2", icon: "🥁", detune: -24, defaultVisible: false, composeAvailable: true },
  { id: "snare", label: "Trống nhỏ", shortName: "S.D.", scoreFamily: "percussion", storageFamily: "percussion", section: "percussion", sample: "timpani", previewPitch: "G3", icon: "🥁", detune: 12, defaultVisible: false, composeAvailable: true },
  { id: "triangle", label: "Tam giác", shortName: "Tri.", scoreFamily: "percussion", storageFamily: "percussion", section: "percussion", sample: "tubular_bells", previewPitch: "C6", icon: "△", detune: 24, defaultVisible: false, composeAvailable: true },
];

const byId = new Map(
  CANONICAL_COMPOSE_INSTRUMENTS.map((instrument) => [instrument.id, instrument])
);

export function getCanonicalInstrument(
  id: string
): CanonicalInstrumentDef | undefined {
  return byId.get(resolveCanonicalInstrumentId(id));
}

export function canonicalComposeByStorageFamily(
  family: TrackFamily
): CanonicalInstrumentDef[] {
  return CANONICAL_COMPOSE_INSTRUMENTS.filter(
    (instrument) =>
      instrument.composeAvailable && instrument.storageFamily === family
  );
}

export function assertCanonicalIdsUnique(): string[] {
  const seen = new Set<string>();
  const dupes: string[] = [];
  for (const instrument of CANONICAL_COMPOSE_INSTRUMENTS) {
    if (seen.has(instrument.id)) dupes.push(instrument.id);
    seen.add(instrument.id);
  }
  return dupes;
}
