/**
 * Phase 2F.6B — Pure explicit piano pedal span commands.
 * Staff-positioned spans — never pitch-scoped, never inferred from notes.
 * Never mutates notes, velocity, MIDI, or playback sustain.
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
import { buildStablePedalSpanId } from "@/lib/notation/performance/performanceMarkIds";
import {
  documentInstrumentSupportsPedalNotation,
  resolveDocumentPedalInstrumentId,
} from "@/lib/notation/performance/pedalCapability";
import {
  clonePerformanceMarkState,
  isSupportedPedalKind,
  isSupportedPedalStyle,
  type PedalKind,
  type PedalSpan,
  type PedalStyle,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type PedalCommandResult = {
  performanceMarks: PerformanceMarkState;
  changedPedalIds: string[];
  diagnostics: PerformanceMarkDiagnostic[];
  changed: boolean;
  selectedPedalId: string | null;
};

export type PedalAnchorInput = {
  instrumentId?: string | null;
  staffId?: string | null;
  measureId?: string | null;
  measureIndex?: number | null;
  position?: Rational | null;
  beatInMeasure?: number | null;
};

export type CreatePedalSpanInput = {
  kind: PedalKind;
  start: PedalAnchorInput;
  end: PedalAnchorInput;
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  style?: PedalStyle;
  startText?: string;
  endText?: string;
  ignorePedalId?: string | null;
};

export type RemovePedalSpanInput = {
  pedalId?: string | null;
  performanceMarks: PerformanceMarkState;
};

export type SetPedalKindInput = {
  pedalId: string;
  kind: PedalKind;
  performanceMarks: PerformanceMarkState;
  document?: Pick<OrchestralScoreDocument, "timeline" | "instruments"> | null;
};

export type SetPedalStyleInput = {
  pedalId: string;
  style: PedalStyle;
  performanceMarks: PerformanceMarkState;
};

export type UpdatePedalRangeInput = {
  pedalId: string;
  start?: PedalAnchorInput | null;
  end?: PedalAnchorInput | null;
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
};

export type AddPedalChangeInput = {
  pedalId: string;
  change: PedalAnchorInput;
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
};

export type RemovePedalChangeInput = {
  pedalId: string;
  changeIndex: number;
  performanceMarks: PerformanceMarkState;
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
  input: PedalAnchorInput,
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

export function resolvePedalAnchor(
  input: PedalAnchorInput,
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
      code: "PEDAL_RANGE_EMPTY",
      message:
        "Pedal anchor requires instrument, staff, measure, and position",
    });
    return { anchor: null, diagnostics };
  }

  if (!isValidRational(position) || normalizeRational(position).numerator < 0) {
    diagnostics.push({
      code: "PEDAL_RANGE_INVALID",
      message: "Pedal anchor position is not a valid non-negative rational",
    });
    return { anchor: null, diagnostics };
  }

  if (document?.staves) {
    const staff = document.staves.find((slot) => String(slot.id) === staffId);
    if (!staff) {
      diagnostics.push({
        code: "PEDAL_STAFF_MISMATCH",
        message: `Staff ${staffId} is not in the document`,
      });
      return { anchor: null, diagnostics };
    }
    if (String(staff.instrumentId) !== instrumentId) {
      diagnostics.push({
        code: "PEDAL_STAFF_MISMATCH",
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

export function comparePedalAnchors(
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

function anchorFingerprint(anchor: StaffPositionAnchor): string {
  const pos = normalizeRational(anchor.position);
  return [
    String(anchor.instrumentId),
    String(anchor.staffId),
    String(anchor.measureId),
    `${pos.numerator}/${pos.denominator}`,
  ].join("|");
}

/**
 * Same-kind spans conflict when open intervals overlap on the same staff.
 * Adjacent (touching) endpoints are allowed. Different kinds may coexist.
 */
