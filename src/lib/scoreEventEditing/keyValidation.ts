/**
 * Phase 3I.3 — Canonical key / tonality validation (pure).
 */

import type {
  ChurchModeId,
  KeySignatureMode,
  KeySpellingPolicy,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";

export const CHURCH_MODE_IDS: readonly ChurchModeId[] = Object.freeze([
  "ionian",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "aeolian",
  "locrian",
]);

const MAJOR_FIFTHS: Readonly<Record<string, number>> = Object.freeze({
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  "F#": 6,
  "C#": 7,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
  Gb: -6,
  Cb: -7,
});

const MINOR_FIFTHS: Readonly<Record<string, number>> = Object.freeze({
  Am: 0,
  Em: 1,
  Bm: 2,
  "F#m": 3,
  "C#m": 4,
  "G#m": 5,
  "D#m": 6,
  Dm: -1,
  Gm: -2,
  Cm: -3,
  Fm: -4,
  Bbm: -5,
  Ebm: -6,
  Abm: -7,
});

/** Enharmonic fifths pairs (prefer sharps ↔ prefer flats). */
const ENHARMONIC_FIFTHS: ReadonlyArray<readonly [number, number]> = Object.freeze([
  [6, -6], // F# / Gb
  [7, -5], // C# / Db (approx major)
  [5, -7], // B / Cb
]);

export type CanonicalKeyInput = {
  key: string;
  mode: KeySignatureMode;
  fifths?: number;
  keyless?: boolean;
  churchMode?: ChurchModeId;
  spellingPolicy?: KeySpellingPolicy;
  customScaleId?: string | null;
};

export type CanonicalKeyResolution = {
  key: string;
  mode: KeySignatureMode;
  fifths: number;
  keyless: boolean;
  churchMode?: ChurchModeId;
  spellingPolicy: KeySpellingPolicy;
  customScaleId?: string;
};

export type KeyValidationResult = {
  ok: boolean;
  resolved: CanonicalKeyResolution | null;
  diagnostics: readonly ScoreEventDiagnostic[];
};

function freezeResult(
  diagnostics: ScoreEventDiagnostic[],
  resolved: CanonicalKeyResolution | null
): KeyValidationResult {
  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    resolved: resolved ? Object.freeze(resolved) : null,
    diagnostics: Object.freeze([...diagnostics]),
  });
}

function applySpellingPolicy(
  fifths: number,
  policy: KeySpellingPolicy
): number {
  if (policy === "preserve") return fifths;
  for (const [sharp, flat] of ENHARMONIC_FIFTHS) {
    if (policy === "preferSharps" && fifths === flat) return sharp;
    if (policy === "preferFlats" && fifths === sharp) return flat;
  }
  return fifths;
}

export function deriveFifthsFromKey(
  key: string,
  mode: KeySignatureMode
): number | null {
  if (mode === "minor") {
    if (MINOR_FIFTHS[key] !== undefined) return MINOR_FIFTHS[key]!;
    const withM = key.endsWith("m") ? key : `${key}m`;
    if (MINOR_FIFTHS[withM] !== undefined) return MINOR_FIFTHS[withM]!;
    return null;
  }
  if (mode === "major" || mode === "modal") {
    const root = key.replace(/m$/, "");
    if (MAJOR_FIFTHS[root] !== undefined) return MAJOR_FIFTHS[root]!;
    if (MAJOR_FIFTHS[key] !== undefined) return MAJOR_FIFTHS[key]!;
    return null;
  }
  return null;
}

/**
 * Validate engraved key + analytical tonality fields.
 * Keyless/atonal must be explicit — never coerced to C major.
 */
export function validateCanonicalKey(
  input: CanonicalKeyInput
): KeyValidationResult {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const spellingPolicy = input.spellingPolicy ?? "preserve";
  const keyless = input.keyless === true;

  if (keyless) {
    if (
      input.key === "C" &&
      input.mode === "major" &&
      (input.fifths === undefined || input.fifths === 0)
    ) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
          "error",
          "Keyless/atonal must be explicit; do not represent it as C major"
        )
      );
    }
    if (input.fifths !== undefined && input.fifths !== 0) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
          "error",
          "Keyless/atonal state requires fifths === 0"
        )
      );
    }
    return freezeResult(diagnostics, {
      key: input.key || "keyless",
      mode: input.mode,
      fifths: 0,
      keyless: true,
      churchMode: input.churchMode,
      spellingPolicy,
      customScaleId: input.customScaleId ?? undefined,
    });
  }

  if (!input.key || input.key.trim() !== input.key || input.key.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
        "error",
        "Key tonic/spelling is required when not keyless"
      )
    );
  }

  // Invalid tonic/mode combinations
  if (input.mode === "major" && input.key.endsWith("m")) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
        "error",
        `Invalid tonic/mode combination: major mode with "${input.key}"`
      )
    );
  }
  if (input.mode === "minor" && input.key === "C") {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
        "error",
        'Invalid tonic/mode combination: minor mode with "C" (use "Cm")'
      )
    );
  }

  if (input.mode === "modal") {
    if (!input.churchMode) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
          "error",
          "Modal tonality context requires churchMode"
        )
      );
    } else if (!CHURCH_MODE_IDS.includes(input.churchMode)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
          "error",
          `Unknown churchMode "${input.churchMode}"`
        )
      );
    }
  }

  let fifths = input.fifths;
  if (fifths === undefined) {
    const derived = deriveFifthsFromKey(input.key, input.mode);
    if (derived === null && !keyless) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
          "error",
          `Cannot derive accidental count for key "${input.key}" mode "${input.mode}"`
        )
      );
      fifths = 0;
    } else {
      fifths = derived ?? 0;
    }
  }

  if (
    typeof fifths !== "number" ||
    !Number.isInteger(fifths) ||
    fifths < -7 ||
    fifths > 7
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID,
        "error",
        `Invalid fifths value: ${String(fifths)}`
      )
    );
  }

  fifths = applySpellingPolicy(fifths ?? 0, spellingPolicy);

  if (diagnostics.some((d) => d.severity === "error")) {
    return freezeResult(diagnostics, null);
  }

  return freezeResult(diagnostics, {
    key: input.key,
    mode: input.mode,
    fifths: fifths ?? 0,
    keyless: false,
    churchMode: input.churchMode,
    spellingPolicy,
    customScaleId:
      input.customScaleId === null || input.customScaleId === undefined
        ? undefined
        : input.customScaleId,
  });
}
