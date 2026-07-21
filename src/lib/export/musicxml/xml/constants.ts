/**
 * Phase 7.2 — MusicXML version and serialization policy.
 */

export const MUSICXML_VERSION = "3.1" as const;
export const MUSICXML_DOCTYPE = "score-partwise" as const;
export const MUSICXML_MIME_TYPE =
  "application/vnd.recordare.musicxml+xml" as const;
export const MUSICXML_FILE_EXTENSION = ".musicxml" as const;

/** Conservative divisions-per-quarter guard (no silent rounding). */
export const MAX_MUSICXML_DIVISIONS = 10080;
