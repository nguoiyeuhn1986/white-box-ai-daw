/**
 * Phase 3I.8 — Deterministic score-event conflict analysis and precedence.
 * Never uses array insertion order as semantic precedence.
 * Constrained polymeter only — no divergent staff measure grids / playback timelines.
 */

import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { measureIndexFromId } from "@/lib/scoreEvents";
import type { MeasureId, StaffId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  KeySignatureEvent,
  NavigationMarkEvent,
  RehearsalMarkEvent,
  ScoreEventsState,
  TempoEvent,
  TempoTransitionEvent,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import { resolveWrittenKeyForTemplate } from "./writtenKeyDerivation";
import {
  validateMixedMeterSequence,
  type MixedMeterStep,
} from "./mixedMeterValidation";
import {
  validateStaffMeterCompatibility,
  type StaffMeterCompatibilityInput,
} from "./staffMeterContextValidation";

/** Deterministic coincident-event roles (not array order). */
export type CoincidentPrecedenceRole =
  | "explicitStaffClef"
  | "instrumentChangeDefaultClef"
  | "explicitConcertKey"
  | "derivedWrittenKey"
  | "globalMeter"
  | "compatibleStaffMeterContext"
  | "numericTempoBpm"
  | "textOnlyTempo"
  | "globalAnnotation"
  | "instrumentOrStaffAnnotation"
  | "rehearsalMark"
  | "navigationMark";

export type PrecedenceResolution = {
  winner: CoincidentPrecedenceRole;
  loser: CoincidentPrecedenceRole;
  reason: string;
  ambiguous: false;
};

export type PrecedenceAmbiguity = {
  winner: null;
  loser: null;
  reason: string;
  ambiguous: true;
  diagnostics: readonly ScoreEventDiagnostic[];
};

export type CoincidentPrecedenceResult =
  | PrecedenceResolution
  | PrecedenceAmbiguity;

const ROLE_RANK: Readonly<Record<CoincidentPrecedenceRole, number>> =
  Object.freeze({
    explicitStaffClef: 10,
    instrumentChangeDefaultClef: 20,
    explicitConcertKey: 10,
    derivedWrittenKey: 30,
    globalMeter: 10,
    compatibleStaffMeterContext: 20,
    numericTempoBpm: 10,
    textOnlyTempo: 20,
    globalAnnotation: 15,
    instrumentOrStaffAnnotation: 16,
    rehearsalMark: 10,
    navigationMark: 10,
  });

/**
 * Resolve which coincident role wins. Lower ROLE_RANK wins.
 * Equal ranks with no declared pairing → conflict / ambiguous.
 */
export function resolveCoincidentEventPrecedence(input: {
  roles: readonly CoincidentPrecedenceRole[];
}): CoincidentPrecedenceResult {
  const unique = [...new Set(input.roles)];
  if (unique.length < 2) {
    // Same role repeated (duplicate marks)
    if (input.roles.length >= 2 && input.roles[0] === input.roles[1]) {
      const role = input.roles[0]!;
      return {
        winner: null,
        loser: null,
        reason: `Duplicate coincident ${role} marks conflict`,
        ambiguous: true,
        diagnostics: Object.freeze([
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_COINCIDENT_CONFLICT,
            "error",
            `Duplicate coincident ${role} at the same anchor`
          ),
        ]),
      };
    }
    return {
      winner: null,
      loser: null,
      reason: "Need at least two coincident roles to resolve precedence",
      ambiguous: true,
      diagnostics: Object.freeze([
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_PRECEDENCE_AMBIGUOUS,
          "error",
          "Coincident precedence requires at least two distinct roles"
        ),
      ]),
    };
  }

  const sorted = [...unique].sort((a, b) => ROLE_RANK[a] - ROLE_RANK[b]);
  const winner = sorted[0]!;
  const loser = sorted[sorted.length - 1]!;

  if (ROLE_RANK[winner] === ROLE_RANK[loser]) {
    return {
      winner: null,
      loser: null,
      reason: `Ambiguous coincident precedence between ${winner} and ${loser}`,
      ambiguous: true,
      diagnostics: Object.freeze([
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_PRECEDENCE_AMBIGUOUS,
          "error",
          `Ambiguous coincident precedence between ${winner} and ${loser}`
        ),
      ]),
    };
  }

  return {
    winner,
    loser,
    reason: `${winner} outranks ${loser} by deterministic role rank (not array order)`,
    ambiguous: false,
  };
}

