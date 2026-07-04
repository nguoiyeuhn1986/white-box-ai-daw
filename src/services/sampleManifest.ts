import type { TrackFamily } from "@/types/music";

import {

  getInstrumentPlaybackOptions,

  getOrchestraInstrument,

} from "@/lib/orchestraInstruments";



/** FluidR3_GM soundfont via jsDelivr (CC BY 3.0) */

export const SOUND_FONT_BASE_URL =

  "https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@master/FluidR3_GM";



/** Sparse multi-sample map — Tone.Sampler repitches across the keyboard */

export const SPARSE_SAMPLE_URLS: Record<string, string> = {

  C2: "C2.mp3",

  C3: "C3.mp3",

  C4: "C4.mp3",

  C5: "C5.mp3",

  C6: "C6.mp3",

  C7: "C7.mp3",

};



export type SoundFontName =

  | "violin"

  | "viola"

  | "cello"

  | "contrabass"

  | "flute"

  | "piccolo"

  | "oboe"

  | "english_horn"

  | "clarinet"

  | "bass_clarinet"

  | "bassoon"

  | "french_horn"

  | "trumpet"

  | "trombone"

  | "tuba"

  | "timpani"

  | "reverse_cymbal"

  | "tubular_bells"

  | "acoustic_grand_piano"

  | "string_ensemble_1"

  | "string_ensemble_2"

  | "orchestral_harp"

  | "pizzicato_strings"

  | "tremolo_strings";



export const SAMPLE_TO_FAMILY: Record<SoundFontName, TrackFamily> = {

  violin: "strings",

  viola: "strings",

  cello: "strings",

  contrabass: "strings",

  string_ensemble_1: "strings",

  string_ensemble_2: "strings",

  orchestral_harp: "strings",

  pizzicato_strings: "strings",

  tremolo_strings: "strings",

  acoustic_grand_piano: "strings",

  flute: "woodwinds",

  piccolo: "woodwinds",

  oboe: "woodwinds",

  english_horn: "woodwinds",

  clarinet: "woodwinds",

  bass_clarinet: "woodwinds",

  bassoon: "woodwinds",

  french_horn: "brass",

  trumpet: "brass",

  trombone: "brass",

  tuba: "brass",

  timpani: "percussion",

  reverse_cymbal: "percussion",

  tubular_bells: "percussion",

};



const INSTRUMENT_ALIASES: Record<string, SoundFontName> = {

  violin: "violin",

  violin1: "violin",

  violin2: "violin",

  viola: "viola",

  cello: "cello",

  contrabass: "contrabass",

  bass: "contrabass",

  harp: "orchestral_harp",

  orchestral_harp: "orchestral_harp",

  string_ensemble: "string_ensemble_1",

  string_ensemble_1: "string_ensemble_1",

  string_ensemble_2: "string_ensemble_2",

  pizzicato: "pizzicato_strings",

  pizzicato_strings: "pizzicato_strings",

  tremolo: "tremolo_strings",

  tremolo_strings: "tremolo_strings",

  flute: "flute",

  piccolo: "piccolo",

  oboe: "oboe",

  english_horn: "english_horn",

  clarinet: "clarinet",

  bass_clarinet: "bass_clarinet",

  bassoon: "bassoon",

  contrabassoon: "bassoon",

  trumpet: "trumpet",

  trumpet2: "trumpet",

  horn: "french_horn",

  "french-horn": "french_horn",

  french_horn: "french_horn",

  trombone: "trombone",

  bass_trombone: "trombone",

  tuba: "tuba",

  timpani: "timpani",

  cymbal: "reverse_cymbal",

  tubular_bells: "tubular_bells",

  bass_drum: "timpani",

  snare: "timpani",

  triangle: "tubular_bells",

  piano: "acoustic_grand_piano",

};



export const FAMILY_DEFAULT_SAMPLE: Record<TrackFamily, SoundFontName> = {

  strings: "string_ensemble_1",

  woodwinds: "flute",

  brass: "trumpet",

  percussion: "timpani",

};



export const FAMILY_LABELS: Record<TrackFamily, string> = {

  strings: "Bộ dây",

  woodwinds: "Bộ gỗ",

  brass: "Bộ đồng",

  percussion: "Bộ gõ",

};



/** Nốt ghi bằng piano (mặc định) → phát theo bộ nhạc cụ đang chọn */

export function resolvePlaybackSample(

  instrument: string,

  family: TrackFamily

): SoundFontName {

  const orch = getOrchestraInstrument(instrument);

  if (orch) return orch.sample;



  const key = (instrument ?? "piano").toLowerCase();

  if (!instrument || key.includes("piano")) {

    return FAMILY_DEFAULT_SAMPLE[family];

  }

  return resolveSoundFontName(instrument);

}



export function resolveSoundFontName(instrument: string): SoundFontName {

  const key = instrument.toLowerCase().replace(/\s+/g, "_").replace(/[()]/g, "");

  const aliases = Object.entries(INSTRUMENT_ALIASES).sort(

    (a, b) => b[0].length - a[0].length

  );

  for (const [alias, sample] of aliases) {

    if (key.includes(alias) || key === alias) return sample;

  }

  return "acoustic_grand_piano";

}



export function resolveNoteDetune(instrument: string): number {

  return getInstrumentPlaybackOptions(instrument).detune;

}



export function soundFontBaseUrl(name: SoundFontName): string {

  return `${SOUND_FONT_BASE_URL}/${name}-mp3/`;

}



export const DEFAULT_SOUND_FONTS: SoundFontName[] = [

  "acoustic_grand_piano",

  "string_ensemble_1",

  "string_ensemble_2",

  "violin",

  "viola",

  "cello",

  "contrabass",

  "orchestral_harp",

  "pizzicato_strings",

  "flute",

  "piccolo",

  "oboe",

  "english_horn",

  "clarinet",

  "bass_clarinet",

  "bassoon",

  "trumpet",

  "french_horn",

  "trombone",

  "tuba",

  "timpani",

  "reverse_cymbal",

  "tubular_bells",

];


