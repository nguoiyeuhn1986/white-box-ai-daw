export const TEMPO_WORDS = [
  "Largo",
  "Adagio",
  "Andante",
  "Moderato",
  "Allegro",
  "Vivace",
  "Presto",
] as const;

export type TempoWord = (typeof TEMPO_WORDS)[number];

export const TEMPO_WORD_BPM: Record<TempoWord, number> = {
  Largo: 50,
  Adagio: 66,
  Andante: 76,
  Moderato: 108,
  Allegro: 120,
  Vivace: 144,
  Presto: 180,
};

export function tempoWordFromBpm(bpm: number): TempoWord {
  let best: TempoWord = "Allegro";
  let bestDist = Infinity;
  for (const word of TEMPO_WORDS) {
    const dist = Math.abs(TEMPO_WORD_BPM[word] - bpm);
    if (dist < bestDist) {
      bestDist = dist;
      best = word;
    }
  }
  return best;
}

export function dynamicToVelocity(mark: string | null | undefined): number {
  switch (mark) {
    case "pp":
      return 40;
    case "p":
      return 55;
    case "mp":
      return 65;
    case "mf":
      return 75;
    case "f":
      return 90;
    case "ff":
      return 105;
    default:
      return 80;
  }
}

export function tupletDurationFactor(mode: string): number {
  switch (mode) {
    case "triplet":
      return 2 / 3;
    case "duplet":
      return 3 / 2;
    case "quintuplet":
      return 4 / 5;
    default:
      return 1;
  }
}