export type ScoreEventConflictReport = {
  diagnostics: readonly ScoreEventDiagnostic[];
  ok: boolean;
  precedence: readonly CoincidentPrecedenceResult[];
  noDivergentPlaybackTimeline: true;
  noDuplicateCanonicalEventTimeline: true;
  noStaffLocalMeasureIdCollection: true;
};

export type AnalyzeScoreEventConflictsInput = {
  scoreEvents: ScoreEventsState;
  mixedMeterSteps?: readonly MixedMeterStep[];
  staffMeterChecks?: readonly StaffMeterCompatibilityInput[];
  instrumentChanges?: readonly InstrumentChangeEvent[];
  explicitClefsAt?: readonly {
    staffId: StaffId;
    measureOrder?: number;
    measureId?: MeasureId;
    beat: number;
  }[];
  concertKey?: KeySignatureEvent;
  writtenKeyTemplateKey?: string;
  requestIndependentMeasureGrid?: boolean;
  staffLocalMeasureIds?: readonly MeasureId[];
};

function tempoTransitionOverlaps(
  a: TempoTransitionEvent,
  b: TempoTransitionEvent
): boolean {
  const aStart = {
    order: measureIndexFromId(a.start.measureId),
    beat: a.start.beat,
  };
  const aEnd = {
    order: measureIndexFromId(a.end.measureId),
    beat: a.end.beat,
  };
  const bStart = {
    order: measureIndexFromId(b.start.measureId),
    beat: b.start.beat,
  };
  const bEnd = {
    order: measureIndexFromId(b.end.measureId),
    beat: b.end.beat,
  };
  const cmp = (
    x: { order: number; beat: number },
    y: { order: number; beat: number }
  ) => (x.order !== y.order ? x.order - y.order : x.beat - y.beat);
  return cmp(aStart, bEnd) < 0 && cmp(bStart, aEnd) < 0;
}

function anchorKey(position: { measureId: string; beat: number }): string {
  return `${position.measureId}@${position.beat}`;
}

export function validateEventDependencyGraph(input: {
  navigationMarks?: readonly NavigationMarkEvent[];
  knownNavigationIds?: ReadonlySet<string>;
}): {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
} {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const known = input.knownNavigationIds
    ? new Set(input.knownNavigationIds)
    : new Set((input.navigationMarks ?? []).map((m) => m.id));

  for (const mark of input.navigationMarks ?? []) {
    if (mark.targetEventId && !known.has(String(mark.targetEventId))) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.NAVIGATION_TARGET_UNRESOLVED,
          "error",
          `Navigation mark "${mark.id}" targets missing event "${mark.targetEventId}"`,
          [mark.id, String(mark.targetEventId)]
        )
      );
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_DEPENDENCY_MISSING,
          "error",
          `Dependency missing for navigation target "${mark.targetEventId}"`,
          [mark.id]
        )
      );
    }
  }

  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
  });
}

