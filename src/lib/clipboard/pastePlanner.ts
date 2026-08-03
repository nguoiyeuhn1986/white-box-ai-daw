/**
 * Phase 3E.3 — Pure clipboard paste planner.
 *
 * Maps a ClipboardFragment onto a validated destination and emits planned
 * INSERT payloads + remapping tables. Never mutates score state, history,
 * EditRevision, cache, or the clipboard store.
 */

import {
  FULL_SCORE_INSERT_COMMAND_VERSION,
  INSERT_FULL_SCORE_NOTE_V1,
  type InsertFullScoreNotePayloadV1,
} from "@/lib/editing/commandBus/fullScoreInsertCommands";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import { parsePitchStringToFullScoreInput } from "@/lib/fullScoreEdit/pitchEdit";
import {
  fullScorePositionToBeatInMeasure,
} from "@/lib/fullScoreInput/durationPitch";
import { notationDurationToFullScoreBase } from "@/lib/fullScoreInput/keyboardPolicy";
import type { FullScoreInputDuration } from "@/lib/fullScoreInput/types";
import { resolvePartVoiceInputContext } from "@/lib/notation/voices/partVoiceAwareInput";
import type { VoiceOrdinal } from "@/lib/notation/voices/types";
import { beatsToNotationDuration } from "@/lib/notationUtils";
import {
  beatUnitsToWholeOffset,
  isNegativeRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import {
  CLIPBOARD_FRAGMENT_VERSION,
  type ClipboardFragment,
  type ClipboardNoteEntry,
} from "./types";
import { validateClipboardFragment } from "./fragment";
import type {
  ClipboardPasteContext,
  ClipboardPasteDestination,
  ClipboardPasteOptions,
  ClipboardPastePlan,
  ClipboardPastePlanResult,
  PlannedPasteMetadataRemap,
  PlannedPasteNoteInsert,
} from "./pasteTypes";
import { defaultClipboardPasteOptions } from "./pasteTypes";

export type PlanClipboardPasteInput = {
  /** Read-only score snapshot for existing-ID collision checks only. */
  state: Readonly<CommandBusHistoryState>;
  fragment: ClipboardFragment;
  destination: ClipboardPasteDestination;
  options?: Partial<ClipboardPasteOptions>;
  context: ClipboardPasteContext;
};

function pushDiag(
  diagnostics: ClipboardDiagnostic[],
  code: ClipboardDiagnostic["code"],
  message: string,
  entityIds?: string[]
): void {
  diagnostics.push({
    code,
    severity: "error",
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds } : {}),
  });
}

function inIdList(
  list: ReadonlySet<string> | readonly string[] | undefined,
  id: string
): boolean {
  if (list === undefined) return true;
  if (list instanceof Set) return list.has(id);
  return (list as readonly string[]).map(String).includes(id);
}

function staffIdsForInstrument(
  table: ClipboardPasteContext["staffIdsByInstrument"],
  instrumentId: string
): readonly StaffId[] {
  if (table instanceof Map) {
    return table.get(instrumentId) ?? [];
  }
  return (table as Readonly<Record<string, readonly StaffId[]>>)[instrumentId] ?? [];
}

function collectExistingNoteIds(
  state: Readonly<CommandBusHistoryState>
): Set<string> {
  const ids = new Set<string>();
  for (const family of [
    state.tracks.strings,
    state.tracks.woodwinds,
    state.tracks.brass,
    state.tracks.percussion,
  ]) {
    for (const note of family) {
      ids.add(note.id);
    }
  }
  return ids;
}

function isValidRational(r: Rational): boolean {
  return (
    typeof r === "object" &&
    r !== null &&
    Number.isFinite(r.numerator) &&
    Number.isFinite(r.denominator) &&
    r.denominator !== 0
  );
}

function durationPayloadForNote(
  entry: ClipboardNoteEntry,
  measureBeats: number
): FullScoreInputDuration | null {
  const written = entry.note.writtenDuration;
  if (written) {
    const base = notationDurationToFullScoreBase(written);
    if (!base) return null;
    const dots: 0 | 1 | 2 = entry.note.dotted ? 1 : 0;
    return { base, dots };
  }
  const notation = beatsToNotationDuration(entry.note.duration, measureBeats);
  const base = notationDurationToFullScoreBase(notation);
  if (!base) return null;
  return { base, dots: 0 };
}

