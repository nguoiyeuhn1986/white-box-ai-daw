/**
 * Phase 6.6 — Scheduler policy constants (ties, legato, ornaments, seek/loop).
 */

/** Maximum tremolo retrigger pulses per note (bounded derived expansion). */
export const MAX_TREMOLO_PULSES = 64;

/** Conservative seek: suppress note-on for voices already sounding at destination. */
export const SEEK_RETRIGGER_POLICY = "conservative" as const;

export type SeekRetriggerPolicy = typeof SEEK_RETRIGGER_POLICY;
