import type { Transposition } from "@/types/orchestralScore";
import type { KeySignaturePayload } from "@/types/scoreEventsScoped";

const KEY_NAMES_SHARP = [
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "F#",
  "C#",
] as const;
const KEY_NAMES_FLAT = [
  "C",
  "F",
  "Bb",
  "Eb",
  "Ab",
  "Db",
  "Gb",
  "Cb",
] as const;

export function fifthsToKeyName(fifths: number, mode: KeySignaturePayload["mode"]): string {
  const normalized = ((fifths % 12) + 12) % 12;
  let base: string;
  if (fifths >= 0) {
    base = KEY_NAMES_SHARP[Math.min(fifths, 7)] ?? "C";
  } else {
    base = KEY_NAMES_FLAT[Math.min(-fifths, 7)] ?? "C";
  }
  if (mode === "minor") {
    return base.endsWith("#") || base.endsWith("b")
      ? `${base}m`
      : `${base}m`;
  }
  return base;
}

export function writtenKeyFromConcertKey(
  concertKey: KeySignaturePayload,
  t: Transposition
): KeySignaturePayload {
  const fifths = concertKey.fifths + t.keySignatureFifthsOffset;
  return {
    fifths,
    key: fifthsToKeyName(fifths, concertKey.mode),
    mode: concertKey.mode,
  };
}

export function concertKeyFromWrittenKey(
  writtenKey: KeySignaturePayload,
  t: Transposition
): KeySignaturePayload {
  const fifths = writtenKey.fifths - t.keySignatureFifthsOffset;
  return {
    fifths,
    key: fifthsToKeyName(fifths, writtenKey.mode),
    mode: writtenKey.mode,
  };
}

export function keySignatureFromStoreKey(key: string): KeySignaturePayload {
  const mode = key.endsWith("m") ? "minor" : "major";
  const root = key.replace(/m$/, "");
  const majorMap: Record<string, number> = {
    C: 0,
    G: 1,
    D: 2,
    A: 3,
    E: 4,
    B: 5,
    "F#": 6,
    F: -1,
    Bb: -2,
    Eb: -3,
    Ab: -4,
    Db: -5,
    Gb: -6,
    Am: 0,
  };
  const fifths = majorMap[root] ?? majorMap[key] ?? 0;
  return { key, fifths, mode: mode as KeySignaturePayload["mode"] };
}