function resolveSourceVoiceOrdinal(
  sourceVoiceId: VoiceId,
  voiceDefinitions: ClipboardPasteContext["voiceDefinitions"]
): VoiceOrdinal | null {
  const def = voiceDefinitions.find(
    (v) => String(v.id) === String(sourceVoiceId)
  );
  return def ? def.ordinal : null;
}

function buildStaffMap(
  fragment: ClipboardFragment,
  destination: ClipboardPasteDestination,
  options: ClipboardPasteOptions,
  context: ClipboardPasteContext,
  instrumentMap: ReadonlyMap<string, InstrumentId>,
  diagnostics: ClipboardDiagnostic[]
): Map<string, StaffId> | null {
  const map = new Map<string, StaffId>();

  // Group lanes by source instrument, ordered by sourceStaffIndex within group.
  const lanesBySourceInstrument = new Map<
    string,
    Array<{
      sourceInstrumentId: InstrumentId;
      sourceStaffId: StaffId;
      sourceStaffIndex: number;
    }>
  >();

  const rawLanes =
    fragment.lanes.length > 0
      ? [...fragment.lanes]
      : Array.from(
          new Map(
            fragment.notes.map((n) => [
              String(n.sourceStaffId),
              {
                sourceInstrumentId: n.sourceInstrumentId,
                sourceStaffId: n.sourceStaffId,
                sourceStaffIndex: 0,
              },
            ])
          ).values()
        );

  for (const lane of rawLanes) {
    const key = String(lane.sourceInstrumentId);
    const list = lanesBySourceInstrument.get(key) ?? [];
    list.push({
      sourceInstrumentId: lane.sourceInstrumentId,
      sourceStaffId: lane.sourceStaffId,
      sourceStaffIndex: lane.sourceStaffIndex,
    });
    lanesBySourceInstrument.set(key, list);
  }
  for (const list of lanesBySourceInstrument.values()) {
    list.sort((a, b) => a.sourceStaffIndex - b.sourceStaffIndex);
  }

  if (options.staffMapping === "collapseToDestination") {
    for (const note of fragment.notes) {
      const destInstrument = instrumentMap.get(String(note.sourceInstrumentId));
      if (!destInstrument) {
        pushDiag(
          diagnostics,
          CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
          `No instrument map for ${note.sourceInstrumentId}`,
          [String(note.sourceInstrumentId)]
        );
        return null;
      }
      const order = staffOrderForInstrument(
        context,
        String(destInstrument),
        context.destinationStaffOrder
      );
      const collapseStaff =
        String(destInstrument) === String(destination.instrumentId)
          ? destination.staffId
          : (order[0] ?? destination.staffId);
      map.set(String(note.sourceStaffId), collapseStaff);
    }
    return map;
  }

  if (options.staffMapping === "explicit") {
    const explicit = options.explicitStaffMap;
    if (!explicit) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
        "explicit staffMapping requires explicitStaffMap"
      );
      return null;
    }
    for (const note of fragment.notes) {
      const key = String(note.sourceStaffId);
      const dest = explicit[key];
      if (!dest) {
        pushDiag(
          diagnostics,
          CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
          `Missing explicit staff mapping for ${key}`,
          [key]
        );
        return null;
      }
      map.set(key, asStaffId(String(dest)));
    }
    return map;
  }

  // relative — per source-instrument lane group → dest instrument staff order
  for (const [sourceInst, lanes] of lanesBySourceInstrument) {
    const destInstrument = instrumentMap.get(sourceInst);
    if (!destInstrument) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
        `No instrument map for ${sourceInst}`,
        [sourceInst]
      );
      return null;
    }
    const destStaffs = staffOrderForInstrument(
      context,
      String(destInstrument),
      context.destinationStaffOrder
    );
    if (destStaffs.length === 0) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_STAFF_MAPPING_INVALID,
        `No destination staff order for instrument ${destInstrument}`,
        [String(destInstrument)]
      );
      return null;
    }

    let destIndex = 0;
    if (String(destInstrument) === String(destination.instrumentId)) {
      destIndex = destStaffs.findIndex(
        (id) => String(id) === String(destination.staffId)
      );
      if (destIndex < 0) {
        pushDiag(
          diagnostics,
          CLIPBOARD_DIAGNOSTIC_CODES.PASTE_STAFF_MAPPING_INVALID,
          "Destination staff is not in destination staff order",
          [String(destination.staffId)]
        );
        return null;
      }
    }

    if (lanes.length === 1) {
      map.set(
        String(lanes[0]!.sourceStaffId),
        String(destInstrument) === String(destination.instrumentId)
          ? destination.staffId
          : destStaffs[0]!
      );
      continue;
    }

    if (destIndex + lanes.length > destStaffs.length) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_STAFF_MAPPING_INVALID,
        "Relative paired-staff mapping exceeds destination staff order",
        lanes.map((l) => String(l.sourceStaffId))
      );
      return null;
    }

    for (let i = 0; i < lanes.length; i++) {
      map.set(String(lanes[i]!.sourceStaffId), destStaffs[destIndex + i]!);
    }
  }

  for (const note of fragment.notes) {
    if (!map.has(String(note.sourceStaffId))) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_STAFF_MAPPING_INVALID,
        `Note staff ${note.sourceStaffId} has no relative lane mapping`,
        [String(note.sourceStaffId)]
      );
      return null;
    }
  }
  return map;
}

