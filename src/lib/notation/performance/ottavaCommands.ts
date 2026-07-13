/**
 * Phase 2F.6C — Pure explicit ottava span commands.
 * Staff-positioned spans — never pitch-scoped, never inferred from notes.
 * Never mutates notes, velocity, MIDI, or playback pitch.
 */

import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { StaffPositionAnchor } from "@/types/expressiveMarks";
import { buildStableOttavaSpanId } from "@/lib/notation/performance/performanceMarkIds";
import { resolveDocumentPedalInstrumentId } from "@/lib/notation/performance/pedalCapability";
import {
  clonePerformanceMarkState,
  isSupportedOttavaKind,
  isSupportedOttavaPlacement,
  type OttavaKind,
  type OttavaPlacement,
  type OttavaSpan,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type OttavaCommandResult = {
  performanceMarks: PerformanceMarkState;
  changedOttavaIds: string[];
  diagnostics: PerformanceMarkDiagnostic[];
  changed: boolean;
  selectedOttavaId: string | null;
};

export type OttavaAnchorInput = {
  instrumentId?: string | null;
  staffId?: string | null;
  measureId?: string | null;
  measureIndex?: number | null;
  position?: Rational | null;
  beatInMeasure?: number | null;
};

export type CreateOttavaSpanInput = {
  kind: OttavaKind;
  start: OttavaAnchorInput;
  end: OttavaAnchorInput;
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement?: OttavaPlacement;
  text?: string;
  ignoreOttavaId?: string | null;
};

export type RemoveOttavaSpanInput = {
  ottavaId?: string | null;
  performanceMarks: PerformanceMarkState;
};

export type SetOttavaKindInput = {
  ottavaId: string;
  kind: OttavaKind;
  performanceMarks: PerformanceMarkState;
  document?: Pick<OrchestralScoreDocument, "timeline" | "instruments"> | null;
};

export type SetOttavaPlacementInput = {
  ottavaId: string;
  placement: OttavaPlacement;
  performanceMarks: PerformanceMarkState;
};

export type SetOttavaTextInput = {
  ottavaId: string;
  text: string;
  performanceMarks: PerformanceMarkState;
};

export type UpdateOttavaRangeInput = {
  ottavaId: string;
  start?: OttavaAnchorInput | null;
  end?: OttavaAnchorInput | null;
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
};

function isValidRational(position: Rational): boolean {
  return (
    Number.isFinite(position.numerator) &&
    Number.isFinite(position.denominator) &&
    position.denominator !== 0
  );
}

function beatToRational(beatInMeasure: number): Rational {
  const quarters = Math.round(beatInMeasure * 4);
  return { numerator: quarters, denominator: 16 };
}

function resolveMeasureId(
  input: OttavaAnchorInput,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null
): MeasureId | null {
  if (input.measureId) return asMeasureId(String(input.measureId));
  if (
    input.measureIndex != null &&
    Number.isFinite(input.measureIndex) &&
    document?.timeline
  ) {
    const hit = document.timeline.measures.find(
      (measure) => measure.order === input.measureIndex
    );
    if (hit) return hit.id;
  }
  return null;
}

export function resolveOttavaAnchor(
  input: OttavaAnchorInput,
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null
): {
  anchor: StaffPositionAnchor | null;
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const rawInstrumentId = input.instrumentId ? String(input.instrumentId) : "";
  const instrumentId =
    resolveDocumentPedalInstrumentId(document, rawInstrumentId) ??
    rawInstrumentId;
  const staffId = input.staffId ? String(input.staffId) : "";
  const measureId = resolveMeasureId(input, document);
  const position =
    input.position != null
      ? input.position
      : input.beatInMeasure != null && Number.isFinite(input.beatInMeasure)
        ? beatToRational(input.beatInMeasure)
        : null;

  if (!instrumentId || !staffId || !measureId || position == null) {
    diagnostics.push({
      code: "OTTAVA_RANGE_EMPTY",
      message:
        "Ottava anchor requires instrument, staff, measure, and position",
    });
    return { anchor: null, diagnostics };
  }

  if (!isValidRational(position) || normalizeRational(position).numerator < 0) {
    diagnostics.push({
      code: "OTTAVA_RANGE_INVALID",
      message: "Ottava anchor position is not a valid non-negative rational",
    });
    return { anchor: null, diagnostics };
  }

  if (document?.staves) {
    const staff = document.staves.find((slot) => String(slot.id) === staffId);
    if (!staff) {
      diagnostics.push({
        code: "OTTAVA_STAFF_MISMATCH",
        message: `Staff ${staffId} is not in the document`,
      });
      return { anchor: null, diagnostics };
    }
    if (String(staff.instrumentId) !== instrumentId) {
      diagnostics.push({
        code: "OTTAVA_STAFF_MISMATCH",
        message: `Staff ${staffId} does not belong to instrument ${instrumentId}`,
      });
      return { anchor: null, diagnostics };
    }
  }

  return {
    anchor: {
      instrumentId: asInstrumentId(instrumentId),
      staffId: asStaffId(staffId),
      measureId,
      position: normalizeRational(position),
    },
    diagnostics,
  };
}

function parseMeasureOrder(
  measureId: MeasureId | string,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null
): number | null {
  const key = String(measureId);
  const fromDoc = document?.timeline?.measures.find(
    (measure) => String(measure.id) === key
  )?.order;
  if (fromDoc != null && Number.isFinite(fromDoc)) return fromDoc;
  const match = /^m(\d+)$/i.exec(key);
  if (match) return Number(match[1]);
  const trailing = /(\d+)$/.exec(key);
  if (trailing) return Number(trailing[1]);
  return null;
}

export function compareOttavaAnchors(
  a: StaffPositionAnchor,
  b: StaffPositionAnchor,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null
): -1 | 0 | 1 | null {
  const orderA = parseMeasureOrder(a.measureId, document);
  const orderB = parseMeasureOrder(b.measureId, document);
  if (orderA == null || orderB == null) return null;
  if (orderA < orderB) return -1;
  if (orderA > orderB) return 1;
  return compareRational(a.position, b.position);
}

function absoluteBeat(
  anchor: StaffPositionAnchor,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null,
  measureBeats = 4
): number | null {
  const order = parseMeasureOrder(anchor.measureId, document);
  if (order == null) return null;
  const pos = normalizeRational(anchor.position);
  const beatInMeasure = (pos.numerator / pos.denominator) * 4;
  return order * measureBeats + beatInMeasure;
}

/**
 * Any overlapping ottava spans conflict on the same staff+instrument.
 * All kinds are incompatible with each other. Adjacent endpoints allowed.
 */
export function ottavasOverlap(
  a: Pick<OttavaSpan, "staffId" | "instrumentId" | "start" | "end" | "id">,
  b: Pick<OttavaSpan, "staffId" | "instrumentId" | "start" | "end" | "id">,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null
): boolean {
  if (String(a.staffId) !== String(b.staffId)) return false;
  if (String(a.instrumentId) !== String(b.instrumentId)) return false;
  if (String(a.id) === String(b.id)) return false;

  const a0 = absoluteBeat(a.start, document);
  const a1 = absoluteBeat(a.end, document);
  const b0 = absoluteBeat(b.start, document);
  const b1 = absoluteBeat(b.end, document);
  if (a0 == null || a1 == null || b0 == null || b1 == null) return false;
  return a0 < b1 && b0 < a1;
}

export function findOverlappingOttava(
  state: PerformanceMarkState,
  candidate: Pick<
    OttavaSpan,
    "staffId" | "instrumentId" | "start" | "end" | "id"
  >,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null,
  ignoreId?: string | null
): OttavaSpan | null {
  for (const mark of Object.values(state.ottavas)) {
    if (ignoreId && String(mark.id) === String(ignoreId)) continue;
    if (ottavasOverlap(candidate, mark, document)) return mark;
  }
  return null;
}

function defaultOttavaText(kind: OttavaKind): string {
  return kind;
}

export function createOttavaSpan(
  input: CreateOttavaSpanInput
): OttavaCommandResult {
  if (!isSupportedOttavaKind(input.kind)) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_KIND_UNSUPPORTED",
          message: `Unsupported ottava kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }

  const placement = input.placement ?? "auto";
  if (!isSupportedOttavaPlacement(placement)) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_RANGE_INVALID",
          message: `Unsupported ottava placement: ${String(placement)}`,
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }

  const startResolved = resolveOttavaAnchor(input.start, input.document);
  const endResolved = resolveOttavaAnchor(input.end, input.document);
  const diagnostics = [
    ...startResolved.diagnostics,
    ...endResolved.diagnostics,
  ];

  if (!startResolved.anchor || !endResolved.anchor) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics:
        diagnostics.length > 0
          ? diagnostics
          : [
              {
                code: "OTTAVA_RANGE_EMPTY",
                message: "Ottava requires valid start and end anchors",
              },
            ],
      changed: false,
      selectedOttavaId: null,
    };
  }

  const start = startResolved.anchor;
  const end = endResolved.anchor;

  if (String(start.instrumentId) !== String(end.instrumentId)) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_STAFF_MISMATCH",
          message: "Ottava start and end must share the same instrument",
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }

  if (String(start.staffId) !== String(end.staffId)) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_STAFF_MISMATCH",
          message: "Ottava start and end must share the same physical staff",
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }

  const order = compareOttavaAnchors(start, end, input.document);
  if (order == null) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_RANGE_INVALID",
          message: "Ottava range cannot be ordered",
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }
  if (order === 0) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_RANGE_EMPTY",
          message: "Ottava duration must be non-zero",
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }
  if (order > 0) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_RANGE_REVERSED",
          message: "Ottava start must be before end",
        },
      ],
      changed: false,
      selectedOttavaId: null,
    };
  }

  const id = buildStableOttavaSpanId(
    start.instrumentId,
    start.staffId,
    start.measureId,
    start.position,
    end.measureId,
    end.position,
    input.kind
  );

  const candidate: OttavaSpan = {
    mark: "ottava",
    id,
    instrumentId: start.instrumentId as InstrumentId,
    staffId: start.staffId as StaffId,
    start,
    end,
    kind: input.kind,
    placement,
    text: input.text ?? defaultOttavaText(input.kind),
    origin: "explicit",
  };

  const overlap = findOverlappingOttava(
    input.performanceMarks,
    candidate,
    input.document,
    input.ignoreOttavaId
  );
  if (overlap) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_OVERLAP_CONFLICT",
          markId: String(overlap.id),
          message: `Ottava overlaps existing ${overlap.kind} ottava ${String(overlap.id)}`,
        },
      ],
      changed: false,
      selectedOttavaId: String(overlap.id),
    };
  }

  if (
    input.performanceMarks.ottavas[String(id)] &&
    String(input.ignoreOttavaId) !== String(id)
  ) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_OVERLAP_CONFLICT",
          markId: String(id),
          message: "Identical ottava already exists at this range",
        },
      ],
      changed: false,
      selectedOttavaId: String(id),
    };
  }

  const next = clonePerformanceMarkState(input.performanceMarks);
  if (input.ignoreOttavaId && next.ottavas[String(input.ignoreOttavaId)]) {
    delete next.ottavas[String(input.ignoreOttavaId)];
  }
  next.ottavas[String(id)] = candidate;

  return {
    performanceMarks: next,
    changedOttavaIds: [String(id)],
    diagnostics: [],
    changed: true,
    selectedOttavaId: String(id),
  };
}

export function removeOttavaSpan(
  input: RemoveOttavaSpanInput
): OttavaCommandResult {
  const id = input.ottavaId ? String(input.ottavaId) : "";
  if (!id || !input.performanceMarks.ottavas[id]) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: null,
    };
  }
  const next = clonePerformanceMarkState(input.performanceMarks);
  delete next.ottavas[id];
  return {
    performanceMarks: next,
    changedOttavaIds: [id],
    diagnostics: [],
    changed: true,
    selectedOttavaId: null,
  };
}

export function setOttavaKind(input: SetOttavaKindInput): OttavaCommandResult {
  const id = String(input.ottavaId);
  const existing = input.performanceMarks.ottavas[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: null,
    };
  }
  if (!isSupportedOttavaKind(input.kind)) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_KIND_UNSUPPORTED",
          markId: id,
          message: `Unsupported ottava kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedOttavaId: id,
    };
  }
  if (existing.kind === input.kind) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: id,
    };
  }

  const candidate: OttavaSpan = {
    ...existing,
    kind: input.kind,
    text: defaultOttavaText(input.kind),
  };
  const overlap = findOverlappingOttava(
    input.performanceMarks,
    candidate,
    input.document,
    id
  );
  if (overlap) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_OVERLAP_CONFLICT",
          markId: String(overlap.id),
          message: `Ottava kind change overlaps ${String(overlap.id)}`,
        },
      ],
      changed: false,
      selectedOttavaId: id,
    };
  }

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.ottavas[id] = candidate;
  return {
    performanceMarks: next,
    changedOttavaIds: [id],
    diagnostics: [],
    changed: true,
    selectedOttavaId: id,
  };
}

