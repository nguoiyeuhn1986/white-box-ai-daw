/**
 * Phase 2F.3F — Deterministic CrossStaffBeamGroupId.
 */

import { stableHash } from "@/lib/orchestralScore/id/hashIds";
import type { InstrumentId, NoteId, VoiceId } from "@/types/orchestralScore";
import {
  asCrossStaffBeamGroupId,
  type CrossStaffBeamGroupId,
} from "@/types/crossStaffBeam";

/**
 * Opaque, deterministic beam group id from instrument + voice + sorted note IDs.
 * Selection order never participates.
 */
export function buildStableCrossStaffBeamGroupId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  noteIds: readonly (NoteId | string)[]
): CrossStaffBeamGroupId {
  const sorted = [...noteIds].map(String).sort();
  return asCrossStaffBeamGroupId(
    stableHash(
      String(instrumentId),
      String(voiceId),
      "cross-staff-beam",
      ...sorted
    )
  );
}