function staffOrderForInstrument(
  context: ClipboardPasteContext,
  instrumentId: string,
  fallback: readonly StaffId[]
): readonly StaffId[] {
  const table = context.staffOrderByInstrument;
  if (!table) return fallback;
  if (table instanceof Map) {
    return table.get(instrumentId) ?? fallback;
  }
  return (
    (table as Readonly<Record<string, readonly StaffId[]>>)[instrumentId] ??
    fallback
  );
}

function uniqueSourceInstrumentOrder(
  fragment: ClipboardFragment
): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const note of fragment.notes) {
    const id = String(note.sourceInstrumentId);
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  return order;
}

function buildInstrumentMap(
  fragment: ClipboardFragment,
  destination: ClipboardPasteDestination,
  options: ClipboardPasteOptions,
  context: ClipboardPasteContext,
  diagnostics: ClipboardDiagnostic[]
): Map<string, InstrumentId> | null {
  const map = new Map<string, InstrumentId>();
  const sourceOrder = uniqueSourceInstrumentOrder(fragment);

  if (options.instrumentMapping === "sameInstrument") {
    // Collapse mode: all source instruments → destination instrument.
    for (const id of sourceOrder) {
      map.set(id, destination.instrumentId);
    }
    return map;
  }

  if (options.instrumentMapping === "explicit") {
    const explicit = options.explicitInstrumentMap;
    if (!explicit) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
        "explicit instrumentMapping requires explicitInstrumentMap"
      );
      return null;
    }
    const usedTargets = new Set<string>();
    for (const id of sourceOrder) {
      const dest = explicit[id];
      if (!dest) {
        pushDiag(
          diagnostics,
          CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
          `Missing explicit instrument mapping for ${id}`,
          [id]
        );
        return null;
      }
      const destKey = String(dest);
      if (usedTargets.has(destKey)) {
        pushDiag(
          diagnostics,
          CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
          `Ambiguous duplicate instrument target ${destKey}`,
          [destKey]
        );
        return null;
      }
      usedTargets.add(destKey);
      map.set(id, asInstrumentId(destKey));
    }
    return map;
  }

  // relativeOrder — 1:1 from destinationInstrumentOrder anchored at destination
  if (sourceOrder.length === 1) {
    map.set(sourceOrder[0]!, destination.instrumentId);
    return map;
  }

  const destOrder = (context.destinationInstrumentOrder ?? []).map(String);
  if (destOrder.length === 0) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
      "relativeOrder instrument mapping requires destinationInstrumentOrder"
    );
    return null;
  }

  const destUnique = new Set(destOrder);
  if (destUnique.size !== destOrder.length) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
      "destinationInstrumentOrder contains duplicate targets"
    );
    return null;
  }

  const anchor = destOrder.findIndex(
    (id) => id === String(destination.instrumentId)
  );
  if (anchor < 0) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
      "Destination instrument is not in destinationInstrumentOrder",
      [String(destination.instrumentId)]
    );
    return null;
  }

  if (anchor + sourceOrder.length > destOrder.length) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
      "relativeOrder instrument mapping exceeds destinationInstrumentOrder",
      sourceOrder
    );
    return null;
  }

  for (let i = 0; i < sourceOrder.length; i++) {
    map.set(sourceOrder[i]!, asInstrumentId(destOrder[anchor + i]!));
  }
  return map;
}

