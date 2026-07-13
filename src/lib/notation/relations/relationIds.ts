/**
 * Phase 2F.4A — Deterministic relation IDs.
 * Selection order never participates — note IDs are sorted before hashing.
 */

import { stableHash } from "@/lib/orchestralScore/id/hashIds";
import type { InstrumentId, NoteId, VoiceId } from "@/types/orchestralScore";
import { asTieRelationId, type TieRelationId } from "@/types/notationTie";
import { asSlurRelationId, type SlurRelationId } from "@/types/notationSlur";
import { asTupletGroupId, type TupletGroupId } from "@/types/notationTuplet";
import {
  asBeamOverrideId,
  type BeamOverrideId,
  type BeamOverrideMode,
} from "@/types/beamOverride";

function sortedNoteIdStrings(
  noteIds: readonly (NoteId | string)[]
): string[] {
  return [...noteIds].map(String).sort();
}

export function buildStableTieRelationId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  fromNoteId: NoteId | string,
  toNoteId: NoteId | string
): TieRelationId {
  return asTieRelationId(
    stableHash(
      String(instrumentId),
      String(voiceId),
      "notation-tie",
      ...sortedNoteIdStrings([fromNoteId, toNoteId])
    )
  );
}

export function buildStableSlurRelationId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  startNoteId: NoteId | string,
  endNoteId: NoteId | string
): SlurRelationId {
  return asSlurRelationId(
    stableHash(
      String(instrumentId),
      String(voiceId),
      "notation-slur",
      ...sortedNoteIdStrings([startNoteId, endNoteId])
    )
  );
}

export function buildStableTupletGroupId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  noteIds: readonly (NoteId | string)[],
  actualNotes: number,
  normalNotes: number
): TupletGroupId {
  return asTupletGroupId(
    stableHash(
      String(instrumentId),
      String(voiceId),
      "notation-tuplet",
      String(actualNotes),
      String(normalNotes),
      ...sortedNoteIdStrings(noteIds)
    )
  );
}

export function buildStableBeamOverrideId(
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  noteIds: readonly (NoteId | string)[],
  mode: BeamOverrideMode
): BeamOverrideId {
  return asBeamOverrideId(
    stableHash(
      String(instrumentId),
      String(voiceId),
      "beam-override",
      mode,
      ...sortedNoteIdStrings(noteIds)
    )
  );
}
