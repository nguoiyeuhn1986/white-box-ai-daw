import type { FullScoreSelectionAuthority } from "@/lib/fullScoreInteraction/selectionAuthority";
import type { FullScoreCaretState } from "@/lib/fullScoreInteraction/types";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  type OrchestralScoreDocument,
  type VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

export type FullScoreInputAuthorityTarget = {
  instrumentId: ReturnType<typeof asInstrumentId>;
  staffId: ReturnType<typeof asStaffId>;
  voiceId: VoiceId;
  measureId: ReturnType<typeof asMeasureId>;
  position: Rational;
  caret: FullScoreCaretState;
};

function samePosition(left: Rational, right: Rational): boolean {
  return left.numerator * right.denominator === right.numerator * left.denominator;
}

/**
 * Resolves the input locus from Phase 17.1's ID authority. The interaction
 * caret supplies only the system/affinity needed by navigation; it cannot
 * override the authority's musical identity.
 */
export function resolveFullScoreInputAuthorityTarget(input: {
  authority: FullScoreSelectionAuthority;
  caret: FullScoreCaretState | null;
  document: OrchestralScoreDocument | null;
}): FullScoreInputAuthorityTarget | null {
  const { authority, caret, document } = input;
  if (
    !document ||
    !caret?.visible ||
    !authority.instrumentId ||
    !authority.staffId ||
    !authority.measureId ||
    !authority.position
  ) {
    return null;
  }

  if (
    String(caret.instrumentId) !== authority.instrumentId ||
    String(caret.staffId) !== authority.staffId ||
    String(caret.measureId) !== authority.measureId ||
    !samePosition(caret.position, authority.position)
  ) {
    return null;
  }

  const catalog = resolvePartVoiceCatalog({
    instrumentId: authority.instrumentId,
    orchestralDocument: document,
  });
  const voice = authority.voiceId
    ? catalog?.voices.find(
        (candidate) =>
          candidate.enabled &&
          String(candidate.id) === authority.voiceId &&
          String(candidate.homeStaffId) === authority.staffId
      )
    : catalog?.voices.find(
        (candidate) =>
          candidate.enabled &&
          candidate.ordinal === 1 &&
          String(candidate.homeStaffId) === authority.staffId
      );
  if (!voice) return null;

  return Object.freeze({
    instrumentId: asInstrumentId(authority.instrumentId),
    staffId: asStaffId(authority.staffId),
    voiceId: voice.id,
    measureId: asMeasureId(authority.measureId),
    position: Object.freeze({ ...authority.position }),
    caret: Object.freeze({
      ...caret,
      instrumentId: asInstrumentId(authority.instrumentId),
      staffId: asStaffId(authority.staffId),
      measureId: asMeasureId(authority.measureId),
      position: Object.freeze({ ...authority.position }),
    }),
  });
}