function mintDestinationNoteId(
  idFactory: ClipboardPasteContext["idFactory"],
  sourceNoteId: NoteId,
  existing: ReadonlySet<string>,
  generated: ReadonlySet<string>,
  sourceIds: ReadonlySet<string>,
  diagnostics: ClipboardDiagnostic[]
): NoteId | null {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cmdId = idFactory.nextCommandId();
    const candidate = asNoteId(`paste-${String(cmdId)}`);
    const key = String(candidate);
    if (key === String(sourceNoteId) || sourceIds.has(key)) {
      continue;
    }
    if (existing.has(key) || generated.has(key)) {
      continue;
    }
    return candidate;
  }
  pushDiag(
    diagnostics,
    CLIPBOARD_DIAGNOSTIC_CODES.PASTE_ID_COLLISION,
    `Unable to mint collision-free destination ID for ${sourceNoteId}`,
    [String(sourceNoteId)]
  );
  pushDiag(
    diagnostics,
    CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_DESTINATION_ID_COLLISION,
    `Unable to mint collision-free destination ID for ${sourceNoteId}`,
    [String(sourceNoteId)]
  );
  return null;
}

function mapNoteOnset(
  entry: ClipboardNoteEntry,
  destination: ClipboardPasteDestination,
  context: ClipboardPasteContext,
  diagnostics: ClipboardDiagnostic[]
): { measureId: MeasureId; position: Rational } | null {
  const measureBeats = context.measureBeats ?? 4;
  const measures = context.measures;
  const destMeasure = measures.find(
    (m) => String(m.id) === String(destination.measureId)
  );
  if (!destMeasure) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MEASURE_NOT_FOUND,
      `Destination measure ${destination.measureId} not found`,
      [String(destination.measureId)]
    );
    return null;
  }

  const destBeatInMeasure = fullScorePositionToBeatInMeasure(
    destination.position
  );
  const relativeBeatInMeasure = fullScorePositionToBeatInMeasure(
    entry.relativePosition
  );
  if (destBeatInMeasure === null || relativeBeatInMeasure === null) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DESTINATION_INVALID,
      "Invalid Rational destination or relative position",
      [String(entry.sourceNoteId)]
    );
    return null;
  }

  if (
    !Number.isInteger(entry.relativeMeasureOffset) ||
    entry.relativeMeasureOffset < 0
  ) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DESTINATION_INVALID,
      `Invalid relativeMeasureOffset for ${entry.sourceNoteId}`,
      [String(entry.sourceNoteId)]
    );
    return null;
  }

  const startBeat =
    destMeasure.order * measureBeats +
    destBeatInMeasure +
    entry.relativeMeasureOffset * measureBeats +
    relativeBeatInMeasure;
  const endBeat = startBeat + entry.note.duration;

  const maxOrder = measures.reduce(
    (max, m) => (m.order > max ? m.order : max),
    -1
  );
  const timelineEndOrder =
    context.timelineEndMeasureOrder ?? maxOrder + 1;
  const timelineEndBeat = timelineEndOrder * measureBeats;

  if (startBeat >= timelineEndBeat) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_TIMELINE_OVERFLOW,
      `Paste onset for ${entry.sourceNoteId} exceeds project timeline`,
      [String(entry.sourceNoteId)]
    );
    return null;
  }

  if (endBeat > timelineEndBeat) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DURATION_OVERFLOW,
      `Paste duration for ${entry.sourceNoteId} overflows available measures`,
      [String(entry.sourceNoteId)]
    );
    return null;
  }

  const noteMeasureOrder = Math.floor(startBeat / measureBeats);
  const noteBeatInMeasure = startBeat - noteMeasureOrder * measureBeats;
  const measure = measures.find((m) => m.order === noteMeasureOrder);
  if (!measure) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MEASURE_NOT_FOUND,
      `No measure at order ${noteMeasureOrder} for ${entry.sourceNoteId}`,
      [String(entry.sourceNoteId)]
    );
    return null;
  }

  // End must also land within an existing measure span (no measure creation).
  const endMeasureOrder = Math.floor((endBeat - 1e-9) / measureBeats);
  for (let order = noteMeasureOrder; order <= endMeasureOrder; order++) {
    if (!measures.some((m) => m.order === order)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DURATION_OVERFLOW,
        `Paste would require missing measure order ${order}`,
        [String(entry.sourceNoteId)]
      );
      return null;
    }
  }

  return {
    measureId: asMeasureId(String(measure.id)),
    position: beatUnitsToWholeOffset(noteBeatInMeasure),
  };
}