export function pedalsOverlap(
  a: Pick<PedalSpan, "staffId" | "instrumentId" | "start" | "end" | "id" | "kind">,
  b: Pick<PedalSpan, "staffId" | "instrumentId" | "start" | "end" | "id" | "kind">,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null
): boolean {
  if (a.kind !== b.kind) return false;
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

export function findOverlappingPedal(
  state: PerformanceMarkState,
  candidate: Pick<
    PedalSpan,
    "staffId" | "instrumentId" | "start" | "end" | "id" | "kind"
  >,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null,
  ignoreId?: string | null
): PedalSpan | null {
  for (const mark of Object.values(state.pedals)) {
    if (ignoreId && String(mark.id) === String(ignoreId)) continue;
    if (pedalsOverlap(candidate, mark, document)) return mark;
  }
  return null;
}

function defaultStartText(kind: PedalKind): string {
  if (kind === "sostenuto") return "Sost.";
  if (kind === "unaCorda") return "una corda";
  return "Ped.";
}

function defaultEndText(kind: PedalKind): string {
  if (kind === "unaCorda") return "tre corda";
  return "*";
}

export function createPedalSpan(input: CreatePedalSpanInput): PedalCommandResult {
  if (!isSupportedPedalKind(input.kind)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RANGE_INVALID",
          message: `Unsupported pedal kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }

  const style = input.style ?? "line";
  if (!isSupportedPedalStyle(style)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RENDER_STYLE_UNSUPPORTED",
          message: `Unsupported pedal style: ${String(style)}`,
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }

  const startResolved = resolvePedalAnchor(input.start, input.document);
  const endResolved = resolvePedalAnchor(input.end, input.document);
  const diagnostics = [
    ...startResolved.diagnostics,
    ...endResolved.diagnostics,
  ];

  if (!startResolved.anchor || !endResolved.anchor) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics:
        diagnostics.length > 0
          ? diagnostics
          : [
              {
                code: "PEDAL_RANGE_EMPTY",
                message: "Pedal requires valid start and end anchors",
              },
            ],
      changed: false,
      selectedPedalId: null,
    };
  }

  const start = startResolved.anchor;
  const end = endResolved.anchor;

  if (
    !documentInstrumentSupportsPedalNotation(
      input.document,
      String(start.instrumentId)
    )
  ) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_UNSUPPORTED_INSTRUMENT",
          message: `Instrument ${String(start.instrumentId)} does not support pedal notation`,
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }

  if (String(start.instrumentId) !== String(end.instrumentId)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_STAFF_MISMATCH",
          message: "Pedal start and end must share the same instrument",
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }

  if (String(start.staffId) !== String(end.staffId)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_STAFF_MISMATCH",
          message: "Pedal start and end must share the same physical staff",
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }

  const order = comparePedalAnchors(start, end, input.document);
  if (order == null) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RANGE_INVALID",
          message: "Pedal range cannot be ordered",
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }
  if (order === 0) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RANGE_EMPTY",
          message: "Pedal duration must be non-zero",
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }
  if (order > 0) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RANGE_REVERSED",
          message: "Pedal start must be before end",
        },
      ],
      changed: false,
      selectedPedalId: null,
    };
  }

  const id = buildStablePedalSpanId(
    start.instrumentId,
    start.staffId,
    start.measureId,
    start.position,
    end.measureId,
    end.position,
    input.kind,
    style
  );

  const candidate: PedalSpan = {
    mark: "pedal",
    id,
    instrumentId: start.instrumentId as InstrumentId,
    staffId: start.staffId as StaffId,
    start,
    end,
    kind: input.kind,
    style,
    startText: input.startText ?? defaultStartText(input.kind),
    endText: input.endText ?? defaultEndText(input.kind),
    origin: "explicit",
  };

  const overlap = findOverlappingPedal(
    input.performanceMarks,
    candidate,
    input.document,
    input.ignorePedalId
  );
  if (overlap) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_OVERLAP_CONFLICT",
          markId: String(overlap.id),
          message: `Pedal overlaps existing ${overlap.kind} pedal ${String(overlap.id)}`,
        },
      ],
      changed: false,
      selectedPedalId: String(overlap.id),
    };
  }

  if (
    input.performanceMarks.pedals[String(id)] &&
    String(input.ignorePedalId) !== String(id)
  ) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_OVERLAP_CONFLICT",
          markId: String(id),
          message: "Identical pedal already exists at this range",
        },
      ],
      changed: false,
      selectedPedalId: String(id),
    };
  }

  const next = clonePerformanceMarkState(input.performanceMarks);
  if (input.ignorePedalId && next.pedals[String(input.ignorePedalId)]) {
    delete next.pedals[String(input.ignorePedalId)];
  }
  next.pedals[String(id)] = candidate;

  return {
    performanceMarks: next,
    changedPedalIds: [String(id)],
    diagnostics: [],
    changed: true,
    selectedPedalId: String(id),
  };
}

export function removePedalSpan(input: RemovePedalSpanInput): PedalCommandResult {
  const id = input.pedalId ? String(input.pedalId) : "";
  if (!id || !input.performanceMarks.pedals[id]) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: null,
    };
  }
  const next = clonePerformanceMarkState(input.performanceMarks);
  delete next.pedals[id];
  return {
    performanceMarks: next,
    changedPedalIds: [id],
    diagnostics: [],
    changed: true,
    selectedPedalId: null,
  };
}

export function setPedalKind(input: SetPedalKindInput): PedalCommandResult {
  const id = String(input.pedalId);
  const existing = input.performanceMarks.pedals[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: null,
    };
  }
  if (!isSupportedPedalKind(input.kind)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RANGE_INVALID",
          markId: id,
          message: `Unsupported pedal kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedPedalId: id,
    };
  }
  if (existing.kind === input.kind) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: id,
    };
  }

  const candidate: PedalSpan = {
    ...existing,
    kind: input.kind,
    startText: defaultStartText(input.kind),
    endText: defaultEndText(input.kind),
  };
  const overlap = findOverlappingPedal(
    input.performanceMarks,
    candidate,
    input.document,
    id
  );
  if (overlap) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_OVERLAP_CONFLICT",
          markId: String(overlap.id),
          message: `Pedal kind change overlaps ${String(overlap.id)}`,
        },
      ],
      changed: false,
      selectedPedalId: id,
    };
  }

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.pedals[id] = candidate;
  return {
    performanceMarks: next,
    changedPedalIds: [id],
    diagnostics: [],
    changed: true,
    selectedPedalId: id,
  };
}

