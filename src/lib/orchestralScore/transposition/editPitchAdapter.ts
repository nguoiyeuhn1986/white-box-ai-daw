/**
 * Phase 4.2 — Resolve display/edit pitches for Full Score / Current Part.
 * Never mutates stored concert pitch; written mode inverse-transposes input.
 */

import type { FullScorePitchInput } from "@/lib/fullScoreInput/types";
import { fullScorePitchToString } from "@/lib/fullScoreInput/durationPitch";
import type { Transposition } from "@/types/orchestralScore";
import {
  CONCERT_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  concertPitchStringFromWritten,
  parsePitchSpelling,
  formatPitchSpelling,
  writtenPitchStringFromConcert,
} from "@/lib/orchestralScore/transposition/pitchDisplay";
import {
  isWrittenPitchMode,
  normalizePitchMode,
  type AnyPitchModeInput,
} from "@/lib/orchestralScore/transposition/pitchMode";
import { parsePitchStringToFullScoreInput } from "@/lib/fullScoreEdit/pitchEdit";

export function resolveTranspositionOrConcert(
  transposition: Transposition | null | undefined
): Transposition {
  return transposition ?? CONCERT_TRANSPOSITION;
}

/**
 * Convert a user-entered FullScorePitchInput under the active pitch mode
 * into a concert-pitch FullScorePitchInput for canonical storage.
 */
export function concertPitchInputFromDisplayInput(
  displayed: FullScorePitchInput,
  transposition: Transposition | null | undefined,
  pitchMode: AnyPitchModeInput
): FullScorePitchInput | null {
  const mode = normalizePitchMode(pitchMode);
  if (mode === "concert") return { ...displayed };

  const writtenStr = fullScorePitchToString(displayed);
  if (!writtenStr) return null;
  const concertStr = concertPitchStringFromWritten(
    writtenStr,
    resolveTranspositionOrConcert(transposition)
  );
  if (!concertStr) return null;
  return parsePitchStringToFullScoreInput(concertStr);
}

/**
 * Convert a stored concert pitch into a display FullScorePitchInput.
 */
export function displayPitchInputFromConcert(
  concert: FullScorePitchInput | string,
  transposition: Transposition | null | undefined,
  pitchMode: AnyPitchModeInput
): FullScorePitchInput | null {
  const mode = normalizePitchMode(pitchMode);
  const concertStr =
    typeof concert === "string" ? concert : fullScorePitchToString(concert);
  if (!concertStr) return null;
  if (mode === "concert") {
    return typeof concert === "string"
      ? parsePitchStringToFullScoreInput(concert)
      : { ...concert };
  }
  const written = writtenPitchStringFromConcert(
    concertStr,
    resolveTranspositionOrConcert(transposition)
  );
  if (!written) return null;
  return parsePitchStringToFullScoreInput(written);
}

export function normalizePitchStringSpelling(pitch: string): string | null {
  const parsed = parsePitchSpelling(pitch);
  return parsed ? formatPitchSpelling(parsed) : null;
}

export function shouldInverseTransposeForEdit(
  pitchMode: AnyPitchModeInput
): boolean {
  return isWrittenPitchMode(pitchMode);
}