function planMetadataRemaps(
  fragment: ClipboardFragment,
  noteIdMap: ReadonlyMap<string, NoteId>
): PlannedPasteMetadataRemap[] {
  const remaps: PlannedPasteMetadataRemap[] = [];
  const mapIds = (ids: readonly NoteId[]): NoteId[] | null => {
    const out: NoteId[] = [];
    for (const id of ids) {
      const dest = noteIdMap.get(String(id));
      if (!dest) return null;
      out.push(dest);
    }
    return out;
  };

  for (const relation of fragment.metadata.relations) {
    const destIds = mapIds(relation.sourceNoteIds);
    if (!destIds) continue;
    remaps.push({
      kind: relation.kind,
      sourceId: relation.sourceRelationId,
      sourceNoteIds: [...relation.sourceNoteIds],
      destinationNoteIds: destIds,
    });
  }
  for (const mark of fragment.metadata.expressiveMarks) {
    if (!mark.sourceNoteIds) continue;
    const destIds = mapIds(mark.sourceNoteIds);
    if (!destIds) continue;
    remaps.push({
      kind: mark.kind,
      sourceId: mark.sourceMarkId,
      sourceNoteIds: [...mark.sourceNoteIds],
      destinationNoteIds: destIds,
    });
  }
  for (const mark of fragment.metadata.performanceMarks) {
    if (!mark.sourceNoteIds) continue;
    const destIds = mapIds(mark.sourceNoteIds);
    if (!destIds) continue;
    remaps.push({
      kind: mark.kind,
      sourceId: mark.sourceMarkId,
      sourceNoteIds: [...mark.sourceNoteIds],
      destinationNoteIds: destIds,
    });
  }
  for (const span of fragment.metadata.staffTimeSpans) {
    remaps.push({
      kind: span.kind,
      sourceId: span.sourceMarkId,
      sourceNoteIds: [],
      destinationNoteIds: [],
    });
  }
  return remaps;
}

/**
 * Plan a paste of `fragment` at `destination` without mutating score state.
 */