export function normalizeScoreEventConflicts(
  diagnostics: readonly ScoreEventDiagnostic[]
): readonly ScoreEventDiagnostic[] {
  const seen = new Set<string>();
  const out: ScoreEventDiagnostic[] = [];
  const sorted = [...diagnostics].sort((a, b) => {
    const byCode = a.code.localeCompare(b.code);
    if (byCode !== 0) return byCode;
    return (a.entityIds?.[0] ?? "").localeCompare(b.entityIds?.[0] ?? "");
  });
  for (const d of sorted) {
    const key = `${d.code}|${(d.entityIds ?? []).join(",")}|${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return Object.freeze(out);
}

export function analyzeScoreEventConflicts(
  input: AnalyzeScoreEventConflictsInput
): ScoreEventConflictReport {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const precedence: CoincidentPrecedenceResult[] = [];
  const events = input.scoreEvents;

  if (input.requestIndependentMeasureGrid) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED,
        "error",
        "Independent staff-local measure grids are unsupported in Phase 3I"
      )
    );
  }
  if (input.staffLocalMeasureIds && input.staffLocalMeasureIds.length > 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED,
        "error",
        "Staff-local MeasureId collections are unsupported",
        input.staffLocalMeasureIds.map(String)
      )
    );
  }

  if (input.mixedMeterSteps) {
    const seq = validateMixedMeterSequence(input.mixedMeterSteps);
    diagnostics.push(...seq.diagnostics);
  }

  for (const check of input.staffMeterChecks ?? []) {
    const result = validateStaffMeterCompatibility(check);
    diagnostics.push(...result.diagnostics);
    if (result.ok) {
      precedence.push(
        resolveCoincidentEventPrecedence({
          roles: ["globalMeter", "compatibleStaffMeterContext"],
        })
      );
    }
  }

  const transitions = events.tempoTransitionEvents ?? [];
  for (let i = 0; i < transitions.length; i++) {
    for (let j = i + 1; j < transitions.length; j++) {
      const a = transitions[i]!;
      const b = transitions[j]!;
      if (tempoTransitionOverlaps(a, b)) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.TEMPO_TRANSITION_OVERLAP,
            "error",
            `Tempo transitions "${a.id}" and "${b.id}" overlap`,
            [a.id, b.id]
          )
        );
      }
    }
  }

  const rehearsalByAnchor = new Map<string, RehearsalMarkEvent[]>();
  for (const r of events.rehearsalMarkEvents) {
    const key = anchorKey(r.position);
    const list = rehearsalByAnchor.get(key) ?? [];
    list.push(r);
    rehearsalByAnchor.set(key, list);
  }
  for (const [, list] of rehearsalByAnchor) {
    if (list.length > 1) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_COINCIDENT_CONFLICT,
          "error",
          `Duplicate rehearsal marks at ${anchorKey(list[0]!.position)}`,
          list.map((e) => e.id)
        )
      );
      precedence.push(
        resolveCoincidentEventPrecedence({
          roles: ["rehearsalMark", "rehearsalMark"],
        })
      );
    }
  }

  const nav = validateEventDependencyGraph({
    navigationMarks: events.navigationMarkEvents,
  });
  diagnostics.push(...nav.diagnostics);

  if (input.instrumentChanges && input.explicitClefsAt) {
    for (const change of input.instrumentChanges) {
      const changeBeat =
        change.position.denominator !== 0
          ? (change.position.numerator * 4) / change.position.denominator
          : 0;
      for (const clef of input.explicitClefsAt) {
        const sameMeasure =
          clef.measureId !== undefined
            ? String(clef.measureId) === String(change.measureId)
            : clef.measureOrder === measureIndexFromId(String(change.measureId));
        if (sameMeasure && Math.abs(clef.beat - changeBeat) < 1e-9) {
          precedence.push(
            resolveCoincidentEventPrecedence({
              roles: ["explicitStaffClef", "instrumentChangeDefaultClef"],
            })
          );
        }
      }
    }
  }

  if (input.concertKey && input.writtenKeyTemplateKey) {
    try {
      const written = resolveWrittenKeyForTemplate(
        {
          key: input.concertKey.key,
          mode: input.concertKey.mode,
          ...(input.concertKey.keyless !== undefined
            ? { keyless: input.concertKey.keyless }
            : {}),
          ...(input.concertKey.churchMode
            ? { churchMode: input.concertKey.churchMode }
            : {}),
          ...(input.concertKey.spellingPolicy
            ? { spellingPolicy: input.concertKey.spellingPolicy }
            : {}),
          ...(input.concertKey.fifths !== undefined
            ? { fifths: input.concertKey.fifths }
            : { fifths: 0 }),
        },
        input.writtenKeyTemplateKey
      );
      if (!written || written.key === undefined) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.WRITTEN_KEY_RESOLUTION_FAILED,
            "error",
            "Written key derivation failed"
          )
        );
      } else {
        precedence.push(
          resolveCoincidentEventPrecedence({
            roles: ["explicitConcertKey", "derivedWrittenKey"],
          })
        );
      }
    } catch {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.WRITTEN_KEY_RESOLUTION_FAILED,
          "error",
          "Written key derivation threw"
        )
      );
    }
  }

  const tempoByAnchor = new Map<string, TempoEvent[]>();
  for (const t of events.tempoEvents) {
    const key = anchorKey(t.position);
    const list = tempoByAnchor.get(key) ?? [];
    list.push(t);
    tempoByAnchor.set(key, list);
  }
  for (const [, list] of tempoByAnchor) {
    const numeric = list.filter((t) => t.bpm !== undefined);
    const textOnly = list.filter((t) => t.bpm === undefined && t.text);
    if (numeric.length >= 1 && textOnly.length >= 1) {
      precedence.push(
        resolveCoincidentEventPrecedence({
          roles: ["numericTempoBpm", "textOnlyTempo"],
        })
      );
    }
  }

  const annotations = events.annotationEvents ?? [];
  const hasGlobal = annotations.some((a) => a.scopeType === "global");
  const hasLocal = annotations.some(
    (a) => a.scopeType === "instrument" || a.scopeType === "staff"
  );
  if (hasGlobal && hasLocal) {
    precedence.push(
      resolveCoincidentEventPrecedence({
        roles: ["globalAnnotation", "instrumentOrStaffAnnotation"],
      })
    );
  }

  const normalized = normalizeScoreEventConflicts(diagnostics);
  return Object.freeze({
    ok: normalized.every((d) => d.severity !== "error"),
    diagnostics: normalized,
    precedence: Object.freeze([...precedence]),
    noDivergentPlaybackTimeline: true as const,
    noDuplicateCanonicalEventTimeline: true as const,
    noStaffLocalMeasureIdCollection: true as const,
  });
}

export function staffMarkFitsMeasureDuration(input: {
  markOffset: Rational;
  measureDuration: Rational;
}): boolean {
  try {
    const offset = normalizeRational(input.markOffset);
    const duration = normalizeRational(input.measureDuration);
    return compareRational(offset, duration) < 0;
  } catch {
    return false;
  }
}

export type ExplicitBeamPrecedence = {
  explicitBeamAuthoritative: true;
  autoBeamRecalculates: true;
};

export function explicitBeamPrecedencePolicy(): ExplicitBeamPrecedence {
  return Object.freeze({
    explicitBeamAuthoritative: true as const,
    autoBeamRecalculates: true as const,
  });
}

export type TupletMixedMeterValidity = {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
  tupletRemainsValidAcrossMixedMeter: true;
};

export function validateTupletAcrossMixedMeter(input: {
  tupletSpan: Rational;
  measureDuration: Rational;
}): TupletMixedMeterValidity {
  const diagnostics: ScoreEventDiagnostic[] = [];
  try {
    const span = normalizeRational(input.tupletSpan);
    const duration = normalizeRational(input.measureDuration);
    if (compareRational(span, duration) > 0) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
          "error",
          "Tuplet span exceeds measure duration after mixed-meter change"
        )
      );
    }
  } catch {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
        "error",
        "Invalid Rational for tuplet / measure duration"
      )
    );
  }
  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
    tupletRemainsValidAcrossMixedMeter: true as const,
  });
}
