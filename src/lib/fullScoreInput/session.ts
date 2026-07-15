/**
 * Phase 3C.1 — Pure Full Score edit-session helpers.
 *
 * Deterministic, immutable. No React / DOM / VexFlow / Zustand / history /
 * score mutation. Session changes never increment EditRevision or invalidate
 * engraving cache.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { FullScoreCaretState } from "@/lib/fullScoreInteraction/types";
import {
  FULL_SCORE_INPUT_DIAGNOSTIC_CODES,
  type FullScoreInputDiagnostic,
} from "./diagnostics";
import type {
  FullScoreEditSession,
  FullScoreInputDuration,
  FullScoreInputDurationBase,
  FullScoreInputGrid,
  FullScoreInputMode,
  FullScoreInputSessionUniverse,
  FullScoreInsertTarget,
} from "./types";

const DURATION_BASES = new Set<FullScoreInputDurationBase>([
  "whole",
  "half",
  "quarter",
  "eighth",
  "sixteenth",
  "thirtySecond",
]);

const INPUT_MODES = new Set<FullScoreInputMode>(["note", "chord", "rest"]);

const DEFAULT_DURATION: FullScoreInputDuration = Object.freeze({
  base: "quarter",
  dots: 0,
});

const DEFAULT_GRID: FullScoreInputGrid = Object.freeze({
  subdivision: Object.freeze({ numerator: 1, denominator: 16 }),
  snapMode: "nearest",
});

const EMPTY_INSTRUMENT = "" as InstrumentId;
const EMPTY_STAFF = "" as StaffId;
const EMPTY_MEASURE = "" as MeasureId;
const EMPTY_VOICE = "" as VoiceId;

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function toIdSet(
  value: ReadonlySet<string> | readonly string[] | undefined
): Set<string> | null {
  if (value === undefined) return null;
  if (value instanceof Set) return value as Set<string>;
  return new Set([...value].map(String));
}

function freezePosition(position: Rational): Rational {
  const n = normalizeRational(position);
  return Object.freeze({ numerator: n.numerator, denominator: n.denominator });
}

function freezeDuration(
  duration: FullScoreInputDuration
): FullScoreInputDuration {
  return Object.freeze({
    base: duration.base,
    dots: duration.dots,
  });
}

function freezeGrid(grid: FullScoreInputGrid): FullScoreInputGrid {
  return Object.freeze({
    subdivision: freezePosition(grid.subdivision),
    snapMode: grid.snapMode,
  });
}

function freezeSession(session: FullScoreEditSession): FullScoreEditSession {
  return Object.freeze({
    active: session.active,
    instrumentId: session.instrumentId,
    staffId: session.staffId,
    measureId: session.measureId,
    position: freezePosition(session.position),
    voiceId: session.voiceId,
    mode: session.mode,
    duration: freezeDuration(session.duration),
    grid: freezeGrid(session.grid),
    ...(session.chordAnchorId !== undefined
      ? { chordAnchorId: session.chordAnchorId }
      : {}),
    revision: session.revision,
  });
}

function isValidPosition(position: Rational): boolean {
  if (
    !Number.isFinite(position.numerator) ||
    !Number.isFinite(position.denominator)
  ) {
    return false;
  }
  if (position.denominator === 0) return false;
  try {
    const n = normalizeRational(position);
    return n.numerator >= 0 && n.denominator > 0;
  } catch {
    return false;
  }
}

function isValidGrid(grid: FullScoreInputGrid): boolean {
  if (grid.snapMode !== "strict" && grid.snapMode !== "nearest") return false;
  if (!isValidPosition(grid.subdivision)) return false;
  const n = normalizeRational(grid.subdivision);
  return n.numerator > 0;
}

/**
 * Normalize written duration + dots. Returns null when invalid.
 */
