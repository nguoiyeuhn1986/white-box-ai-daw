import type { ChordEntry } from "../knowledgeTypes";

export const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11] as const;
export const NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10] as const;

export function triadsFromScale(
  scale: readonly number[],
  qualities: string[],
  functions: string[]
): ChordEntry[] {
  return scale.map((root, i) => ({
    symbol: qualities[i],
    roman: qualities[i],
    functionVi: functions[i] ?? `Bậc ${i + 1}`,
    pitchClasses: [
      root,
      scale[(i + 2) % scale.length],
      scale[(i + 4) % scale.length],
    ],
  }));
}
