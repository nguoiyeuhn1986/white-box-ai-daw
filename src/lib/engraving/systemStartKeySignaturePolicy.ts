import type { ClefType } from "@/types/orchestralScore";

/**
 * House style for orchestral system-start key signatures.
 * Shared by Page View and Continuous View.
 */
export const ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE = {
  /**
   * Clarinet / Horn / other transposing instruments:
   * prefer the written (instrument) key when available.
   */
  transposingInstrumentsKeyPolicy: "written" as const,
  /** Timpani: clef + time, no key signature. */
  timpaniShowKeySignature: false,
  /** Snare / cymbals / other unpitched percussion: no key signature. */
  unpitchedPercussionShowKeySignature: false,
  /**
   * Pitched mallet instruments (marimba, xylophone, vibraphone, …):
   * show key signature when notated on a pitched clef.
   */
  pitchedMalletsShowKeySignature: true,
} as const;

export type TransposingKeySignaturePolicy =
  (typeof ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE)["transposingInstrumentsKeyPolicy"];

const PITCHED_MALLET_ID_MARKERS = [
  "marimba",
  "xylophone",
  "vibraphone",
  "glockenspiel",
  "tubular_bells",
  "tubular-bells",
  "chimes",
] as const;

const UNPITCHED_PERCUSSION_ID_MARKERS = [
  "cymbal",
  "snare",
  "bass_drum",
  "bass-drum",
  "triangle",
  "tam_tam",
  "tambourine",
  "woodblock",
] as const;

export function isPitchedMalletInstrument(instrumentId?: string): boolean {
  const id = (instrumentId ?? "").toLowerCase();
  return PITCHED_MALLET_ID_MARKERS.some((marker) => id.includes(marker));
}

export function isTimpaniInstrument(instrumentId?: string): boolean {
  return (instrumentId ?? "").toLowerCase().includes("timpani");
}

export function isUnpitchedPercussionInstrument(instrumentId?: string): boolean {
  const id = (instrumentId ?? "").toLowerCase();
  if (!id) return false;
  if (id === "percussion" || id === "perc") return true;
  return UNPITCHED_PERCUSSION_ID_MARKERS.some((marker) => id.includes(marker));
}

export function isTransposingInstrumentFamilyOrId(input: {
  instrumentId?: string;
  family?: string;
}): boolean {
  const id = (input.instrumentId ?? "").toLowerCase();
  return (
    id.includes("clarinet") ||
    id.includes("horn") ||
    id.includes("trumpet") ||
    id.includes("saxophone") ||
    id.includes("english_horn") ||
    id.includes("cor_anglais")
  );
}

/**
 * Whether system-start key signatures should be omitted for this staff.
 * Page and Continuous must call the same helper.
 */
export function shouldSuppressSystemStartKeySignature(input: {
  clef?: ClefType;
  role?: "main" | "upper" | "lower" | "percussion";
  family?: string;
  instrumentId?: string;
}): boolean {
  const style = ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE;
  const id = input.instrumentId;

  // Pitched mallets: house style shows keys on pitched clefs.
  if (
    style.pitchedMalletsShowKeySignature &&
    isPitchedMalletInstrument(id) &&
    input.clef !== "percussion"
  ) {
    return false;
  }

  if (!style.timpaniShowKeySignature && isTimpaniInstrument(id)) {
    return true;
  }

  if (!style.unpitchedPercussionShowKeySignature && isUnpitchedPercussionInstrument(id)) {
    return true;
  }

  // Neutral/percussion clef without pitched-mallet override → suppress.
  if (input.clef === "percussion") return true;

  // Generic percussion role/family that is not a pitched mallet → suppress.
  if (
    (input.role === "percussion" || input.family === "percussion") &&
    !isPitchedMalletInstrument(id)
  ) {
    return true;
  }

  return false;
}

/**
 * Choose the key string drawn on a staff according to house style.
 * Clarinet/Horn use the written key when the policy is "written".
 */
export function resolveDisplayedKeySignature(input: {
  concertKey?: string;
  writtenKey?: string;
  instrumentId?: string;
  family?: string;
  /** Override; defaults to house style. */
  transposingKeyPolicy?: TransposingKeySignaturePolicy;
}): string | undefined {
  const policy =
    input.transposingKeyPolicy ??
    ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.transposingInstrumentsKeyPolicy;
  const isTransposing = isTransposingInstrumentFamilyOrId(input);

  if (isTransposing && policy === "written") {
    return input.writtenKey ?? input.concertKey;
  }
  return input.concertKey ?? input.writtenKey;
}

export type SystemStartKeyDiagnosticKind =
  | "applied"
  | "suppressed"
  | "missing"
  | "not_restating";

export function classifySystemStartKeyDiagnostic(input: {
  restate: boolean;
  suppressed: boolean;
  keySignatureApplied: boolean;
  hasKeyValue: boolean;
}): SystemStartKeyDiagnosticKind {
  if (!input.restate) return "not_restating";
  if (input.suppressed) return "suppressed";
  if (input.keySignatureApplied && input.hasKeyValue) return "applied";
  return "missing";
}