export function normalizeFullScoreInputDuration(
  input: Partial<FullScoreInputDuration> | FullScoreInputDuration | null | undefined
): FullScoreInputDuration | null {
  if (!input || typeof input !== "object") return null;
  const base = input.base;
  const dots = input.dots;
  if (!base || !DURATION_BASES.has(base as FullScoreInputDurationBase)) {
    return null;
  }
  if (dots !== 0 && dots !== 1 && dots !== 2) return null;
  return freezeDuration({
    base: base as FullScoreInputDurationBase,
    dots,
  });
}

function normalizeMode(mode: unknown): FullScoreInputMode {
  if (typeof mode === "string" && INPUT_MODES.has(mode as FullScoreInputMode)) {
    return mode as FullScoreInputMode;
  }
  return "note";
}

function normalizeGrid(
  grid: Partial<FullScoreInputGrid> | FullScoreInputGrid | undefined
): FullScoreInputGrid {
  if (!grid) return DEFAULT_GRID;
  const snapMode =
    grid.snapMode === "strict" || grid.snapMode === "nearest"
      ? grid.snapMode
      : DEFAULT_GRID.snapMode;
  const subdivision =
    grid.subdivision && isValidPosition(grid.subdivision)
      ? freezePosition(grid.subdivision)
      : DEFAULT_GRID.subdivision;
  const next = freezeGrid({ subdivision, snapMode });
  return isValidGrid(next) ? next : DEFAULT_GRID;
}

/**
 * Inactive empty session (new document / hard reset).
 */
export function createInactiveFullScoreEditSession(
  voiceId: VoiceId = EMPTY_VOICE
): FullScoreEditSession {
  return freezeSession({
    active: false,
    instrumentId: EMPTY_INSTRUMENT,
    staffId: EMPTY_STAFF,
    measureId: EMPTY_MEASURE,
    position: Object.freeze({ numerator: 0, denominator: 1 }),
    voiceId,
    mode: "note",
    duration: DEFAULT_DURATION,
    grid: DEFAULT_GRID,
    revision: 0,
  });
}

/**
 * Create an edit session from a Full Score caret.
 * Invisible / missing caret → inactive session + preserves voice/duration defaults.
 */
export function createFullScoreEditSession(input: {
  caret: Readonly<FullScoreCaretState> | null | undefined;
  voiceId: VoiceId;
  mode?: FullScoreInputMode;
  duration?: Partial<FullScoreInputDuration> | FullScoreInputDuration;
  grid?: Partial<FullScoreInputGrid> | FullScoreInputGrid;
  chordAnchorId?: string;
}): FullScoreEditSession {
  const duration =
    normalizeFullScoreInputDuration(input.duration) ?? DEFAULT_DURATION;
  const grid = normalizeGrid(input.grid);
  const mode = normalizeMode(input.mode);
  const voiceId = input.voiceId;

  const caret = input.caret;
  if (!caret || !caret.visible) {
    return freezeSession({
      ...createInactiveFullScoreEditSession(voiceId),
      mode,
      duration,
      grid,
      ...(input.chordAnchorId !== undefined
        ? { chordAnchorId: input.chordAnchorId }
        : {}),
      revision: 0,
    });
  }

  return freezeSession({
    active: true,
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: freezePosition(caret.position),
    voiceId,
    mode,
    duration,
    grid,
    ...(input.chordAnchorId !== undefined
      ? { chordAnchorId: input.chordAnchorId }
      : {}),
    revision: 0,
  });
}

/**
 * Update session locus from caret without mutating score.
 * Voice / duration / mode / grid are preserved unless overrides provided.
 */