export function planClipboardPaste(
  input: PlanClipboardPasteInput
): ClipboardPastePlanResult {
  const diagnostics: ClipboardDiagnostic[] = [];
  const options: ClipboardPasteOptions = {
    ...defaultClipboardPasteOptions(),
    ...input.options,
  };
  const { fragment, destination, context, state } = input;

  if (fragment.version !== CLIPBOARD_FRAGMENT_VERSION) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_VERSION_UNSUPPORTED,
      `Unsupported clipboard fragment version: ${String(fragment.version)}`
    );
    return { ok: false, plan: null, diagnostics };
  }

  const validation = validateClipboardFragment(fragment);
  diagnostics.push(...validation.diagnostics.filter((d) => d.severity === "error"));

  if (fragment.notes.length === 0) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_CLIPBOARD_EMPTY,
      "Cannot paste an empty clipboard fragment"
    );
    return { ok: false, plan: null, diagnostics };
  }

  if (!isValidRational(destination.position) || isNegativeRational(destination.position)) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DESTINATION_INVALID,
      "Destination position must be a non-negative Rational"
    );
  }

  const destMeasure = context.measures.find(
    (m) => String(m.id) === String(destination.measureId)
  );
  if (!destMeasure) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MEASURE_NOT_FOUND,
      `Destination measure ${destination.measureId} does not exist`,
      [String(destination.measureId)]
    );
  }

  const instrumentKey = String(destination.instrumentId);
  if (!inIdList(context.editableInstrumentIds, instrumentKey)) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_INSTRUMENT_NOT_EDITABLE,
      `Instrument ${instrumentKey} is not editable`,
      [instrumentKey]
    );
  }
  if (!inIdList(context.visibleInstrumentIds, instrumentKey)) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_INSTRUMENT_NOT_EDITABLE,
      `Instrument ${instrumentKey} is not visible`,
      [instrumentKey]
    );
  }

  const ownedStaffs = staffIdsForInstrument(
    context.staffIdsByInstrument,
    instrumentKey
  );
  if (
    ownedStaffs.length > 0 &&
    !ownedStaffs.some((id) => String(id) === String(destination.staffId))
  ) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_STAFF_MAPPING_INVALID,
      `Staff ${destination.staffId} does not belong to instrument ${instrumentKey}`,
      [String(destination.staffId), instrumentKey]
    );
  }

  if (options.voiceMapping === "destinationVoice" && !destination.voiceId) {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_VOICE_MAPPING_INVALID,
      "destinationVoice mapping requires destination.voiceId"
    );
  }

  if (options.overflowPolicy !== "reject") {
    pushDiag(
      diagnostics,
      CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DESTINATION_INVALID,
      "Only overflowPolicy \"reject\" is supported in Phase 3E.3"
    );
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, plan: null, diagnostics };
  }

  const instrumentMap = buildInstrumentMap(
    fragment,
    destination,
    options,
    context,
    diagnostics
  );
  if (!instrumentMap) {
    return { ok: false, plan: null, diagnostics };
  }

  // Every mapped destination instrument must be editable / visible.
  for (const destInst of new Set(instrumentMap.values())) {
    const key = String(destInst);
    if (!inIdList(context.editableInstrumentIds, key)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_INSTRUMENT_NOT_EDITABLE,
        `Mapped instrument ${key} is not editable`,
        [key]
      );
    }
    if (!inIdList(context.visibleInstrumentIds, key)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_INSTRUMENT_NOT_EDITABLE,
        `Mapped instrument ${key} is not visible`,
        [key]
      );
    }
  }
  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, plan: null, diagnostics };
  }

  const staffMap = buildStaffMap(
    fragment,
    destination,
    options,
    context,
    instrumentMap,
    diagnostics
  );
  if (!staffMap) {
    return { ok: false, plan: null, diagnostics };
  }

  // Validate mapped staves belong to mapped instruments.
  for (const note of fragment.notes) {
    const destInstrument = instrumentMap.get(String(note.sourceInstrumentId));
    const destStaff = staffMap.get(String(note.sourceStaffId));
    if (!destInstrument || !destStaff) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_MAPPING_INCOMPLETE,
        `Incomplete instrument/staff map for ${note.sourceNoteId}`,
        [String(note.sourceNoteId)]
      );
      continue;
    }
    const owned = staffIdsForInstrument(
      context.staffIdsByInstrument,
      String(destInstrument)
    );
    if (
      owned.length > 0 &&
      !owned.some((id) => String(id) === String(destStaff))
    ) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_STAFF_MAPPING_INVALID,
        `Mapped staff ${destStaff} does not belong to ${destInstrument}`,
        [String(destStaff), String(destInstrument)]
      );
    }
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, plan: null, diagnostics };
  }

  const existingIds = collectExistingNoteIds(state);
  const sourceIds = new Set(fragment.notes.map((n) => String(n.sourceNoteId)));
  const generated = new Set<string>();
  const noteIdMap = new Map<string, NoteId>();
  const voiceMap = new Map<string, VoiceId>();
  const measurePositionMap: Array<{
    sourceNoteId: NoteId;
    measureId: MeasureId;
    position: Rational;
  }> = [];
  const plannedInserts: PlannedPasteNoteInsert[] = [];
  const affectedMeasures = new Set<string>();
  const measureBeats = context.measureBeats ?? 4;

  // Deterministic note order from fragment (already normalized by callers ideally).
  const notes = [...fragment.notes].sort((a, b) => {
    if (a.relativeMeasureOffset !== b.relativeMeasureOffset) {
      return a.relativeMeasureOffset - b.relativeMeasureOffset;
    }
    const pa = a.relativePosition.numerator * b.relativePosition.denominator;
    const pb = b.relativePosition.numerator * a.relativePosition.denominator;
    if (pa !== pb) return pa < pb ? -1 : 1;
    return String(a.sourceNoteId) < String(b.sourceNoteId) ? -1 : 1;
  });

  for (const entry of notes) {
    const destNoteId = mintDestinationNoteId(
      context.idFactory,
      entry.sourceNoteId,
      existingIds,
      generated,
      sourceIds,
      diagnostics
    );
    if (!destNoteId) {
      return { ok: false, plan: null, diagnostics };
    }
    if (String(destNoteId) === String(entry.sourceNoteId)) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_ID_COLLISION,
        "Destination note ID must not reuse source note ID",
        [String(entry.sourceNoteId)]
      );
      return { ok: false, plan: null, diagnostics };
    }

    generated.add(String(destNoteId));
    noteIdMap.set(String(entry.sourceNoteId), destNoteId);

    const destInstrument = instrumentMap.get(String(entry.sourceInstrumentId))!;
    const destStaff = staffMap.get(String(entry.sourceStaffId))!;

    let destVoice: VoiceId;
    if (options.voiceMapping === "destinationVoice") {
      destVoice = asVoiceId(String(destination.voiceId));
    } else {
      const ordinal = resolveSourceVoiceOrdinal(
        entry.sourceVoiceId,
        context.voiceDefinitions
      );
      if (ordinal == null) {
        if (destination.voiceId) {
          destVoice = destination.voiceId;
        } else {
          pushDiag(
            diagnostics,
            CLIPBOARD_DIAGNOSTIC_CODES.PASTE_VOICE_MAPPING_INVALID,
            `Cannot resolve voice ordinal for source voice ${entry.sourceVoiceId}`,
            [String(entry.sourceVoiceId)]
          );
          return { ok: false, plan: null, diagnostics };
        }
      } else {
        const resolved = resolvePartVoiceInputContext({
          instrumentId: String(destInstrument),
          staffId: destStaff,
          voiceOrdinal: ordinal,
          voiceDefinitions: context.voiceDefinitions,
        });
        if (!resolved.ok) {
          pushDiag(
            diagnostics,
            CLIPBOARD_DIAGNOSTIC_CODES.PASTE_VOICE_MAPPING_INVALID,
            resolved.message,
            [String(destStaff), String(ordinal)]
          );
          return { ok: false, plan: null, diagnostics };
        }
        destVoice = resolved.context.voiceId;
      }
    }
    voiceMap.set(String(entry.sourceVoiceId), destVoice);

    const onset = mapNoteOnset(entry, destination, context, diagnostics);
    if (!onset) {
      return { ok: false, plan: null, diagnostics };
    }
    affectedMeasures.add(String(onset.measureId));
    measurePositionMap.push({
      sourceNoteId: entry.sourceNoteId,
      measureId: onset.measureId,
      position: normalizeRational(onset.position),
    });

    const pitch = parsePitchStringToFullScoreInput(entry.note.pitch);
    if (!pitch) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DESTINATION_INVALID,
        `Unparseable pitch "${entry.note.pitch}" for ${entry.sourceNoteId}`,
        [String(entry.sourceNoteId)]
      );
      return { ok: false, plan: null, diagnostics };
    }

    const duration = durationPayloadForNote(entry, measureBeats);
    if (!duration) {
      pushDiag(
        diagnostics,
        CLIPBOARD_DIAGNOSTIC_CODES.PASTE_DESTINATION_INVALID,
        `Unsupported duration for ${entry.sourceNoteId}`,
        [String(entry.sourceNoteId)]
      );
      return { ok: false, plan: null, diagnostics };
    }

    const payload: InsertFullScoreNotePayloadV1 = {
      instrumentId: destInstrument,
      staffId: destStaff,
      measureId: onset.measureId,
      position: normalizeRational(onset.position),
      voiceId: destVoice,
      pitch,
      duration,
      noteId: destNoteId,
      ...(entry.note.velocity <= 0 ? { eventKind: "rest" as const } : {}),
    };

    plannedInserts.push({
      type: INSERT_FULL_SCORE_NOTE_V1,
      version: FULL_SCORE_INSERT_COMMAND_VERSION,
      payload,
      sourceNoteId: entry.sourceNoteId,
    });
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, plan: null, diagnostics };
  }

  const noteIdRecord: Record<string, NoteId> = {};
  for (const [k, v] of noteIdMap) noteIdRecord[k] = v;
  const instrumentRecord: Record<string, InstrumentId> = {};
  for (const [k, v] of instrumentMap) instrumentRecord[k] = v;
  const staffRecord: Record<string, StaffId> = {};
  for (const [k, v] of staffMap) staffRecord[k] = v;
  const voiceRecord: Record<string, VoiceId> = {};
  for (const [k, v] of voiceMap) voiceRecord[k] = v;

  const plan: ClipboardPastePlan = {
    generatedNoteIds: plannedInserts.map((p) => p.payload.noteId),
    noteIdMap: noteIdRecord,
    instrumentMap: instrumentRecord,
    staffMap: staffRecord,
    voiceMap: voiceRecord,
    measurePositionMap,
    plannedInserts,
    plannedMetadataRemaps: planMetadataRemaps(fragment, noteIdMap),
    affectedMeasureIds: [...affectedMeasures]
      .sort()
      .map((id) => asMeasureId(id)),
  };

  return { ok: true, plan, diagnostics };
}
