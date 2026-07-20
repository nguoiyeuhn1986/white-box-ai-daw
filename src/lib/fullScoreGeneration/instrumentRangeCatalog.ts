/**
 * Phase 5.4 — Declared instrument range catalog (concert MIDI).
 *
 * Conservative absolute / preferred / extended bands for known registry ids.
 * Unknown instruments fall back to a wide conservative band.
 * Does not invent detailed physical technique capabilities.
 */

import type { PitchRange } from "./registerTypes";
import {
  CONCERT_TRANSPOSITION,
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  CONTRABASS_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import type { Transposition } from "@/types/orchestralScore";
import type { InstrumentRangeCapabilities } from "./registerTypes";

type RangeDef = {
  absolute: PitchRange;
  preferred: PitchRange;
  extended: PitchRange;
  transposition: Transposition;
  maxSimultaneousNotes?: number;
  supportsDoubleStops?: boolean;
  maxMelodicLeapSemitones?: number;
  maxChordSpanSemitones?: number;
};

function band(
  absLow: number,
  absHigh: number,
  prefLow: number,
  prefHigh: number,
  extLow?: number,
  extHigh?: number
): Pick<RangeDef, "absolute" | "preferred" | "extended"> {
  return {
    absolute: { lowMidi: absLow, highMidi: absHigh },
    preferred: { lowMidi: prefLow, highMidi: prefHigh },
    extended: {
      lowMidi: extLow ?? absLow,
      highMidi: extHigh ?? absHigh,
    },
  };
}

const CATALOG: Record<string, RangeDef> = {
  flute: {
    ...band(60, 96, 62, 91, 59, 98),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 1,
    maxMelodicLeapSemitones: 19,
  },
  piccolo: {
    ...band(74, 108, 76, 103, 72, 110),
    transposition: PICCOLO_TRANSPOSITION,
    maxSimultaneousNotes: 1,
    maxMelodicLeapSemitones: 19,
  },
  clarinet: {
    ...band(50, 91, 52, 86, 48, 94),
    transposition: BB_CLARINET_TRANSPOSITION,
    maxSimultaneousNotes: 1,
    maxMelodicLeapSemitones: 19,
  },
  horn: {
    ...band(41, 77, 45, 72, 34, 82),
    transposition: HORN_IN_F_TRANSPOSITION,
    maxSimultaneousNotes: 1,
    maxMelodicLeapSemitones: 16,
  },
  violin: {
    ...band(55, 103, 55, 91, 55, 108),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 2,
    supportsDoubleStops: true,
    maxMelodicLeapSemitones: 24,
    maxChordSpanSemitones: 19,
  },
  viola: {
    ...band(48, 91, 48, 81, 48, 96),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 2,
    supportsDoubleStops: true,
    maxMelodicLeapSemitones: 24,
    maxChordSpanSemitones: 19,
  },
  cello: {
    ...band(36, 84, 36, 72, 36, 91),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 2,
    supportsDoubleStops: true,
    maxMelodicLeapSemitones: 24,
    maxChordSpanSemitones: 24,
  },
  contrabass: {
    ...band(28, 67, 28, 55, 28, 72),
    transposition: CONTRABASS_TRANSPOSITION,
    maxSimultaneousNotes: 1,
    maxMelodicLeapSemitones: 19,
  },
  timpani: {
    ...band(36, 64, 38, 60, 35, 67),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 2,
    maxChordSpanSemitones: 19,
  },
  piano: {
    ...band(21, 108, 36, 84, 21, 108),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 10,
    maxChordSpanSemitones: 60,
    maxMelodicLeapSemitones: 36,
  },
  harp: {
    ...band(23, 103, 36, 84, 23, 103),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 8,
    maxChordSpanSemitones: 48,
    maxMelodicLeapSemitones: 36,
  },
  snare: {
    ...band(0, 0, 0, 0, 0, 0),
    transposition: CONCERT_TRANSPOSITION,
    maxSimultaneousNotes: 1,
  },
};

const FALLBACK: RangeDef = {
  ...band(36, 84, 48, 72, 28, 96),
  transposition: CONCERT_TRANSPOSITION,
  maxSimultaneousNotes: 1,
  maxMelodicLeapSemitones: 19,
};

export function resolveInstrumentRangeCapabilities(
  registryInstrumentId: string
): InstrumentRangeCapabilities {
  const key = registryInstrumentId.toLowerCase();
  const def = CATALOG[key] ?? FALLBACK;
  return Object.freeze({
    absoluteRange: Object.freeze({ ...def.absolute }),
    preferredRange: Object.freeze({ ...def.preferred }),
    extendedRange: Object.freeze({ ...def.extended }),
    transposition: def.transposition,
    maxSimultaneousNotes: def.maxSimultaneousNotes,
    supportsDoubleStops: def.supportsDoubleStops,
    maxMelodicLeapSemitones: def.maxMelodicLeapSemitones,
    maxChordSpanSemitones: def.maxChordSpanSemitones,
  });
}

export function midiInRange(midi: number, range: PitchRange): boolean {
  return midi >= range.lowMidi && midi <= range.highMidi;
}