export function setPedalStyle(input: SetPedalStyleInput): PedalCommandResult {
  const id = String(input.pedalId);
  const existing = input.performanceMarks.pedals[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: null,
    };
  }
  if (!isSupportedPedalStyle(input.style)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_RENDER_STYLE_UNSUPPORTED",
          markId: id,
          message: `Unsupported pedal style: ${String(input.style)}`,
        },
      ],
      changed: false,
      selectedPedalId: id,
    };
  }
  if (existing.style === input.style) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: id,
    };
  }
  const next = clonePerformanceMarkState(input.performanceMarks);
  next.pedals[id] = { ...existing, style: input.style };
  return {
    performanceMarks: next,
    changedPedalIds: [id],
    diagnostics: [],
    changed: true,
    selectedPedalId: id,
  };
}

export function updatePedalRange(
  input: UpdatePedalRangeInput
): PedalCommandResult {
  const id = String(input.pedalId);
  const existing = input.performanceMarks.pedals[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: null,
    };
  }

  const created = createPedalSpan({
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
    style: existing.style,
    startText: existing.startText,
    endText: existing.endText,
    ignorePedalId: id,
  });
  if (!created.changed || !created.selectedPedalId) return created;

  const nextId = created.selectedPedalId;
  const updated = created.performanceMarks.pedals[nextId];
  if (!updated) return created;

  const keptChanges = (existing.changeAnchors ?? []).filter((change) => {
    const afterStart = comparePedalAnchors(updated.start, change, input.document);
    const beforeEnd = comparePedalAnchors(change, updated.end, input.document);
    return afterStart != null && beforeEnd != null && afterStart < 0 && beforeEnd < 0;
  });

  if (keptChanges.length === (existing.changeAnchors?.length ?? 0)) {
    if (keptChanges.length === 0) return created;
  }

  const next = clonePerformanceMarkState(created.performanceMarks);
  next.pedals[nextId] = {
    ...updated,
    changeAnchors: keptChanges.length > 0 ? keptChanges : undefined,
  };
  return {
    ...created,
    performanceMarks: next,
  };
}