export function setOttavaPlacement(
  input: SetOttavaPlacementInput
): OttavaCommandResult {
  const id = String(input.ottavaId);
  const existing = input.performanceMarks.ottavas[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: null,
    };
  }
  if (!isSupportedOttavaPlacement(input.placement)) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [
        {
          code: "OTTAVA_RANGE_INVALID",
          markId: id,
          message: `Unsupported ottava placement: ${String(input.placement)}`,
        },
      ],
      changed: false,
      selectedOttavaId: id,
    };
  }
  if (existing.placement === input.placement) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: id,
    };
  }
  const next = clonePerformanceMarkState(input.performanceMarks);
  next.ottavas[id] = { ...existing, placement: input.placement };
  return {
    performanceMarks: next,
    changedOttavaIds: [id],
    diagnostics: [],
    changed: true,
    selectedOttavaId: id,
  };
}

export function setOttavaText(input: SetOttavaTextInput): OttavaCommandResult {
  const id = String(input.ottavaId);
  const existing = input.performanceMarks.ottavas[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: null,
    };
  }
  if (existing.text === input.text) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: id,
    };
  }
  const next = clonePerformanceMarkState(input.performanceMarks);
  next.ottavas[id] = { ...existing, text: input.text };
  return {
    performanceMarks: next,
    changedOttavaIds: [id],
    diagnostics: [],
    changed: true,
    selectedOttavaId: id,
  };
}

export function updateOttavaRange(
  input: UpdateOttavaRangeInput
): OttavaCommandResult {
  const id = String(input.ottavaId);
  const existing = input.performanceMarks.ottavas[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedOttavaIds: [],
      diagnostics: [],
      changed: false,
      selectedOttavaId: null,
    };
  }

  return createOttavaSpan({
    kind: existing.kind,
    start: input.start ?? {
      instrumentId: String(existing.start.instrumentId),
      staffId: String(existing.start.staffId),
      measureId: String(existing.start.measureId),
      position: existing.start.position,
    },
    end: input.end ?? {
      instrumentId: String(existing.end.instrumentId),
      staffId: String(existing.end.staffId),
      measureId: String(existing.end.measureId),
      position: existing.end.position,
    },
    performanceMarks: input.performanceMarks,
    document: input.document,
    placement: existing.placement,
    text: existing.text,
    ignoreOttavaId: id,
  });
}