export function updateFullScoreInputTarget(
  session: Readonly<FullScoreEditSession>,
  caret: Readonly<FullScoreCaretState> | null | undefined,
  overrides: {
    voiceId?: VoiceId;
    mode?: FullScoreInputMode;
    duration?: Partial<FullScoreInputDuration> | FullScoreInputDuration;
    grid?: Partial<FullScoreInputGrid> | FullScoreInputGrid;
    chordAnchorId?: string | null;
  } = {}
): FullScoreEditSession {
  const duration =
    overrides.duration !== undefined
      ? normalizeFullScoreInputDuration(overrides.duration) ?? session.duration
      : session.duration;
  const grid =
    overrides.grid !== undefined
      ? normalizeGrid(overrides.grid)
      : session.grid;
  const mode =
    overrides.mode !== undefined ? normalizeMode(overrides.mode) : session.mode;
  const voiceId = overrides.voiceId ?? session.voiceId;

  let chordAnchorId = session.chordAnchorId;
  if (overrides.chordAnchorId === null) chordAnchorId = undefined;
  else if (overrides.chordAnchorId !== undefined) {
    chordAnchorId = overrides.chordAnchorId;
  }

  if (!caret || !caret.visible) {
    return freezeSession({
      ...session,
      active: false,
      voiceId,
      mode,
      duration,
      grid,
      ...(chordAnchorId !== undefined ? { chordAnchorId } : {}),
      revision: session.revision + 1,
    });
  }

  return freezeSession({
    active: true,
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: freezePosition(caret.position),
    voiceId,
    mode,
    duration,
    grid,
    ...(chordAnchorId !== undefined ? { chordAnchorId } : {}),
    revision: session.revision + 1,
  });
}

/**
 * Derive a semantic insert target from caret + voice.
 * No geometry / React / store references.
 */
export function deriveInsertTargetFromCaret(
  caret: Readonly<FullScoreCaretState> | null | undefined,
  voiceId: VoiceId
): FullScoreInsertTarget | null {
  if (!caret || !caret.visible) return null;
  if (!isValidId(voiceId)) return null;
  if (!isValidId(caret.instrumentId)) return null;
  if (!isValidId(caret.staffId)) return null;
  if (!isValidId(caret.measureId)) return null;
  if (!isValidPosition(caret.position)) return null;

  return Object.freeze({
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: freezePosition(caret.position),
    voiceId,
  });
}

/**
 * Validate session integrity. Fail-safe — never throws.
 */