export function addPedalChange(input: AddPedalChangeInput): PedalCommandResult {
  const id = String(input.pedalId);
  const existing = input.performanceMarks.pedals[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: null,
    };
  }

  const resolved = resolvePedalAnchor(input.change, input.document);
  if (!resolved.anchor) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: resolved.diagnostics,
      changed: false,
      selectedPedalId: id,
    };
  }
  const change = resolved.anchor;

  if (
    String(change.instrumentId) !== String(existing.instrumentId) ||
    String(change.staffId) !== String(existing.staffId)
  ) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_STAFF_MISMATCH",
          markId: id,
          message: "Pedal change must share the span instrument and staff",
        },
      ],
      changed: false,
      selectedPedalId: id,
    };
  }

  const afterStart = comparePedalAnchors(existing.start, change, input.document);
  const beforeEnd = comparePedalAnchors(change, existing.end, input.document);
  if (
    afterStart == null ||
    beforeEnd == null ||
    !(afterStart < 0 && beforeEnd < 0)
  ) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_CHANGE_OUTSIDE_RANGE",
          markId: id,
          message: "Pedal change must lie strictly inside the span",
        },
      ],
      changed: false,
      selectedPedalId: id,
    };
  }

  const fingerprint = anchorFingerprint(change);
  const existingChanges = existing.changeAnchors ?? [];
  if (existingChanges.some((anchor) => anchorFingerprint(anchor) === fingerprint)) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [
        {
          code: "PEDAL_CHANGE_DUPLICATE",
          markId: id,
          message: "Duplicate pedal change anchor",
        },
      ],
      changed: false,
      selectedPedalId: id,
    };
  }

  const nextChanges = [...existingChanges, change].sort((a, b) => {
    const cmp = comparePedalAnchors(a, b, input.document);
    return cmp ?? 0;
  });

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.pedals[id] = { ...existing, changeAnchors: nextChanges };
  return {
    performanceMarks: next,
    changedPedalIds: [id],
    diagnostics: [],
    changed: true,
    selectedPedalId: id,
  };
}

export function removePedalChange(
  input: RemovePedalChangeInput
): PedalCommandResult {
  const id = String(input.pedalId);
  const existing = input.performanceMarks.pedals[id];
  if (!existing) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: null,
    };
  }
  const changes = existing.changeAnchors ?? [];
  if (
    !Number.isInteger(input.changeIndex) ||
    input.changeIndex < 0 ||
    input.changeIndex >= changes.length
  ) {
    return {
      performanceMarks: input.performanceMarks,
      changedPedalIds: [],
      diagnostics: [],
      changed: false,
      selectedPedalId: id,
    };
  }
  const nextChanges = changes.filter((_, index) => index !== input.changeIndex);
  const next = clonePerformanceMarkState(input.performanceMarks);
  next.pedals[id] = {
    ...existing,
    changeAnchors: nextChanges.length > 0 ? nextChanges : undefined,
  };
  return {
    performanceMarks: next,
    changedPedalIds: [id],
    diagnostics: [],
    changed: true,
    selectedPedalId: id,
  };
}
