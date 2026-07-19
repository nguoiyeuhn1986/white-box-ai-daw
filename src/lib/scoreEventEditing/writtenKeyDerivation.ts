/**
 * Phase 3I.3 — Derive written key from concert context (render/display only).
 * Never persist per-instrument written key events.
 */

import type { Transposition } from "@/types/orchestralScore";
import type { KeySignaturePayload } from "@/types/scoreEventsScoped";
import { writtenKeyFromConcertKey } from "@/lib/orchestralScore/transposition/keyConvert";
import {
  BB_CLARINET_TRANSPOSITION,
  A_CLARINET_TRANSPOSITION,
  ENGLISH_HORN_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  EB_ALTO_SAX_TRANSPOSITION,
  CONTRABASSOON_TRANSPOSITION,
  GUITAR_TRANSPOSITION,
  transpositionForTemplateKey,
} from "@/lib/orchestralScore/transposition/presets";

export function resolveWrittenKeyFromConcert(
  concert: KeySignaturePayload,
  transposition: Transposition
): KeySignaturePayload {
  return writtenKeyFromConcertKey(concert, transposition);
}

export function resolveWrittenKeyForTemplate(
  concert: KeySignaturePayload,
  templateKey: string
): KeySignaturePayload {
  const t =
    transpositionForTemplateKey(templateKey) ??
    ({
      direction: "writtenToConcert",
      chromaticSemitones: 0,
      diatonicSteps: 0,
      displayName: "Concert",
      keySignatureFifthsOffset: 0,
    } satisfies Transposition);
  return resolveWrittenKeyFromConcert(concert, t);
}

export {
  BB_CLARINET_TRANSPOSITION,
  A_CLARINET_TRANSPOSITION,
  ENGLISH_HORN_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  EB_ALTO_SAX_TRANSPOSITION,
  CONTRABASSOON_TRANSPOSITION,
  GUITAR_TRANSPOSITION,
};