export function validateFullScoreEditSession(
  session: Readonly<FullScoreEditSession>,
  universe?: FullScoreInputSessionUniverse | null
): FullScoreInputDiagnostic[] {
  const diagnostics: FullScoreInputDiagnostic[] = [];

  if (!normalizeFullScoreInputDuration(session.duration)) {
    diagnostics.push({
      code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_DURATION_INVALID,
      severity: "error",
      message: "Edit session duration is invalid",
    });
  }

  if (!isValidPosition(session.position) || !isValidGrid(session.grid)) {
    diagnostics.push({
      code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_POSITION_INVALID,
      severity: "error",
      message: "Edit session position or grid subdivision is invalid",
    });
  }

  if (!INPUT_MODES.has(session.mode)) {
    diagnostics.push({
      code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_SESSION_INVALID,
      severity: "error",
      message: "Edit session mode is invalid",
    });
  }

  if (session.active) {
    if (!isValidId(session.instrumentId)) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_INSTRUMENT_MISSING,
        severity: "error",
        message: "Active session requires a valid instrumentId",
        entityId: String(session.instrumentId),
      });
    }
    if (!isValidId(session.staffId)) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_STAFF_MISSING,
        severity: "error",
        message: "Active session requires a valid staffId",
        entityId: String(session.staffId),
      });
    }
    if (!isValidId(session.measureId)) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_MEASURE_MISSING,
        severity: "error",
        message: "Active session requires a valid measureId",
        entityId: String(session.measureId),
      });
    }
    if (!isValidId(session.voiceId)) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_VOICE_INVALID,
        severity: "error",
        message: "Active session requires a valid voiceId",
        entityId: String(session.voiceId),
      });
    }
  } else if (
    !isValidId(session.instrumentId) &&
    !isValidId(session.staffId) &&
    !isValidId(session.measureId)
  ) {
    // Completely empty inactive session is fine; caret required only when activating.
    void FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CARET_REQUIRED;
  }

  if (universe) {
    const instruments = toIdSet(universe.instrumentIds);
    const staffs = toIdSet(universe.staffIds);
    const measures = toIdSet(universe.measureIds);
    const voices = toIdSet(universe.voiceIds);
    const visible = toIdSet(universe.visibleInstrumentIds);

    if (
      session.active &&
      instruments &&
      isValidId(session.instrumentId) &&
      !instruments.has(String(session.instrumentId))
    ) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_INSTRUMENT_MISSING,
        severity: "error",
        message: "Session instrument is missing from the score",
        entityId: String(session.instrumentId),
      });
    }

    if (
      session.active &&
      visible &&
      isValidId(session.instrumentId) &&
      !visible.has(String(session.instrumentId))
    ) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_INSTRUMENT_MISSING,
        severity: "error",
        message: "Session instrument is hidden",
        entityId: String(session.instrumentId),
      });
    }

    if (
      session.active &&
      staffs &&
      isValidId(session.staffId) &&
      !staffs.has(String(session.staffId))
    ) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_STAFF_MISSING,
        severity: "error",
        message: "Session staff is missing from the score",
        entityId: String(session.staffId),
      });
    }

    if (
      session.active &&
      measures &&
      isValidId(session.measureId) &&
      !measures.has(String(session.measureId))
    ) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_MEASURE_MISSING,
        severity: "error",
        message: "Session measure is missing from the score",
        entityId: String(session.measureId),
      });
    }

    if (
      session.active &&
      voices &&
      isValidId(session.voiceId) &&
      !voices.has(String(session.voiceId))
    ) {
      diagnostics.push({
        code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_VOICE_INVALID,
        severity: "error",
        message: "Session voice is not available",
        entityId: String(session.voiceId),
      });
    }
  }

  if (
    session.active &&
    diagnostics.some((d) => d.severity === "error")
  ) {
    diagnostics.push({
      code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_SESSION_INVALID,
      severity: "error",
      message: "Edit session failed validation",
    });
  }

  return diagnostics;
}

/**
 * Reconcile session against live universe.
 * Missing/hidden staff or instrument → deactivate safely (no score mutation).
 */
export function reconcileFullScoreEditSession(
  session: Readonly<FullScoreEditSession>,
  universe: FullScoreInputSessionUniverse
): FullScoreEditSession {
  const diagnostics = validateFullScoreEditSession(session, universe);
  const fatal = diagnostics.some(
    (d) =>
      d.severity === "error" &&
      d.code !==
        FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_SESSION_INVALID
  );

  if (!fatal) {
    return session as FullScoreEditSession;
  }

  return freezeSession({
    ...session,
    active: false,
    revision: session.revision + 1,
  });
}

/**
 * New score document → reset to inactive session (preserves preferred voice).
 */
export function resetFullScoreEditSessionForNewDocument(
  previous?: Readonly<FullScoreEditSession> | null
): FullScoreEditSession {
  const voiceId = previous?.voiceId ?? EMPTY_VOICE;
  const duration = previous
    ? normalizeFullScoreInputDuration(previous.duration) ?? DEFAULT_DURATION
    : DEFAULT_DURATION;
  const grid = previous ? normalizeGrid(previous.grid) : DEFAULT_GRID;
  return freezeSession({
    ...createInactiveFullScoreEditSession(voiceId),
    mode: previous?.mode && INPUT_MODES.has(previous.mode) ? previous.mode : "note",
    duration,
    grid,
    revision: (previous?.revision ?? 0) + 1,
  });
}

/**
 * Require a visible caret before activating an input session.
 */
export function requireFullScoreInputCaret(
  caret: Readonly<FullScoreCaretState> | null | undefined
): FullScoreInputDiagnostic | null {
  if (caret?.visible) return null;
  return {
    code: FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CARET_REQUIRED,
    severity: "error",
    message: "A visible Full Score caret is required for input",
  };
}
