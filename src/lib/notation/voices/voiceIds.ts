import { stableHash } from "@/lib/orchestralScore/id/hashIds";
import {
  asVoiceId,
  type InstrumentId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import type { VoiceOrdinal } from "@/lib/notation/voices/types";

/**
 * Opaque, deterministic VoiceId from instrument + home staff + ordinal.
 * Never derived from mutable array indices of a voices list.
 */
export function buildStableVoiceId(
  instrumentId: InstrumentId | string,
  homeStaffId: StaffId | string,
  ordinal: VoiceOrdinal
): VoiceId {
  return asVoiceId(
    stableHash(String(instrumentId), String(homeStaffId), "notation-voice", ordinal)
  );
}
