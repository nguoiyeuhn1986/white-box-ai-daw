/**
 * Phase 2F.4D — Supported tuplet ratios and open-ended ratio validation.
 * Initial presets are fixed; any positive integer ratio may be accepted later.
 */

export type TupletRatio = {
  actualNotes: number;
  normalNotes: number;
};

/** Initial Current Part presets (triplet, duplet, quintuplet, sextuplet, septuplet). */
export const INITIAL_TUPLET_RATIO_PRESETS: readonly TupletRatio[] = [
  { actualNotes: 3, normalNotes: 2 },
  { actualNotes: 2, normalNotes: 3 },
  { actualNotes: 5, normalNotes: 4 },
  { actualNotes: 6, normalNotes: 4 },
  { actualNotes: 7, normalNotes: 4 },
] as const;

export const TRIPLET_RATIO: TupletRatio = { actualNotes: 3, normalNotes: 2 };

/**
 * Architecture gate: positive integers with actualNotes >= 2 and normalNotes >= 1.
 * Does not restrict to INITIAL_TUPLET_RATIO_PRESETS so more ratios can be added later.
 */
export function isValidTupletRatio(ratio: TupletRatio): boolean {
  return (
    Number.isInteger(ratio.actualNotes) &&
    Number.isInteger(ratio.normalNotes) &&
    ratio.actualNotes >= 2 &&
    ratio.normalNotes >= 1
  );
}

export function formatTupletRatio(ratio: TupletRatio): string {
  return `${ratio.actualNotes}:${ratio.normalNotes}`;
}

/** Written beats → occupied beats under the tuplet ratio. */
export function tupletOccupiedBeats(
  writtenBeats: number,
  ratio: TupletRatio
): number {
  if (ratio.actualNotes <= 0) return writtenBeats;
  return (writtenBeats * ratio.normalNotes) / ratio.actualNotes;
}
