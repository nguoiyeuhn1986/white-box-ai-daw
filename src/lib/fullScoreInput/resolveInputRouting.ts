/**
 * Phase 3C.4 — Pure Full Score staff / voice input routing.
 *
 * Resolves explicit staffId + voiceId for command construction.
 * Handlers must receive already-resolved IDs and must not re-run UI heuristics.
 * Clef never identifies physical staff. Pitch never selects a voice.
 * No cross-staff beam or placement inference.
 */

import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import { scoreFamilyOfInstrument } from "@/lib/instrumentRegistry/projectPartInstruments";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  reconcileVoiceOrdinalForStaff,
  resolvePartVoiceInputContext,
} from "@/lib/notation/voices/partVoiceAwareInput";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { DEFAULT_VOICE_ORDINAL } from "@/lib/notation/voices/types";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { pianoSplitStaffIndex } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { asEditCommandId, type EditCommandId } from "@/lib/editing/commandBus/ids";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import type { NotationStaffClef } from "@/types/music";
import {
  asInstrumentId,
  asStaffId,
  asVoiceId,
  type ClefType,
  type InstrumentId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import { fullScorePitchToString } from "./durationPitch";
import {
  FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES,
  type FullScoreInputRoutingDiagnosticCode,
} from "./routingDiagnostics";
import type {
  FullScoreEditSession,
  FullScorePitchInput,
} from "./types";

/** Document slice required for topology (not session / caret objects). */
export type FullScoreInputRoutingDocument = {
  instruments: readonly {
    id: InstrumentId;
    legacyTrackId?: string;
    templateKey?: string;
    visible: boolean;
    scoreFamily?: string;
  }[];
  staves: readonly {
    id: StaffId;
    instrumentId: InstrumentId;
    staffIndex: number;
    clef?: ClefType;
    visible?: boolean;
  }[];
  staffTrackMappings: readonly {
    staffId: StaffId;
    instrumentId: InstrumentId;
    legacyInstrumentId?: string;
  }[];
};

/** Sticky locus from pointer history — not the edit session and not in payloads. */
export type FullScoreInputStickyContext = {
  staffId?: StaffId;
  voiceId?: VoiceId;
};

export type FullScoreInputStaffOrigin =
  | "explicit"
  | "session"
  | "sticky"
  | "pitchSplit"
  | "primaryFallback";

export type FullScoreInputVoiceOrigin =
  | "explicit"
  | "session"
  | "sticky"
  | "voice1Fallback";

export type FullScoreInputRoutingResult =
  | {
      status: "resolved";
      staffId: StaffId;
      voiceId: VoiceId;
      staffClef: ClefType;
      staffOrigin: FullScoreInputStaffOrigin;
      voiceOrigin: FullScoreInputVoiceOrigin;
      diagnostics: EditCommandDiagnostic[];
      /** scoreFamily from registry / document — never storageFamily. */
      scoreFamily: string;
    }
  | {
      status: "rejected";
      staffId?: StaffId;
      voiceId?: VoiceId;
      staffClef?: ClefType;
      staffOrigin?: FullScoreInputStaffOrigin;
      voiceOrigin?: FullScoreInputVoiceOrigin;
      diagnostics: EditCommandDiagnostic[];
      scoreFamily?: string;
    };

export type ResolveFullScoreInputRoutingInput = {
  document: FullScoreInputRoutingDocument;
  instrumentId: InstrumentId | string;
  /** Explicit pointer / caret physical staff — always wins over pitch split. */
  requestedStaffId?: StaffId | string | null;
  /** Explicit active voice. */
  requestedVoiceId?: VoiceId | string | null;
  pitch?: FullScorePitchInput | string | null;
  session?: FullScoreEditSession | null;
  sticky?: FullScoreInputStickyContext | null;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  /**
   * When set, instruments absent from this set are treated as hidden/unavailable.
   * Prefer over inferring solely from document.visible when a live universe is known.
   */
  visibleInstrumentIds?: ReadonlySet<string> | readonly string[] | null;
  /** Optional command id for diagnostics (construction / tests). */
  commandId?: EditCommandId;
};

const ROUTING_COMMAND_ID = asEditCommandId("full-score-input-routing");

function toIdSet(
  value: ReadonlySet<string> | readonly string[] | null | undefined
): Set<string> | null {
  if (value == null) return null;
  if (value instanceof Set) return value as Set<string>;
  return new Set([...value].map(String));
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function diag(
  commandId: EditCommandId,
  code: FullScoreInputRoutingDiagnosticCode,
  severity: EditCommandDiagnostic["severity"],
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return { code, severity, commandId, message, entityIds };
}

function resolveInstrument(
  document: FullScoreInputRoutingDocument,
  instrumentId: string
) {
  return document.instruments.find(
    (entry) =>
      entry.legacyTrackId === instrumentId ||
      entry.templateKey === instrumentId ||
      String(entry.id) === instrumentId
  );
}

function legacyKeyOf(
  document: FullScoreInputRoutingDocument,
  instrumentId: string
): string {
  const instrument = resolveInstrument(document, instrumentId);
  if (!instrument) return instrumentId;
  return instrument.legacyTrackId || instrument.templateKey || instrumentId;
}

function staffBelongsToInstrument(
  document: FullScoreInputRoutingDocument,
  instrumentId: string,
  staffId: StaffId
): boolean {
  const staff = document.staves.find((slot) => slot.id === staffId);
  if (!staff) return false;
  const instrument = resolveInstrument(document, instrumentId);
  if (!instrument) return false;
  if (staff.instrumentId === instrument.id) return true;
  return document.staffTrackMappings.some(
    (mapping) =>
      mapping.staffId === staffId &&
      (mapping.legacyInstrumentId === instrumentId ||
        String(mapping.instrumentId) === String(instrument.id))
  );
}

function clefForStaff(
  document: FullScoreInputRoutingDocument,
  staffId: StaffId,
  layoutClef: NotationStaffClef | undefined
): ClefType {
  const staff = document.staves.find((slot) => slot.id === staffId);
  if (staff?.clef) return staff.clef;
  return (layoutClef as ClefType) ?? "treble";
}

function findVoiceById(
  voiceDefinitions: readonly NotationVoiceDefinition[],
  voiceId: string
): NotationVoiceDefinition | undefined {
  return voiceDefinitions.find(
    (voice) => voice.enabled && String(voice.id) === voiceId
  );
}

function voiceOnStaffByOrdinal(
  voiceDefinitions: readonly NotationVoiceDefinition[],
  staffId: StaffId,
  ordinal: number
): NotationVoiceDefinition | undefined {
  return voiceDefinitions.find(
    (voice) =>
      voice.enabled &&
      String(voice.homeStaffId) === String(staffId) &&
      voice.ordinal === ordinal
  );
}

function pitchString(
  pitch: FullScorePitchInput | string | null | undefined
): string | null {
  if (pitch == null) return null;
  if (typeof pitch === "string") return pitch.length > 0 ? pitch : null;
  return fullScorePitchToString(pitch);
}

/**
 * Resolve explicit staff + voice for Full Score note/chord command construction.
 * Does not mutate document, session, or sticky context. Does not create beams/placements.
 */
export function resolveFullScoreInputRouting(
  input: ResolveFullScoreInputRoutingInput
): FullScoreInputRoutingResult {
  const commandId = input.commandId ?? ROUTING_COMMAND_ID;
  const diagnostics: EditCommandDiagnostic[] = [];
  const instrumentKey = String(input.instrumentId);

  if (!isValidId(instrumentKey)) {
    return {
      status: "rejected",
      diagnostics: [
        diag(
          commandId,
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_INSTRUMENT_UNAVAILABLE,
          "error",
          "instrumentId is required"
        ),
      ],
    };
  }

  const instrument = resolveInstrument(input.document, instrumentKey);
  if (!instrument) {
    return {
      status: "rejected",
      diagnostics: [
        diag(
          commandId,
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_INSTRUMENT_UNAVAILABLE,
          "error",
          `Instrument "${instrumentKey}" not found`,
          [instrumentKey]
        ),
      ],
    };
  }

  const visibleSet = toIdSet(input.visibleInstrumentIds);
  const isVisible =
    visibleSet != null
      ? visibleSet.has(String(instrument.id)) ||
        visibleSet.has(instrumentKey) ||
        (instrument.legacyTrackId
          ? visibleSet.has(instrument.legacyTrackId)
          : false) ||
        (instrument.templateKey ? visibleSet.has(instrument.templateKey) : false)
      : instrument.visible !== false;

  if (!isVisible) {
    return {
      status: "rejected",
      diagnostics: [
        diag(
          commandId,
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_INSTRUMENT_UNAVAILABLE,
          "error",
          `Instrument "${instrumentKey}" is hidden or unavailable`,
          [instrumentKey]
        ),
      ],
    };
  }

  const legacyKey = legacyKeyOf(input.document, instrumentKey);
  const canonical = getCanonicalInstrument(legacyKey);
  const scoreFamily = String(
    instrument.scoreFamily ??
      scoreFamilyOfInstrument({
        id: legacyKey,
        scoreFamily: canonical?.scoreFamily ?? "other",
      })
  );

  // storageFamily is compatibility-only — never drive routing.
  void canonical?.storageFamily;

  const layout = resolveLegacyPartStaffLayout({
    activeInstrument: legacyKey,
    orchestralDocument: input.document as never,
  });

  // --- Staff resolution (clef never selects staff) ---
  let staffId: StaffId | null = null;
  let staffOrigin: FullScoreInputStaffOrigin | undefined;

  const tryStaff = (
    candidate: unknown,
    origin: FullScoreInputStaffOrigin,
    invalidSticky = false
  ): boolean => {
    if (!isValidId(candidate)) return false;
    const id = asStaffId(String(candidate));
    if (!staffBelongsToInstrument(input.document, instrumentKey, id)) {
      if (invalidSticky || origin === "sticky") {
        diagnostics.push(
          diag(
            commandId,
            FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_STICKY_INVALID,
            "warning",
            `Sticky staff "${id}" is invalid for instrument`,
            [String(id)]
          )
        );
      } else if (origin === "explicit") {
        diagnostics.push(
          diag(
            commandId,
            FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_STAFF_UNAVAILABLE,
            "error",
            `Requested staff "${id}" is unavailable for instrument`,
            [String(id)]
          )
        );
      }
      return false;
    }
    staffId = id;
    staffOrigin = origin;
    return true;
  };

  // 1. Explicit pointer/caret physical staff
  if (isValidId(input.requestedStaffId)) {
    if (!tryStaff(input.requestedStaffId, "explicit")) {
      return {
        status: "rejected",
        diagnostics,
        scoreFamily,
      };
    }
  }

  // 2. Valid Full Score input-session staff (same instrument)
  if (!staffId && input.session?.active && isValidId(input.session.staffId)) {
    const sessionInstrument = resolveInstrument(
      input.document,
      String(input.session.instrumentId)
    );
    const sameInstrument =
      sessionInstrument && String(sessionInstrument.id) === String(instrument.id);
    if (sameInstrument) {
      tryStaff(input.session.staffId, "session");
    }
  }

  // 3. Sticky staff context
  if (!staffId && isValidId(input.sticky?.staffId)) {
    tryStaff(input.sticky!.staffId, "sticky", true);
  }

  // 4. Pitch split only when paired and no valid staff context
  if (!staffId && layout.isPaired) {
    const pitch = pitchString(input.pitch);
    if (pitch) {
      const splitIndex = pianoSplitStaffIndex({
        id: "full-score-routing-split",
        pitch,
        duration: 1,
        velocity: 1,
        time: 0,
        instrument: legacyKey,
      });
      const splitStaff = findStaffForLegacyInstrument(
        input.document as never,
        legacyKey,
        splitIndex
      );
      if (splitStaff) {
        staffId = splitStaff;
        staffOrigin = "pitchSplit";
        diagnostics.push(
          diag(
            commandId,
            FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_PITCH_SPLIT_USED,
            "info",
            "Pitch-split staff used because no valid staff context existed",
            [String(splitStaff)]
          )
        );
      }
    }
  }

  // 5. Primary staff fallback
  if (!staffId) {
    const primary = findStaffForLegacyInstrument(
      input.document as never,
      legacyKey,
      0
    );
    if (!primary) {
      diagnostics.push(
        diag(
          commandId,
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_FAILED,
          "error",
          `Could not resolve a physical staff for "${instrumentKey}"`,
          [instrumentKey]
        )
      );
      return { status: "rejected", diagnostics, scoreFamily };
    }
    staffId = primary;
    staffOrigin = "primaryFallback";
    diagnostics.push(
      diag(
        commandId,
        FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_PRIMARY_FALLBACK_USED,
        "info",
        "Primary staff fallback used",
        [String(primary)]
      )
    );
  }

  const staffIndex =
    input.document.staves.find((s) => s.id === staffId)?.staffIndex ?? 0;
  const layoutClef =
    layout.staves.find((s) => s.staffIndex === staffIndex)?.clef ??
    layout.staves[0]?.clef;
  const staffClef = clefForStaff(input.document, staffId, layoutClef);

  // --- Voice resolution (pitch / stem never select voice) ---
  let voiceCandidateId: VoiceId | null = null;
  let voiceCandidateOrigin: FullScoreInputVoiceOrigin | null = null;

  const takeVoiceCandidate = (
    raw: unknown,
    origin: FullScoreInputVoiceOrigin
  ): boolean => {
    if (!isValidId(raw)) return false;
    const found = findVoiceById(input.voiceDefinitions, String(raw));
    if (!found) {
      if (origin === "sticky") {
        diagnostics.push(
          diag(
            commandId,
            FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_STICKY_INVALID,
            "warning",
            `Sticky voice "${raw}" is unavailable`,
            [String(raw)]
          )
        );
      } else if (origin === "explicit") {
        diagnostics.push(
          diag(
            commandId,
            FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_VOICE_UNAVAILABLE,
            "error",
            `Requested voice "${raw}" is unavailable`,
            [String(raw)]
          )
        );
      }
      return false;
    }
    voiceCandidateId = found.id;
    voiceCandidateOrigin = origin;
    return true;
  };

  // 1. Explicit active voice
  if (isValidId(input.requestedVoiceId)) {
    if (!takeVoiceCandidate(input.requestedVoiceId, "explicit")) {
      return {
        status: "rejected",
        staffId,
        staffClef,
        staffOrigin,
        diagnostics,
        scoreFamily,
      };
    }
  }

  // 2. Session voice
  if (
    !voiceCandidateId &&
    input.session?.active &&
    isValidId(input.session.voiceId)
  ) {
    takeVoiceCandidate(input.session.voiceId, "session");
  }

  // 3. Sticky voice
  if (!voiceCandidateId && isValidId(input.sticky?.voiceId)) {
    takeVoiceCandidate(input.sticky!.voiceId, "sticky");
  }

  let voiceId: VoiceId | null = null;
  let voiceOrigin: FullScoreInputVoiceOrigin | undefined;

  if (voiceCandidateId && voiceCandidateOrigin) {
    const exact = findVoiceById(
      input.voiceDefinitions,
      String(voiceCandidateId)
    );
    if (exact && String(exact.homeStaffId) === String(staffId)) {
      voiceId = exact.id;
      voiceOrigin = voiceCandidateOrigin;
    } else if (exact) {
      // Staff changed: preserve corresponding ordinal when valid.
      const preservedOrdinal = reconcileVoiceOrdinalForStaff({
        ordinal: exact.ordinal,
        staffId,
        voiceDefinitions: input.voiceDefinitions,
      });
      const remapped = voiceOnStaffByOrdinal(
        input.voiceDefinitions,
        staffId,
        preservedOrdinal
      );
      if (remapped && remapped.ordinal === exact.ordinal) {
        voiceId = remapped.id;
        voiceOrigin = voiceCandidateOrigin;
      } else if (remapped) {
        voiceId = remapped.id;
        voiceOrigin = "voice1Fallback";
      }
    }
  }

  // 4. Voice 1 fallback
  if (!voiceId) {
    const resolved = resolvePartVoiceInputContext({
      instrumentId: asInstrumentId(String(instrument.id)),
      staffId,
      voiceOrdinal: DEFAULT_VOICE_ORDINAL,
      voiceDefinitions: input.voiceDefinitions,
    });
    if (!resolved.ok) {
      // Retry with legacy key match (catalog may key on either form).
      const retry = resolvePartVoiceInputContext({
        instrumentId: asInstrumentId(legacyKey),
        staffId,
        voiceOrdinal: DEFAULT_VOICE_ORDINAL,
        voiceDefinitions: input.voiceDefinitions,
      });
      if (!retry.ok) {
        diagnostics.push(
          diag(
            commandId,
            FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_VOICE_UNAVAILABLE,
            "error",
            `Could not resolve Voice 1 for staff "${staffId}"`,
            [String(staffId)]
          )
        );
        return {
          status: "rejected",
          staffId,
          staffClef,
          staffOrigin,
          diagnostics,
          scoreFamily,
        };
      }
      voiceId = retry.context.voiceId;
    } else {
      voiceId = resolved.context.voiceId;
    }
    voiceOrigin = "voice1Fallback";
  }

  return {
    status: "resolved",
    staffId,
    voiceId: asVoiceId(String(voiceId)),
    staffClef,
    staffOrigin: staffOrigin!,
    voiceOrigin: voiceOrigin!,
    diagnostics,
    scoreFamily,
  };
}
