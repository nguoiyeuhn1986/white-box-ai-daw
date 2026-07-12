import type { SoundFontName } from "@/services/sampleManifest";
import type { TrackFamily } from "@/types/music";
import type { OrchestraSection, OrchestraTrackDef } from "@/types/orchestraTrackManager";

function range(count: number, fn: (index: number) => OrchestraTrackDef): OrchestraTrackDef[] {
  return Array.from({ length: count }, (_, i) => fn(i + 1));
}

function track(
  id: string,
  label: string,
  section: OrchestraSection,
  storageFamily: TrackFamily,
  icon: string,
  sample?: SoundFontName,
  detune?: number
): OrchestraTrackDef {
  return { id, label, section, storageFamily, icon, sample, detune };
}

function folder(
  id: string,
  label: string,
  section: OrchestraSection,
  storageFamily: TrackFamily,
  icon: string
): OrchestraTrackDef {
  return { id, label, section, storageFamily, icon, isFolder: true };
}

const STRING_TRACKS: OrchestraTrackDef[] = [
  folder("folder_strings_high", "High Strings", "strings", "strings", "▤"),
  ...range(8, (i) =>
    track(
      `violin1_${i}`,
      `Violin I · ${i}`,
      "strings",
      "strings",
      "V",
      "violin",
      (i - 4) * 6
    )
  ).map((t) => ({ ...t, parentId: "folder_strings_high" })),
  folder("folder_strings_mid", "Mid Strings", "strings", "strings", "▤"),
  ...range(6, (i) =>
    track(`violin2_${i}`, `Violin II · ${i}`, "strings", "strings", "V", "violin", i * 4)
  ).map((t) => ({ ...t, parentId: "folder_strings_mid" })),
  ...range(4, (i) =>
    track(`viola_${i}`, `Viola · ${i}`, "strings", "strings", "V", "viola", i * 3)
  ).map((t) => ({ ...t, parentId: "folder_strings_mid" })),
  folder("folder_strings_low", "Low Strings", "strings", "strings", "▤"),
  ...range(4, (i) =>
    track(`cello_${i}`, `Cello · ${i}`, "strings", "strings", "C", "cello", i * 2)
  ).map((t) => ({ ...t, parentId: "folder_strings_low" })),
  ...range(2, (i) =>
    track(`cb_${i}`, `Contrabass · ${i}`, "strings", "strings", "B", "contrabass", i * 2)
  ).map((t) => ({ ...t, parentId: "folder_strings_low" })),
  track("violin1", "Violin I", "strings", "strings", "V", "violin", -10),
  track("violin2", "Violin II", "strings", "strings", "V", "violin", 10),
  track("viola", "Viola", "strings", "strings", "V", "viola"),
  track("cello", "Cello", "strings", "strings", "C", "cello"),
  track("contrabass", "Contrabass", "strings", "strings", "B", "contrabass"),
  track("harp", "Harp", "strings", "strings", "H", "orchestral_harp"),
  track("string_ensemble", "String Ensemble", "strings", "strings", "E", "string_ensemble_1"),
  track("string_ensemble_2", "String Ensemble 2", "strings", "strings", "E", "string_ensemble_2"),
  track("pizzicato", "Pizzicato", "strings", "strings", "P", "pizzicato_strings"),
  track("tremolo_strings", "Tremolo Strings", "strings", "strings", "T", "tremolo_strings"),
];

