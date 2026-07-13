/**
 * Phase 2F.4A — Canonical BeamOverride (explicit beam / break).
 *
 * Phase 2F.3F `CrossStaffBeamGroup` remains the specialized paired-staff path
 * and is not rewritten here. BeamOverride covers same-voice beam policy overrides.
 * Never inferred via Beam.generate.
 */

import type {
  InstrumentId,
  NoteId,
  VoiceId,
} from "@/types/orchestralScore";

export type BeamOverrideId = string & { readonly __brand: "BeamOverrideId" };

export type BeamOverrideMode = "beam" | "break";

export type BeamOverrideOrigin = "explicit";

/**
 * Explicit beam membership or break for a set of note IDs in one voice.
 */
export type BeamOverride = {
  readonly relation: "beamOverride";
  id: BeamOverrideId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  noteIds: NoteId[];
  mode: BeamOverrideMode;
  origin: BeamOverrideOrigin;
};

export type BeamOverrideState = {
  overrides: Record<string, BeamOverride>;
};

export type BeamOverrideDiagnosticCode =
  | "BEAM_OVERRIDE_TOO_FEW_NOTES"
  | "BEAM_OVERRIDE_MISSING_NOTE"
  | "BEAM_OVERRIDE_VOICE_MISMATCH"
  | "BEAM_OVERRIDE_INSTRUMENT_MISMATCH"
  | "BEAM_OVERRIDE_DUPLICATE_NOTE"
  | "BEAM_OVERRIDE_DUPLICATE_ID"
  | "BEAM_OVERRIDE_INVALID_MODE"
  | "BEAM_NOTE_NOT_BEAMABLE"
  | "BEAM_VOICE_MISMATCH"
  | "BEAM_MEASURE_CONFLICT"
  | "BEAM_OVERRIDE_CONFLICT"
  | "BEAM_GROUP_OVERLAP"
  | "BEAM_RENDER_UNSUPPORTED";

export type BeamOverrideDiagnostic = {
  code: BeamOverrideDiagnosticCode;
  overrideId?: string;
  noteId?: string;
  message: string;
};

/** Explicit beam overrides are supported; automatic inference is not. */
export const BEAM_OVERRIDES_SUPPORTED = true;

export function asBeamOverrideId(id: string): BeamOverrideId {
  return id as BeamOverrideId;
}

export function emptyBeamOverrideState(): BeamOverrideState {
  return { overrides: {} };
}

export function cloneBeamOverrideState(
  state: BeamOverrideState
): BeamOverrideState {
  const overrides: Record<string, BeamOverride> = {};
  for (const [id, override] of Object.entries(state.overrides)) {
    overrides[id] = {
      ...override,
      noteIds: [...override.noteIds],
    };
  }
  return { overrides };
}

/**
 * Drop overrides that reference any of the given note IDs.
 * Beam groups fall below two members are dropped.
 * Break markers are dropped when their sole note is removed.
 */
export function pruneBeamOverrides(
  state: BeamOverrideState,
  noteIds: readonly string[]
): BeamOverrideState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const overrides: Record<string, BeamOverride> = {};

  for (const [id, override] of Object.entries(state.overrides)) {
    const remaining = override.noteIds.filter(
      (noteId) => !remove.has(String(noteId))
    );
    if (remaining.length !== override.noteIds.length) {
      changed = true;
    }
    const minMembers = override.mode === "break" ? 1 : 2;
    if (remaining.length < minMembers) {
      if (override.noteIds.length >= minMembers) changed = true;
      continue;
    }
    overrides[id] = {
      ...override,
      noteIds: remaining,
    };
  }

  return changed ? { overrides } : state;
}
