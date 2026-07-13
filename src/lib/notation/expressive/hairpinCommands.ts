/**
 * Phase 2F.5D — Pure explicit crescendo / diminuendo hairpin commands.
 * Staff-positioned spans — never pitch-scoped, never inferred from dynamics.
 * Never mutates notes, velocity, or playback automation.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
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
import {
  emptyNoteRoutingState,
  type NoteRoutingState,
} from "@/types/noteRouting";
import type { Rational } from "@/types/scorePosition";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { buildStableHairpinId } from "@/lib/notation/expressive/expressiveMarkIds";
import {
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  isSupportedHairpinKind,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type HairpinKind,
  type HairpinSpan,
  type MarkPlacement,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";

export type HairpinCommandResult = {
  expressiveMarks: ExpressiveMarkState;
  changedHairpinIds: string[];
  diagnostics: ExpressiveMarkDiagnostic[];
  changed: boolean;
  selectedHairpinId: string | null;
};

export type HairpinAnchorInput = {
  instrumentId?: string | null;
  staffId?: string | null;
  measureId?: string | null;
  measureIndex?: number | null;
  position?: Rational | null;
  beatInMeasure?: number | null;
};

export type CreateHairpinInput = {
  kind: HairpinKind;
  start: HairpinAnchorInput;
  end: HairpinAnchorInput;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement?: MarkPlacement;
  /** When set, skip overlap check against this id (update path). */
  ignoreHairpinId?: string | null;
};

export type RemoveHairpinInput = {
  hairpinId?: string | null;
  expressiveMarks: ExpressiveMarkState;
};

export type SetHairpinKindInput = {
  hairpinId: string;
  kind: HairpinKind;
  expressiveMarks: ExpressiveMarkState;
};

export type SetHairpinPlacementInput = {
  hairpinId: string;
  placement: MarkPlacement;
  expressiveMarks: ExpressiveMarkState;
};