const WOODWIND_TRACKS: OrchestraTrackDef[] = [
  track("flute", "Flute", "woodwinds", "woodwinds", "F", "flute"),
  track("flute2", "Flute 2", "woodwinds", "woodwinds", "F", "flute", 8),
  track("piccolo", "Piccolo", "woodwinds", "woodwinds", "P", "piccolo"),
  track("oboe", "Oboe", "woodwinds", "woodwinds", "O", "oboe"),
  track("oboe2", "Oboe 2", "woodwinds", "woodwinds", "O", "oboe", 6),
  track("english_horn", "English Horn", "woodwinds", "woodwinds", "E", "english_horn"),
  track("clarinet", "Clarinet", "woodwinds", "woodwinds", "C", "clarinet"),
  track("clarinet2", "Clarinet 2", "woodwinds", "woodwinds", "C", "clarinet", 5),
  track("bass_clarinet", "Bass Clarinet", "woodwinds", "woodwinds", "B", "bass_clarinet"),
  track("bassoon", "Bassoon", "woodwinds", "woodwinds", "B", "bassoon"),
  track("bassoon2", "Bassoon 2", "woodwinds", "woodwinds", "B", "bassoon", 4),
  track("contrabassoon", "Contrabassoon", "woodwinds", "woodwinds", "B", "bassoon", -12),
  ...range(4, (i) =>
    track(`flute_div_${i}`, `Flute div · ${i}`, "woodwinds", "woodwinds", "F", "flute", i * 3)
  ),
  ...range(4, (i) =>
    track(`clarinet_div_${i}`, `Clarinet div · ${i}`, "woodwinds", "woodwinds", "C", "clarinet", i * 3)
  ),
];

const BRASS_TRACKS: OrchestraTrackDef[] = [
  ...range(4, (i) =>
    track(`horn_${i}`, `Horn ${i}`, "brass", "brass", "H", "french_horn", i * 4)
  ),
  track("horn", "Horn", "brass", "brass", "H", "french_horn"),
  ...range(3, (i) =>
    track(`trumpet_${i}`, `Trumpet ${i}`, "brass", "brass", "T", "trumpet", i * 5)
  ),
  track("trumpet", "Trumpet", "brass", "brass", "T", "trumpet"),
  track("trumpet2", "Trumpet 2", "brass", "brass", "T", "trumpet", 8),
  ...range(3, (i) =>
    track(`trombone_${i}`, `Trombone ${i}`, "brass", "brass", "T", "trombone", i * 3)
  ),
  track("trombone", "Trombone", "brass", "brass", "T", "trombone"),
  track("bass_trombone", "Bass Trombone", "brass", "brass", "T", "trombone", -12),
  track("tuba", "Tuba", "brass", "brass", "T", "tuba"),
];

const PERCUSSION_TRACKS: OrchestraTrackDef[] = [
  ...range(4, (i) =>
    track(`timpani_${i}`, `Timpani ${i}`, "percussion", "percussion", "K", "timpani", i * 2)
  ),
  track("timpani", "Timpani", "percussion", "percussion", "K", "timpani"),
  track("cymbal", "Cymbals", "percussion", "percussion", "C", "reverse_cymbal"),
  track("bass_drum", "Bass Drum", "percussion", "percussion", "D", "timpani", -24),
  track("snare", "Snare", "percussion", "percussion", "S", "timpani", 12),
  track("triangle", "Triangle", "percussion", "percussion", "△", "tubular_bells", 24),
  track("tubular_bells", "Tubular Bells", "percussion", "percussion", "B", "tubular_bells"),
  ...range(8, (i) =>
    track(`perc_aux_${i}`, `Aux Perc ${i}`, "percussion", "percussion", "P", "timpani", i * 4)
  ),
];

const CHOIR_TRACKS: OrchestraTrackDef[] = [
  folder("folder_choir_satb", "SATB Choir", "choir", "strings", "▤"),
  ...range(4, (i) =>
    track(`soprano_${i}`, `Soprano ${i}`, "choir", "strings", "S", "string_ensemble_1", i * 2)
  ).map((t) => ({ ...t, parentId: "folder_choir_satb" })),
  ...range(4, (i) =>
    track(`alto_${i}`, `Alto ${i}`, "choir", "strings", "A", "string_ensemble_1", i * 2)
  ).map((t) => ({ ...t, parentId: "folder_choir_satb" })),
  ...range(4, (i) =>
    track(`tenor_${i}`, `Tenor ${i}`, "choir", "strings", "T", "string_ensemble_2", i * 2)
  ).map((t) => ({ ...t, parentId: "folder_choir_satb" })),
  ...range(4, (i) =>
    track(`bass_${i}`, `Bass ${i}`, "choir", "strings", "B", "string_ensemble_2", i * 2)
  ).map((t) => ({ ...t, parentId: "folder_choir_satb" })),
];

