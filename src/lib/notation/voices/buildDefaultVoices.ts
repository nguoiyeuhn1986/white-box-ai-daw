import {
  asInstrumentId,
  asStaffId,
  type InstrumentId,
  type StaffId,
} from "@/types/orchestralScore";
import {
  DEFAULT_VOICE_ORDINAL,
  type NotationVoiceDefinition,
  type PartVoiceCatalog,
  type VoiceOrdinal,
  type VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";

export type PartVoiceLayoutStaff = {
  staffId: StaffId | string;
  /** Optional hint only — never used as voice identity. */
  role?: "main" | "upper" | "lower" | "percussion";
};

export type BuildDefaultVoicesForPartLayoutInput = {
  instrumentId: InstrumentId | string;
  /**
   * Physical staves for this part, in engraving order.
   * Single-staff parts: length 1.
   * Paired (Piano/Harp): length 2 — one default Voice 1 per staff.
   */
  staves: readonly PartVoiceLayoutStaff[];
  /**
   * Extra enabled ordinals per staff beyond the default Voice 1.
   * Defaults to only ordinal 1. Max four total per staff.
   */
  additionalOrdinalsPerStaff?: readonly VoiceOrdinal[];
};

/**
 * Deterministic default voice catalog for a Current Part layout.
 * Pure: does not mutate input; IDs are stable hashes (not array indices).
 */
export function buildDefaultVoicesForPartLayout(
  input: BuildDefaultVoicesForPartLayoutInput
): PartVoiceCatalog {
  const instrumentId = asInstrumentId(String(input.instrumentId));
  const ordinals: VoiceOrdinal[] = [DEFAULT_VOICE_ORDINAL];
  for (const extra of input.additionalOrdinalsPerStaff ?? []) {
    if (!ordinals.includes(extra)) ordinals.push(extra);
  }
  ordinals.sort((a, b) => a - b);

  const voices: NotationVoiceDefinition[] = [];
  for (const staff of input.staves) {
    const homeStaffId = asStaffId(String(staff.staffId));
    for (const ordinal of ordinals) {
      voices.push({
        id: buildStableVoiceId(instrumentId, homeStaffId, ordinal),
        instrumentId,
        homeStaffId,
        ordinal,
        stemPolicy: "auto",
        enabled: true,
      });
    }
  }

  return { instrumentId, voices };
}

export function emptyVoiceRoutingState(): VoiceRoutingState {
  return { assignments: {} };
}
