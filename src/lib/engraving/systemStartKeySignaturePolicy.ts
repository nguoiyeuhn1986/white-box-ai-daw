import type {ClefType, Transposition, InstrumentStaffRole} from "@/types/orchestralScore";
import {
  keySignatureFromStoreKey,
  writtenKeyFromConcertKey,
} from "@/lib/orchestralScore/transposition/keyConvert";
import {
  isWrittenPitchMode,
  normalizePitchMode,
  type PitchDisplayMode,
} from "@/lib/orchestralScore/transposition/pitchMode";

/**
 * Per-staff key-signature policy.
 *
 * - inherit: use the score concert key in Concert View; same in Written unless
 *   a more specific policy applies.
 * - none: never draw a key signature (timpani / unpitched percussion).
 * - written: staff has written-key behavior when Written Pitch mode is active.
 *   Does NOT mean Concert View draws the written key.
 */
export type KeySignaturePolicy = "inherit" | "none" | "written";

export type { PitchDisplayMode };

/**
 * House style for orchestral system-start key signatures.
 * Shared by Page View and Continuous View.
 */
export const ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE = {
  /**
   * Clarinet / Horn / other transposing instruments carry a "written" policy
   * for Written Pitch view. Concert View still shows the concert key.
   */
  transposingInstrumentsKeyPolicy: "written" as const satisfies KeySignaturePolicy,
  /** Timpani: clef + time, no key signature. */
  timpaniShowKeySignature: false,
  /** Snare / cymbals / other unpitched percussion: no key signature. */
  unpitchedPercussionShowKeySignature: false,
  /**
   * Pitched mallet instruments (marimba, xylophone, vibraphone, …):
   * show the concert key on a pitched clef.
   */
  pitchedMalletsShowKeySignature: true,
} as const;

/** @deprecated Prefer KeySignaturePolicy; kept for re-export compatibility. */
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
    id.includes("sax") ||
    id.includes("english_horn") ||
    id.includes("cor_anglais") ||
    id.includes("guitar")
  );
}

/**
 * Resolve the staff's key-signature policy (capability / house style),
 * independent of the current pitch display mode.
 */
export function resolveStaffKeySignaturePolicy(input: {
  clef?: ClefType;
  role?: InstrumentStaffRole;
  family?: string;
  instrumentId?: string;
}): KeySignaturePolicy {
  const style = ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE;
  const id = input.instrumentId;

  if (
    style.pitchedMalletsShowKeySignature &&
    isPitchedMalletInstrument(id) &&
    input.clef !== "percussion"
  ) {
    return "inherit";
  }

  if (!style.timpaniShowKeySignature && isTimpaniInstrument(id)) {
    return "none";
  }

  if (!style.unpitchedPercussionShowKeySignature && isUnpitchedPercussionInstrument(id)) {
    return "none";
  }

  if (input.clef === "percussion") return "none";

  if (
    (input.role === "percussion" || input.family === "percussion") &&
    !isPitchedMalletInstrument(id)
  ) {
    return "none";
  }

  if (isTransposingInstrumentFamilyOrId(input)) {
    return style.transposingInstrumentsKeyPolicy;
  }

  return "inherit";
}

/**
 * Whether system-start key signatures should be omitted for this staff.
 * Equivalent to policy === "none". Page and Continuous share this helper.
 */
export function shouldSuppressSystemStartKeySignature(input: {
  clef?: ClefType;
  role?: InstrumentStaffRole;
  family?: string;
  instrumentId?: string;
}): boolean {
  return resolveStaffKeySignaturePolicy(input) === "none";
}

/**
 * Transpose a concert key string into the instrument's written key.
 * Used only when pitchDisplayMode is written and policy === "written".
 */
export function transposeKeySignatureForInstrument(
  concertKey: string,
  transposition?: Transposition | null
): string {
  if (!transposition || !Number.isFinite(transposition.keySignatureFifthsOffset)) {
    return concertKey;
  }
  if (transposition.keySignatureFifthsOffset === 0) {
    return concertKey;
  }
  const concert = keySignatureFromStoreKey(concertKey);
  return writtenKeyFromConcertKey(concert, transposition).key;
}

export type ResolveDisplayedKeySignatureInput = {
  concertKey?: string;
  pitchDisplayMode: PitchDisplayMode | "transposed";
  policy: KeySignaturePolicy;
  /** Required when policy is "written" and pitchDisplayMode is written. */
  transposition?: Transposition | null;
};

/**
 * Resolve the key signature string that should be drawn for the current view.
 *
 * Concert View always returns the concert key (unless policy is "none").
 * "written" policy only affects Written Pitch mode.
 */
export function resolveDisplayedKeySignature(
  input: ResolveDisplayedKeySignatureInput
): string | undefined {
  if (input.policy === "none") {
    return undefined;
  }

  if (!input.concertKey) {
    return undefined;
  }

  const pitchMode = normalizePitchMode(input.pitchDisplayMode);
  if (pitchMode === "concert") {
    return input.concertKey;
  }

  if (input.policy === "written") {
    return transposeKeySignatureForInstrument(input.concertKey, input.transposition);
  }

  return input.concertKey;
}

export function pitchDisplayModeIsWritten(
  mode: ResolveDisplayedKeySignatureInput["pitchDisplayMode"]
): boolean {
  return isWrittenPitchMode(mode);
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