const KEYBOARD_TRACKS: OrchestraTrackDef[] = [
  track("piano", "Piano", "keyboard", "strings", "K", "acoustic_grand_piano"),
  track("celesta", "Celesta", "keyboard", "strings", "C", "tubular_bells"),
  track("organ", "Organ", "keyboard", "strings", "O", "string_ensemble_1"),
  track("harpsichord", "Harpsichord", "keyboard", "strings", "H", "acoustic_grand_piano"),
  track("keyboard_pad", "Keyboard Pad", "keyboard", "strings", "P", "string_ensemble_2"),
];

const SOLOIST_TRACKS: OrchestraTrackDef[] = [
  track("solo_violin", "Violin Solo", "soloists", "strings", "V", "violin"),
  track("solo_viola", "Viola Solo", "soloists", "strings", "V", "viola"),
  track("solo_cello", "Cello Solo", "soloists", "strings", "C", "cello"),
  track("solo_flute", "Flute Solo", "soloists", "woodwinds", "F", "flute"),
  track("solo_oboe", "Oboe Solo", "soloists", "woodwinds", "O", "oboe"),
  track("solo_clarinet", "Clarinet Solo", "soloists", "woodwinds", "C", "clarinet"),
  track("solo_horn", "Horn Solo", "soloists", "brass", "H", "french_horn"),
  track("solo_trumpet", "Trumpet Solo", "soloists", "brass", "T", "trumpet"),
  track("solo_harp", "Harp Solo", "soloists", "strings", "H", "orchestral_harp"),
  track("solo_soprano", "Soprano Solo", "soloists", "strings", "S", "string_ensemble_1"),
];

const ELECTRONIC_TRACKS: OrchestraTrackDef[] = [
  track("synth_pad", "Synth Pad", "electronic", "woodwinds", "E", "string_ensemble_2"),
  track("synth_pulse", "Synth Pulse", "electronic", "woodwinds", "E", "string_ensemble_1"),
  track("synth_bass", "Synth Bass", "electronic", "percussion", "E", "timpani", -12),
  track("synth_lead", "Synth Lead", "electronic", "woodwinds", "E", "flute"),
  track("texture_air", "Air Texture", "electronic", "woodwinds", "E", "flute", 12),
  track("texture_dark", "Dark Texture", "electronic", "brass", "E", "french_horn", -6),
  track("pulse_low", "Low Pulse", "electronic", "percussion", "E", "timpani"),
  track("pulse_high", "High Pulse", "electronic", "percussion", "E", "tubular_bells"),
];

export const ORCHESTRA_TRACK_CATALOG: OrchestraTrackDef[] = [
  ...STRING_TRACKS,
  ...WOODWIND_TRACKS,
  ...BRASS_TRACKS,
  ...PERCUSSION_TRACKS,
  ...CHOIR_TRACKS,
  ...KEYBOARD_TRACKS,
  ...SOLOIST_TRACKS,
  ...ELECTRONIC_TRACKS,
];

const byId = new Map(ORCHESTRA_TRACK_CATALOG.map((t) => [t.id, t]));

export function getOrchestraTrackDef(id: string): OrchestraTrackDef | undefined {
  if (id === "harp_kb") {
    // Deprecated alias — Concert Harp is canonical `harp` under strings.
    return byId.get("harp");
  }
  return byId.get(id);
}

export function tracksBySection(
  section: OrchestraSection
): OrchestraTrackDef[] {
  return ORCHESTRA_TRACK_CATALOG.filter((t) => t.section === section);
}

export function leafTracks(): OrchestraTrackDef[] {
  return ORCHESTRA_TRACK_CATALOG.filter((t) => !t.isFolder);
}

export function leafTracksInFolder(folderId: string): OrchestraTrackDef[] {
  return ORCHESTRA_TRACK_CATALOG.filter(
    (t) => !t.isFolder && t.parentId === folderId
  );
}

export function countTracksInSection(section: OrchestraSection): number {
  return tracksBySection(section).filter((t) => !t.isFolder).length;
}

/** Legacy alias — orchestra instruments remain addressable by id */
export function catalogTrackIds(): string[] {
  return ORCHESTRA_TRACK_CATALOG.filter((t) => !t.isFolder).map((t) => t.id);
}
