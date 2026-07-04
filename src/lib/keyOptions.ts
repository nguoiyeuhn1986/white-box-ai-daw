export interface KeyOption {
  label: string;
  value: string;
}

export const MAJOR_KEYS: KeyOption[] = [
  { label: "C Major", value: "C" },
  { label: "G Major", value: "G" },
  { label: "D Major", value: "D" },
  { label: "A Major", value: "A" },
  { label: "E Major", value: "E" },
  { label: "B Major", value: "B" },
  { label: "F Major", value: "F" },
  { label: "Bb Major", value: "Bb" },
  { label: "Eb Major", value: "Eb" },
  { label: "Ab Major", value: "Ab" },
];

export const MINOR_KEYS: KeyOption[] = [
  { label: "A Minor", value: "Am" },
  { label: "E Minor", value: "Em" },
  { label: "B Minor", value: "Bm" },
  { label: "F# Minor", value: "F#m" },
  { label: "C# Minor", value: "C#m" },
  { label: "D Minor", value: "Dm" },
  { label: "G Minor", value: "Gm" },
  { label: "C Minor", value: "Cm" },
];

export const ALL_KEY_OPTIONS = [...MAJOR_KEYS, ...MINOR_KEYS];

export function keyToDisplayLabel(key: string): string {
  const found = ALL_KEY_OPTIONS.find((k) => k.value === key);
  if (found) return found.label;
  if (key.endsWith("m")) {
    const root = key.slice(0, -1);
    return `${root} Minor`;
  }
  return `${key} Major`;
}

export function vexKeyFromStore(key: string): string {
  if (key.endsWith("m")) return key;
  return key;
}
