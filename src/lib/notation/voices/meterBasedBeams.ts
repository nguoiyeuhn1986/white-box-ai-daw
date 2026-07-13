/**
 * Phase 2F.4E — Meter-based automatic beaming (VexFlow).
 * Used only when no higher-precedence explicit beam applies.
 * Never creates cross-staff beams.
 */

import { Beam, Fraction, type StaveNote } from "vexflow";

export type MeterBasedBeamOptions = {
  /** Time signature string such as "4/4" or "6/8". */
  measureMeter: string;
  /**
   * Note IDs that must not participate in auto beams
   * (covered by cross-staff / explicit join, or break markers).
   */
  excludedNoteIds?: ReadonlySet<string>;
  /** Note IDs that start a new auto-beam group (break before). */
  breakBeforeNoteIds?: ReadonlySet<string>;
  /** Map stave notes back to source note IDs for exclusion / breaks. */
  staveNoteToNoteIds: ReadonlyMap<StaveNote, readonly string[]>;
};

/**
 * Build meter-aware VexFlow beams for one voice's stave notes.
 * Skips notes covered by higher-precedence explicit beams.
 */
export function createMeterBasedBeams(
  staveNotes: readonly StaveNote[],
  options: MeterBasedBeamOptions
): Beam[] {
  const excluded = options.excludedNoteIds ?? new Set<string>();
  const breaks = options.breakBeforeNoteIds ?? new Set<string>();
  const beams: Beam[] = [];

  const segments: StaveNote[][] = [];
  let current: StaveNote[] = [];

  const pushCurrent = () => {
    if (current.length >= 2) segments.push(current);
    current = [];
  };

  for (const staveNote of staveNotes) {
    const noteIds = options.staveNoteToNoteIds.get(staveNote) ?? [];
    const isRest = staveNote.isRest?.() === true;
    const covered = noteIds.some((id) => excluded.has(id));
    const breakBefore = noteIds.some((id) => breaks.has(id));

    if (isRest || covered || noteIds.length === 0) {
      pushCurrent();
      continue;
    }
    if (breakBefore) {
      pushCurrent();
    }
    current.push(staveNote);
  }
  pushCurrent();

  const groups = Beam.getDefaultBeamGroups(options.measureMeter);

  for (const segment of segments) {
    try {
      const generated =
        groups.length > 0
          ? Beam.generateBeams([...segment], { groups: groups as Fraction[] })
          : Beam.generateBeams([...segment]);
      beams.push(...generated);
    } catch {
      // Preserve metadata — caller may emit BEAM_RENDER_UNSUPPORTED.
      try {
        if (segment.length >= 2) {
          beams.push(new Beam(segment, false));
        }
      } catch {
        // Skip unrenderable segment.
      }
    }
  }

  return beams;
}