export type UpdateHairpinRangeInput = {
  hairpinId: string;
  start?: HairpinAnchorInput | null;
  end?: HairpinAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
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
  input: HairpinAnchorInput,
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

export function resolveHairpinAnchor(
  input: HairpinAnchorInput,
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null
): {
  anchor: StaffPositionAnchor | null;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const instrumentId = input.instrumentId ? String(input.instrumentId) : "";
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
      code: "HAIRPIN_RANGE_EMPTY",
      message:
        "Hairpin anchor requires instrument, staff, measure, and position",
    });
    return { anchor: null, diagnostics };
  }

  if (!isValidRational(position) || normalizeRational(position).numerator < 0) {
    diagnostics.push({
      code: "HAIRPIN_RANGE_INVALID",
      message: "Hairpin anchor position is not a valid non-negative rational",
    });
    return { anchor: null, diagnostics };
  }

  if (document?.staves) {
    const staff = document.staves.find((slot) => String(slot.id) === staffId);
    if (!staff) {
      diagnostics.push({
        code: "HAIRPIN_STAFF_MISMATCH",
        message: `Staff ${staffId} is not in the document`,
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

export function compareHairpinAnchors(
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
 * Ranges conflict when open intervals overlap on the same staff.
 * Touching endpoints (adjacent) are allowed.
 */
export function hairpinsOverlap(
  a: Pick<HairpinSpan, "staffId" | "instrumentId" | "start" | "end" | "id">,
  b: Pick<HairpinSpan, "staffId" | "instrumentId" | "start" | "end" | "id">,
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

  // Strict overlap: a.start < b.end && b.start < a.end
  return a0 < b1 && b0 < a1;
}

export function findOverlappingHairpin(
  state: ExpressiveMarkState,
  candidate: Pick<
    HairpinSpan,
    "staffId" | "instrumentId" | "start" | "end" | "id"
  >,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null,
  ignoreId?: string | null
): HairpinSpan | null {
  for (const mark of Object.values(state.hairpins)) {
    if (ignoreId && String(mark.id) === String(ignoreId)) continue;
    if (hairpinsOverlap(candidate, mark, document)) return mark;
  }
  return null;
}

export function createHairpin(input: CreateHairpinInput): HairpinCommandResult {
  if (!isSupportedHairpinKind(input.kind)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_INVALID",
          message: `Unsupported hairpin kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const startResolved = resolveHairpinAnchor(input.start, input.document);
  const endResolved = resolveHairpinAnchor(input.end, input.document);
  const diagnostics = [
    ...startResolved.diagnostics,
    ...endResolved.diagnostics,
  ];

  if (!startResolved.anchor || !endResolved.anchor) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics:
        diagnostics.length > 0
          ? diagnostics
          : [
              {
                code: "HAIRPIN_RANGE_EMPTY",
                message: "Hairpin requires valid start and end anchors",
              },
            ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const start = startResolved.anchor;
  const end = endResolved.anchor;

  if (String(start.instrumentId) !== String(end.instrumentId)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_INSTRUMENT_MISMATCH",
          message: "Hairpin start and end must share the same instrument",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  if (String(start.staffId) !== String(end.staffId)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_STAFF_MISMATCH",
          message: "Hairpin start and end must share the same staff",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const order = compareHairpinAnchors(start, end, input.document);
  if (order == null) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_INVALID",
          message: "Hairpin range cannot be ordered",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }
  if (order === 0) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_EMPTY",
          message: "Hairpin duration must be non-zero",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }
  if (order > 0) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_REVERSED",
          message: "Hairpin start must be before end",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const id = buildStableHairpinId(
    start.instrumentId,
    start.staffId,
    start.measureId,
    start.position,
    end.measureId,
    end.position,
    input.kind
  );

  const candidate: HairpinSpan = {
    mark: "hairpin",
    id,
    instrumentId: start.instrumentId as InstrumentId,
    staffId: start.staffId as StaffId,
    start,
    end,
    kind: input.kind,
    placement: input.placement ?? "auto",
    origin: "explicit",
  };

  const overlap = findOverlappingHairpin(
    input.expressiveMarks,
    candidate,
    input.document,
    input.ignoreHairpinId
  );
  if (overlap) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_OVERLAP_CONFLICT",
          markId: String(overlap.id),
          message: `Hairpin overlaps existing hairpin ${String(overlap.id)}`,
        },
      ],
      changed: false,
      selectedHairpinId: String(overlap.id),
    };
  }

  if (
    input.expressiveMarks.hairpins[String(id)] &&
    String(input.ignoreHairpinId) !== String(id)
  ) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_OVERLAP_CONFLICT",
          markId: String(id),
          message: "Identical hairpin already exists at this range",
        },
      ],
      changed: false,
      selectedHairpinId: String(id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.hairpins[String(id)] = candidate;

  return {
    expressiveMarks: next,
    changedHairpinIds: [String(id)],
    diagnostics: [],
    changed: true,
    selectedHairpinId: String(id),
  };
}

export function removeHairpin(input: RemoveHairpinInput): HairpinCommandResult {
  const id = input.hairpinId ? String(input.hairpinId) : null;
  if (!id || !input.expressiveMarks.hairpins[id]) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_EMPTY",
          message: "No hairpin selected to remove",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  delete next.hairpins[id];
  return {
    expressiveMarks: next,
    changedHairpinIds: [id],
    diagnostics: [],
    changed: true,
    selectedHairpinId: null,
  };
}

export function setHairpinKind(
  input: SetHairpinKindInput
): HairpinCommandResult {
  if (!isSupportedHairpinKind(input.kind)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_INVALID",
          message: `Unsupported hairpin kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const existing = input.expressiveMarks.hairpins[String(input.hairpinId)];
  if (!existing) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_EMPTY",
          message: "Hairpin not found",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  if (existing.kind === input.kind) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [],
      changed: false,
      selectedHairpinId: String(existing.id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  delete next.hairpins[String(existing.id)];
  const id = buildStableHairpinId(
    existing.instrumentId,
    existing.staffId,
    existing.start.measureId,
    existing.start.position,
    existing.end.measureId,
    existing.end.position,
    input.kind
  );
  next.hairpins[String(id)] = {
    ...existing,
    id,
    kind: input.kind,
  };

  return {
    expressiveMarks: next,
    changedHairpinIds: [String(id)],
    diagnostics: [],
    changed: true,
    selectedHairpinId: String(id),
  };
}

export function setHairpinPlacement(
  input: SetHairpinPlacementInput
): HairpinCommandResult {
  const existing = input.expressiveMarks.hairpins[String(input.hairpinId)];
  if (!existing) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_EMPTY",
          message: "Hairpin not found",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  if (existing.placement === input.placement) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [],
      changed: false,
      selectedHairpinId: String(existing.id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.hairpins[String(existing.id)] = {
    ...existing,
    placement: input.placement,
  };

  return {
    expressiveMarks: next,
    changedHairpinIds: [String(existing.id)],
    diagnostics: [],
    changed: true,
    selectedHairpinId: String(existing.id),
  };
}

export function updateHairpinRange(
  input: UpdateHairpinRangeInput
): HairpinCommandResult {
  const existing = input.expressiveMarks.hairpins[String(input.hairpinId)];
  if (!existing) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedHairpinIds: [],
      diagnostics: [
        {
          code: "HAIRPIN_RANGE_EMPTY",
          message: "Hairpin not found",
        },
      ],
      changed: false,
      selectedHairpinId: null,
    };
  }

  const startInput: HairpinAnchorInput = input.start ?? {
    instrumentId: String(existing.start.instrumentId),
    staffId: String(existing.start.staffId),
    measureId: String(existing.start.measureId),
    position: existing.start.position,
  };
  const endInput: HairpinAnchorInput = input.end ?? {
    instrumentId: String(existing.end.instrumentId),
    staffId: String(existing.end.staffId),
    measureId: String(existing.end.measureId),
    position: existing.end.position,
  };

  const without = cloneExpressiveMarkState(input.expressiveMarks);
  delete without.hairpins[String(existing.id)];

  return createHairpin({
    kind: existing.kind,
    start: startInput,
    end: endInput,
    expressiveMarks: without,
    document: input.document,
    placement: existing.placement,
    ignoreHairpinId: String(existing.id),
  });
}

export function emptyHairpinCommandResult(
  state?: ExpressiveMarkState
): HairpinCommandResult {
  return {
    expressiveMarks: state ?? emptyExpressiveMarkState(),
    changedHairpinIds: [],
    diagnostics: [],
    changed: false,
    selectedHairpinId: null,
  };
}

export type ResolveHairpinRangeFromNotesInput = {
  noteIds: readonly string[];
  tracks: Tracks;
  instrumentId: string;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline" | "staffTrackMappings"
  >;
  noteRouting?: NoteRoutingState | null;
  measureBeats?: number;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

function findTrackNote(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

/**
 * Derive staff-position hairpin anchors from a selected note range.
 * Endpoints need not be unique pitches — earliest/latest onset wins.
 * Staff comes from each note's physical staff; mismatch is rejected later.
 */
export function resolveHairpinRangeFromNotes(
  input: ResolveHairpinRangeFromNotesInput
): {
  start: HairpinAnchorInput | null;
  end: HairpinAnchorInput | null;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const notes = [...new Set(input.noteIds.map(String))]
    .map((id) => findTrackNote(input.tracks, id))
    .filter((note): note is Note => note != null)
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));

  if (notes.length < 2) {
    diagnostics.push({
      code: "HAIRPIN_RANGE_EMPTY",
      message:
        "Hairpin selection requires at least two notes or explicit anchors",
    });
    return { start: null, end: null, diagnostics };
  }

  const measureBeats = input.measureBeats ?? 4;
  const routing = input.noteRouting ?? emptyNoteRoutingState();
  const toAnchor = (note: Note): HairpinAnchorInput | null => {
    const measureIndex = Math.floor(note.time / measureBeats);
    const beatInMeasure = note.time - measureIndex * measureBeats;
    const staffId = resolveStaffForNote(note, input.document, routing);
    if (!staffId) {
      diagnostics.push({
        code: "HAIRPIN_STAFF_MISMATCH",
        message: `Cannot resolve staff for note ${note.id}`,
      });
      return null;
    }
    return {
      instrumentId: input.instrumentId,
      staffId: String(staffId),
      measureIndex,
      beatInMeasure,
    };
  };

  const start = toAnchor(notes[0]!);
  const end = toAnchor(notes[notes.length - 1]!);
  if (!start || !end) {
    return { start: null, end: null, diagnostics };
  }
  return { start, end, diagnostics };
}
