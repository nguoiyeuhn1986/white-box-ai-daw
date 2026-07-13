import type { Note, NotationDuration, NotationStaffClef } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  NoteId,
  OrchestralScoreDocument,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import { asNoteId, asStaffId } from "@/types/orchestralScore";
import type { CrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import type { CrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import type { TieRelationState } from "@/types/notationTie";
import { emptyTieRelationState } from "@/types/notationTie";
import type { SlurRelationState } from "@/types/notationSlur";
import { emptySlurRelationState } from "@/types/notationSlur";
import type { TupletGroupState } from "@/types/notationTuplet";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import type { BeamOverrideState } from "@/types/beamOverride";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import {
  emptyExpressiveMarkState,
  type ExpressiveMarkState,
} from "@/types/expressiveMarks";
import { prepareArticulationsFromState } from "@/lib/notation/expressive/articulationRender";
import { prepareDynamicsFromState } from "@/lib/notation/expressive/dynamicRender";
import { prepareHairpinsFromState } from "@/lib/notation/expressive/hairpinRender";
import { prepareExpressionTextsFromState } from "@/lib/notation/expressive/expressionTextRender";
import {
  beatsToNotationDuration,
  durationToBeats,
} from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveDisplayStaffForNote } from "@/lib/notation/crossStaffPlacement";
import type { LegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  resolveStaffClefForPartNote,
  type PartNoteRoutingContext,
} from "@/lib/notation/legacyPartStaffLayout";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import type {
  NotationVoiceDefinition,
  VoiceOrdinal,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import {
  detectStemPolicyConflicts,
  resolveVoiceStemPolicy,
} from "@/lib/notation/voices/resolveVoiceStemPolicy";
import { validateMeasureVoiceDurations } from "@/lib/notation/voices/validateMeasureVoiceDurations";
import { tupletOccupiedBeats } from "@/lib/notation/tupletRatios";
import { validateTupletRenderDuration } from "@/lib/notation/tupletRender";
import type {
  PartVoiceTickable,
  PreparePartMeasureVoicesResult,
  PreparedCrossStaffBeam,
  PreparedPartVoiceMeasure,
  PreparedTieRelation,
  PreparedSlurRelation,
  PreparedTupletRelation,
  PreparedBeamOverride,
  PreparedArticulation,
  PreparedDynamicMark,
  PreparedHairpinMark,
  PreparedExpressionTextMark,
  PreparedPedalMark,
  PreparedOttavaMark,
  PreparedSingleTremoloMark,
  PreparedBetweenTremoloMark,
  PreparedArpeggioMark,
  PreparedGlissandoMark,
  VoiceRenderDiagnostic,
} from "@/lib/notation/voices/partVoiceRenderTypes";
import {
  emptyPerformanceMarkState,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import { preparePedalsFromState } from "@/lib/notation/performance/pedalRender";
import { prepareOttavasFromState } from "@/lib/notation/performance/ottavaRender";
import { prepareTremolosFromState } from "@/lib/notation/performance/tremoloRender";
import { prepareArpeggiosFromState } from "@/lib/notation/performance/arpeggioRender";
import { prepareGlissandosFromState } from "@/lib/notation/performance/glissandoRender";

const ONSET_EPS = 0.001;

export type PreparePartMeasureVoicesInput = {
  notes: readonly Note[];
  instrumentId: string;
  measureBeats: number;
  partStaffLayout: LegacyPartStaffLayout;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  crossStaffPlacements?: CrossStaffPlacementState | null;
  /** Explicit beam groups only — never inferred during preparation. */
  crossStaffBeams?: CrossStaffBeamState | null;
  /** Explicit ties only — never inferred during preparation. */
  ties?: TieRelationState | null;
  /** Explicit slurs only — never inferred during preparation. */
  slurs?: SlurRelationState | null;
  /** Explicit tuplets only — never inferred during preparation. */
  tuplets?: TupletGroupState | null;
  /** Explicit same-staff beam overrides only — never inferred. */
  beamOverrides?: BeamOverrideState | null;
  /** Explicit articulations only — never inferred. */
  expressiveMarks?: ExpressiveMarkState | null;
  /** Explicit performance marks (pedals) — never inferred. */
  performanceMarks?: PerformanceMarkState | null;
  document?: (Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  > &
    Partial<Pick<OrchestralScoreDocument, "timeline">>) | null;
};

type TupletOccupyFactor = {
  actualNotes: number;
  normalNotes: number;
};

type SourceEvent = {
  note: Note;
  noteId: NoteId;
  staffId: StaffId;
  displayStaffId: StaffId;
  homeStaffId: StaffId;
  staffIndex: number;
  voiceId: VoiceId;
  voiceOrdinal: VoiceOrdinal;
  stemPolicy: NotationVoiceDefinition["stemPolicy"];
  measureIndex: number;
  onsetInMeasure: number;
  missingAssignment: boolean;
  /** Explicit tuplet group id when this event is a member (never inferred). */
  tupletGroupId: string | null;
  tupletRatio: TupletOccupyFactor | null;
};

function bucketKey(
  staffId: string,
  voiceId: string,
  measureIndex: number
): string {
  return `${staffId}::${voiceId}::${measureIndex}`;
}

function restsForGap(
  gapBeats: number,
  measureBeats: number
): { duration: NotationDuration; dotted?: boolean; beats: number }[] {
  if (gapBeats <= ONSET_EPS) return [];
  if (gapBeats >= measureBeats - ONSET_EPS) {
    const duration = beatsToNotationDuration(measureBeats, measureBeats);
    return [
      {
        duration,
        beats: durationToBeats(duration, measureBeats),
      },
    ];
  }

  const out: { duration: NotationDuration; dotted?: boolean; beats: number }[] =
    [];
  let remaining = gapBeats;
  const order: NotationDuration[] = ["h", "q", "8", "16", "32"];
  for (const dur of order) {
    const beats = durationToBeats(dur, measureBeats);
    while (remaining >= beats - ONSET_EPS) {
      out.push({ duration: dur, beats });
      remaining -= beats;
    }
  }
  return out;
}

function tickableBeats(
  tickable: Pick<PartVoiceTickable, "duration" | "dotted">,
  measureBeats: number
): number {
  return (
    durationToBeats(tickable.duration, measureBeats) *
    (tickable.dotted ? 1.5 : 1)
  );
}

function resolveStaffIndex(
  staffId: StaffId,
  layout: LegacyPartStaffLayout,
  document?: PreparePartMeasureVoicesInput["document"],
  clefFallback?: NotationStaffClef
): number {
  if (document) {
    const staff = document.staves.find(
      (slot) => String(slot.id) === String(staffId)
    );
    if (staff) {
      const layoutIndex = layout.staves.findIndex(
        (slot) => slot.staffIndex === staff.staffIndex
      );
      if (layoutIndex >= 0) return layoutIndex;
      return Math.min(staff.staffIndex, Math.max(layout.staves.length - 1, 0));
    }
  }
  if (clefFallback) {
    const byClef = layout.staves.findIndex((slot) => slot.clef === clefFallback);
    if (byClef >= 0) return byClef;
  }
  return 0;
}

function resolveStaffForEngraving(
  note: Note,
  input: PreparePartMeasureVoicesInput
): {
  displayStaffId: StaffId;
  baselineStaffId: StaffId;
  homePreferredStaffId: StaffId;
  staffIndex: number;
  clef: NotationStaffClef;
} {
  const placements =
    input.crossStaffPlacements ?? emptyCrossStaffPlacementState();
  const routingContext: PartNoteRoutingContext | null = input.document
    ? {
        document: input.document,
        routing: input.noteRouting,
        crossStaffPlacements: placements,
      }
    : null;
  const clef = resolveStaffClefForPartNote(
    note,
    input.partStaffLayout,
    routingContext
  ) as NotationStaffClef;

  let baselineStaffId: StaffId | undefined;
  if (input.document) {
    baselineStaffId = resolveStaffForNote(
      note,
      input.document,
      input.noteRouting
    );
  }

  let displayStaffId = baselineStaffId;
  if (input.document) {
    const resolved = resolveDisplayStaffForNote({
      note,
      document: input.document,
      noteRouting: input.noteRouting,
      crossStaffPlacements: placements,
    });
    if (resolved.baselineStaffId) baselineStaffId = resolved.baselineStaffId;
    displayStaffId = resolved.staffId;
  }

  if (!displayStaffId) {
    const slotIndex = input.partStaffLayout.staves.findIndex(
      (slot) => slot.clef === clef
    );
    const index = slotIndex >= 0 ? slotIndex : 0;
    displayStaffId = asStaffId(`legacy-staff-${input.instrumentId}-${index}`);
  }
  if (!baselineStaffId) baselineStaffId = displayStaffId;

  const staffIndex = resolveStaffIndex(
    displayStaffId,
    input.partStaffLayout,
    input.document,
    clef
  );

  return {
    displayStaffId,
    baselineStaffId,
    homePreferredStaffId: baselineStaffId,
    staffIndex,
    clef,
  };
}

function writtenBeatsForEvent(event: SourceEvent, measureBeats: number): number {
  const duration =
    event.note.writtenDuration ??
    beatsToNotationDuration(event.note.duration, measureBeats);
  const dotted = event.note.dotted ?? false;
  return durationToBeats(duration, measureBeats) * (dotted ? 1.5 : 1);
}

function emitSourceTickable(
  tickables: PartVoiceTickable[],
  members: SourceEvent[],
  measureBeats: number
): void {
  const primary = members[0]!;
  const duration =
    primary.note.writtenDuration ??
    beatsToNotationDuration(primary.note.duration, measureBeats);
  const dotted = primary.note.dotted ?? false;
  if (primary.note.velocity <= 0) {
    tickables.push({
      kind: "rest",
      duration,
      dotted,
      onsetInMeasure: primary.onsetInMeasure,
      generated: false,
      noteIds: members.map((member) => String(member.noteId)),
    });
    return;
  }
  tickables.push({
    kind: "note",
    pitches: members
      .map((member) => member.note.pitch)
      .sort((a, b) => parsePitch(a) - parsePitch(b)),
    duration,
    dotted,
    noteIds: members.map((member) => String(member.noteId)),
    onsetInMeasure: primary.onsetInMeasure,
    generated: false,
  });
}

/**
 * Build onset-preserving tickables for one voice/measure.
 * Generated rests fill gaps / trailing space for VexFlow only.
 * Explicit tuplet membership scales occupied beats without rewriting note data.
 */
function buildTickablesForBucket(
  events: SourceEvent[],
  measureBeats: number
): {
  tickables: PartVoiceTickable[];
  sourceBeats: number;
} {
  const sorted = [...events].sort(
    (a, b) =>
      a.onsetInMeasure - b.onsetInMeasure ||
      parsePitch(a.note.pitch) - parsePitch(b.note.pitch) ||
      String(a.noteId).localeCompare(String(b.noteId))
  );

  const tickables: PartVoiceTickable[] = [];
  let cursor = 0;
  let sourceBeats = 0;
  const consumed = new Set<string>();
  let idx = 0;

  while (idx < sorted.length) {
    const head = sorted[idx]!;
    if (consumed.has(String(head.noteId))) {
      idx += 1;
      continue;
    }

    const onset = Math.max(0, head.onsetInMeasure);
    if (onset > cursor + ONSET_EPS) {
      for (const rest of restsForGap(onset - cursor, measureBeats)) {
        tickables.push({
          kind: "rest",
          duration: rest.duration,
          dotted: rest.dotted,
          onsetInMeasure: cursor,
          generated: true,
          noteIds: [],
        });
        cursor += rest.beats;
      }
    }

    if (head.tupletGroupId && head.tupletRatio) {
      const groupId = head.tupletGroupId;
      const members = sorted.filter(
        (event) =>
          event.tupletGroupId === groupId && !consumed.has(String(event.noteId))
      );
      if (members.length >= 2) {
        let writtenSum = 0;
        for (const member of members) {
          consumed.add(String(member.noteId));
          writtenSum += writtenBeatsForEvent(member, measureBeats);
          emitSourceTickable(tickables, [member], measureBeats);
        }
        const occupied = tupletOccupiedBeats(writtenSum, head.tupletRatio);
        sourceBeats += occupied;
        cursor = Math.max(cursor, onset + occupied);
        idx += 1;
        continue;
      }
    }

    const chord: SourceEvent[] = [head];
    consumed.add(String(head.noteId));
    let look = idx + 1;
    while (
      look < sorted.length &&
      Math.abs(sorted[look]!.onsetInMeasure - onset) < ONSET_EPS &&
      !sorted[look]!.tupletGroupId &&
      !consumed.has(String(sorted[look]!.noteId))
    ) {
      chord.push(sorted[look]!);
      consumed.add(String(sorted[look]!.noteId));
      look += 1;
    }

    emitSourceTickable(tickables, chord, measureBeats);
    const beats = writtenBeatsForEvent(head, measureBeats);
    sourceBeats += beats;
    cursor = Math.max(cursor, onset + beats);
    idx = look;
  }

  if (
    sourceBeats <= measureBeats + ONSET_EPS &&
    cursor < measureBeats - ONSET_EPS
  ) {
    for (const rest of restsForGap(measureBeats - cursor, measureBeats)) {
      tickables.push({
        kind: "rest",
        duration: rest.duration,
        dotted: rest.dotted,
        onsetInMeasure: cursor,
        generated: true,
        noteIds: [],
      });
      cursor += rest.beats;
    }
  }

  return { tickables, sourceBeats };
}

/**
 * Prepare Current Part measure voices for VexFlow:
 * instrument → staff → voice → measure, preserving source onsets.
 * Rendering-only rests are tagged `generated: true` and never mutate notes.
 */
export function preparePartMeasureVoices(
  input: PreparePartMeasureVoicesInput
): PreparePartMeasureVoicesResult {
  const diagnostics: VoiceRenderDiagnostic[] = [];
  const events: SourceEvent[] = [];
  const tupletState = input.tuplets ?? emptyTupletGroupState();

  const tupletByNoteId = new Map<
    string,
    { groupId: string; ratio: TupletOccupyFactor }
  >();
  for (const tuplet of Object.values(tupletState.tuplets)) {
    const ratio = {
      actualNotes: tuplet.actualNotes,
      normalNotes: tuplet.normalNotes,
    };
    for (const noteId of tuplet.noteIds) {
      tupletByNoteId.set(String(noteId), {
        groupId: String(tuplet.id),
        ratio,
      });
    }
  }

  const tupletMemberIds = new Set(tupletByNoteId.keys());

  let maxMeasure = 0;
  for (const note of input.notes) {
    if (note.instrument !== input.instrumentId) continue;
    // Velocity 0 is normally omitted; include when it is an explicit tuplet member rest.
    if (note.velocity === 0 && !tupletMemberIds.has(note.id)) continue;
    if (!note.pitch && note.velocity > 0) continue;

    const physical = resolveStaffForEngraving(note, input);
    const resolved = resolveNoteVoice({
      noteId: note.id,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      // Voice ownership prefers baseline staff — never display override.
      preferredHomeStaffId: physical.homePreferredStaffId,
    });
    if (!resolved) {
      diagnostics.push({
        code: "VOICE_RENDER_ASSIGNMENT_MISSING",
        message: `Could not resolve voice for note ${note.id}`,
        noteId: note.id,
        staffId: String(physical.displayStaffId),
      });
      continue;
    }

    if (
      (resolved.synthesized || !input.voiceRouting.assignments[note.id]) &&
      input.voiceDefinitions.filter(
        (voice) =>
          voice.enabled &&
          String(voice.homeStaffId) === String(resolved.voice.homeStaffId)
      ).length > 1
    ) {
      diagnostics.push({
        code: "VOICE_RENDER_ASSIGNMENT_MISSING",
        message: `Note ${note.id} has no explicit voice assignment; using Voice ${resolved.voice.ordinal}`,
        noteId: note.id,
        voiceId: String(resolved.voice.id),
        staffId: String(physical.displayStaffId),
      });
    }

    const measureIndex = Math.max(
      0,
      Math.floor(note.time / input.measureBeats + 1e-9)
    );
    maxMeasure = Math.max(maxMeasure, measureIndex);
    const onsetInMeasure = note.time - measureIndex * input.measureBeats;
    const tupletMeta = tupletByNoteId.get(note.id) ?? null;

    events.push({
      note,
      noteId: asNoteId(note.id),
      staffId: physical.displayStaffId,
      displayStaffId: physical.displayStaffId,
      homeStaffId: resolved.voice.homeStaffId,
      staffIndex: physical.staffIndex,
      voiceId: resolved.voice.id,
      voiceOrdinal: resolved.voice.ordinal,
      stemPolicy: resolved.voice.stemPolicy,
      measureIndex,
      onsetInMeasure,
      missingAssignment: resolved.synthesized,
      tupletGroupId: tupletMeta?.groupId ?? null,
      tupletRatio: tupletMeta?.ratio ?? null,
    });
  }

  const measureCount = Math.max(maxMeasure + 1, 1);
  const buckets = new Map<string, SourceEvent[]>();
  for (const event of events) {
    const key = bucketKey(
      String(event.staffId),
      String(event.voiceId),
      event.measureIndex
    );
    const list = buckets.get(key) ?? [];
    list.push(event);
    buckets.set(key, list);
  }

  const voicesPerStaffMeasure = new Map<string, Set<string>>();
  for (const event of events) {
    const groupKey = `${event.staffId}::${event.measureIndex}`;
    const set = voicesPerStaffMeasure.get(groupKey) ?? new Set<string>();
    set.add(String(event.voiceId));
    voicesPerStaffMeasure.set(groupKey, set);
  }

  const prepared: PreparedPartVoiceMeasure[] = [];
  const metaForConflict: {
    voiceId: string;
    ordinal: VoiceOrdinal;
    stemPolicy: NotationVoiceDefinition["stemPolicy"];
    staffId: string;
    measureIndex: number;
  }[] = [];

  for (const key of [...buckets.keys()].sort()) {
    const bucketEvents = buckets.get(key)!;
    const sample = bucketEvents[0]!;
    const { tickables, sourceBeats } = buildTickablesForBucket(
      bucketEvents,
      input.measureBeats
    );
    const activeVoices =
      voicesPerStaffMeasure.get(
        `${sample.staffId}::${sample.measureIndex}`
      )?.size ?? 1;
    const stem = resolveVoiceStemPolicy({
      ordinal: sample.voiceOrdinal,
      stemPolicy: sample.stemPolicy,
      activeVoiceCountOnStaff: activeVoices,
      voiceId: String(sample.voiceId),
      staffId: String(sample.staffId),
      measureIndex: sample.measureIndex,
    });

    const durationDiag = validateMeasureVoiceDurations({
      filledBeats: sourceBeats,
      measureBeats: input.measureBeats,
      voiceId: sample.voiceId,
      measureIndex: sample.measureIndex,
      staffId: String(sample.staffId),
    });
    if (durationDiag) diagnostics.push(durationDiag);

    metaForConflict.push({
      voiceId: String(sample.voiceId),
      ordinal: sample.voiceOrdinal,
      stemPolicy: sample.stemPolicy,
      staffId: String(sample.staffId),
      measureIndex: sample.measureIndex,
    });

    // Tuplet-aware source occupation + generated rest padding (never silent truncate).
    const generatedRestBeats = tickables
      .filter((tickable) => tickable.kind === "rest" && tickable.generated)
      .reduce(
        (sum, tickable) => sum + tickableBeats(tickable, input.measureBeats),
        0
      );
    const filledBeats = sourceBeats + generatedRestBeats;

    prepared.push({
      instrumentId: input.instrumentId,
      staffId: sample.displayStaffId,
      displayStaffId: sample.displayStaffId,
      homeStaffId: sample.homeStaffId,
      staffIndex: sample.staffIndex,
      voiceId: sample.voiceId,
      voiceOrdinal: sample.voiceOrdinal,
      stemPolicy: sample.stemPolicy,
      stemDirection: stem.direction,
      measureIndex: sample.measureIndex,
      measureBeats: input.measureBeats,
      tickables,
      sourceNoteIds: bucketEvents.map((event) => event.noteId),
      filledBeats,
      durationValid: !durationDiag,
    });
  }

  diagnostics.push(...detectStemPolicyConflicts({ voices: metaForConflict }));

  const tickableCountsByMeasure = Array.from(
    { length: measureCount },
    (_, measure) => {
      let max = 0;
      for (const voice of prepared) {
        if (voice.measureIndex !== measure) continue;
        max = Math.max(max, voice.tickables.length);
      }
      return max;
    }
  );

  prepared.sort(
    (a, b) =>
      a.staffIndex - b.staffIndex ||
      a.voiceOrdinal - b.voiceOrdinal ||
      a.measureIndex - b.measureIndex
  );

  const noteMeasure = new Map<string, number>();
  for (const voice of prepared) {
    for (const noteId of voice.sourceNoteIds) {
      noteMeasure.set(String(noteId), voice.measureIndex);
    }
  }

  const beamState = input.crossStaffBeams ?? emptyCrossStaffBeamState();
  const preparedBeams: PreparedCrossStaffBeam[] = [];
  for (const group of Object.values(beamState.groups)) {
    const memberMeasures = group.noteIds
      .map((noteId) => noteMeasure.get(String(noteId)))
      .filter((measure): measure is number => measure != null);
    if (memberMeasures.length < 2) continue;
    const measureIndex = memberMeasures[0]!;
    if (!memberMeasures.every((measure) => measure === measureIndex)) continue;
    preparedBeams.push({
      groupId: String(group.id),
      voiceId: group.voiceId,
      measureIndex,
      noteIds: group.noteIds.map(String),
      stemDirection: group.stemDirection,
    });
  }

  const tieState = input.ties ?? emptyTieRelationState();
  const preparedTies: PreparedTieRelation[] = [];
  for (const tie of Object.values(tieState.ties)) {
    const fromMeasure = noteMeasure.get(String(tie.fromNoteId)) ?? null;
    const toMeasure = noteMeasure.get(String(tie.toNoteId)) ?? null;
    if (fromMeasure == null && toMeasure == null) continue;
    preparedTies.push({
      tieId: String(tie.id),
      voiceId: tie.voiceId,
      fromNoteId: String(tie.fromNoteId),
      toNoteId: String(tie.toNoteId),
      placement: tie.placement,
      fromMeasureIndex: fromMeasure,
      toMeasureIndex: toMeasure,
    });
  }

  const slurState = input.slurs ?? emptySlurRelationState();
  const preparedSlurs: PreparedSlurRelation[] = [];
  for (const slur of Object.values(slurState.slurs)) {
    const startMeasure = noteMeasure.get(String(slur.startNoteId)) ?? null;
    const endMeasure = noteMeasure.get(String(slur.endNoteId)) ?? null;
    if (startMeasure == null && endMeasure == null) continue;
    preparedSlurs.push({
      slurId: String(slur.id),
      voiceId: slur.voiceId,
      startNoteId: String(slur.startNoteId),
      endNoteId: String(slur.endNoteId),
      placement: slur.placement,
      startMeasureIndex: startMeasure,
      endMeasureIndex: endMeasure,
    });
  }

  const preparedTuplets: PreparedTupletRelation[] = [];
  for (const tuplet of Object.values(tupletState.tuplets)) {
    const memberMeasures = tuplet.noteIds
      .map((noteId) => noteMeasure.get(String(noteId)))
      .filter((measure): measure is number => measure != null);
    if (memberMeasures.length < 2) continue;
    const measureIndex = memberMeasures[0]!;
    if (!memberMeasures.every((measure) => measure === measureIndex)) {
      diagnostics.push({
        code: "TUPLET_RENDER_DURATION_INVALID",
        message: `Tuplet ${String(tuplet.id)} spans multiple measures and cannot render in this phase`,
        voiceId: String(tuplet.voiceId),
        tupletId: String(tuplet.id),
      });
      continue;
    }

    let writtenBeats = 0;
    for (const voice of prepared) {
      if (voice.measureIndex !== measureIndex) continue;
      for (const tickable of voice.tickables) {
        if (tickable.kind === "rest" && tickable.generated) continue;
        const ids =
          tickable.kind === "note" || tickable.kind === "rest"
            ? tickable.noteIds
            : [];
        if (ids.some((id) => tuplet.noteIds.map(String).includes(id))) {
          writtenBeats += tickableBeats(tickable, input.measureBeats);
        }
      }
    }
    const durationDiag = validateTupletRenderDuration(tuplet, writtenBeats);
    if (durationDiag) {
      diagnostics.push({
        code: "TUPLET_RENDER_DURATION_INVALID",
        message: durationDiag.message,
        voiceId: String(tuplet.voiceId),
        measureIndex,
        tupletId: String(tuplet.id),
      });
    }

    preparedTuplets.push({
      tupletId: String(tuplet.id),
      voiceId: tuplet.voiceId,
      measureIndex,
      noteIds: tuplet.noteIds.map(String),
      actualNotes: tuplet.actualNotes,
      normalNotes: tuplet.normalNotes,
      bracket: tuplet.bracket,
      numberDisplay: tuplet.numberDisplay,
    });
  }

  const beamOverrideState = input.beamOverrides ?? emptyBeamOverrideState();
  const preparedBeamOverrides: PreparedBeamOverride[] = [];
  for (const override of Object.values(beamOverrideState.overrides)) {
    const memberMeasures = override.noteIds
      .map((noteId) => noteMeasure.get(String(noteId)))
      .filter((measure): measure is number => measure != null);
    const minMembers = override.mode === "break" ? 1 : 2;
    if (memberMeasures.length < minMembers) continue;
    const measureIndex = memberMeasures[0]!;
    if (!memberMeasures.every((measure) => measure === measureIndex)) {
      diagnostics.push({
        code: "BEAM_RENDER_UNSUPPORTED",
        message: `Beam override ${String(override.id)} spans measures and cannot render in this phase`,
        voiceId: String(override.voiceId),
        beamOverrideId: String(override.id),
      });
      continue;
    }
    preparedBeamOverrides.push({
      overrideId: String(override.id),
      voiceId: override.voiceId,
      measureIndex,
      noteIds: override.noteIds.map(String),
      mode: override.mode,
    });
  }

  const mountedNoteIds = new Set(noteMeasure.keys());
  const articulationState =
    input.expressiveMarks ?? emptyExpressiveMarkState();
  const { prepared: preparedArticulations, diagnostics: articulationDiagnostics } =
    prepareArticulationsFromState(articulationState, mountedNoteIds);
  for (const diagnostic of articulationDiagnostics) {
    diagnostics.push({
      code:
        diagnostic.code === "ARTICULATION_STACK_CONFLICT"
          ? "ARTICULATION_STACK_CONFLICT"
          : "ARTICULATION_RENDER_TARGET_UNAVAILABLE",
      message: diagnostic.message,
      noteId: diagnostic.noteId,
    });
  }

  const measureOrderById = new Map<string, number>();
  for (const measure of input.document?.timeline?.measures ?? []) {
    measureOrderById.set(String(measure.id), measure.order);
  }
  const { prepared: preparedDynamics } = prepareDynamicsFromState(
    articulationState,
    { measureOrderById }
  );
  const { prepared: preparedHairpins } = prepareHairpinsFromState(
    articulationState,
    { measureOrderById }
  );
  const { prepared: preparedExpressionTexts } = prepareExpressionTextsFromState(
    articulationState,
    { measureOrderById }
  );
  const performanceState =
    input.performanceMarks ?? emptyPerformanceMarkState();
  const { prepared: preparedPedals } = preparePedalsFromState(performanceState, {
    measureOrderById,
  });
  const { prepared: preparedOttavas } = prepareOttavasFromState(
    performanceState,
    { measureOrderById }
  );
  const {
    prepared: preparedTremolos,
    diagnostics: tremoloDiagnostics,
  } = prepareTremolosFromState(performanceState, mountedNoteIds);
  for (const diagnostic of tremoloDiagnostics) {
    diagnostics.push({
      code: "TREMOLO_RENDER_UNSUPPORTED",
      message: diagnostic.message,
      noteId: diagnostic.noteId,
      tremoloId: diagnostic.markId,
    });
  }
  const preparedSingleTremolos: PreparedSingleTremoloMark[] = [];
  const preparedBetweenTremolos: PreparedBetweenTremoloMark[] = [];
  for (const mark of preparedTremolos) {
    if (mark.mark === "singleTremolo") {
      preparedSingleTremolos.push({
        id: mark.id,
        mark: "singleTremolo",
        strokes: mark.strokes,
        instrumentId: mark.instrumentId,
        voiceId: mark.voiceId,
        targetNoteIds: [...mark.targetNoteIds],
        scope: mark.scope,
      });
    } else {
      preparedBetweenTremolos.push({
        id: mark.id,
        mark: "betweenTremolo",
        strokes: mark.strokes,
        instrumentId: mark.instrumentId,
        voiceId: mark.voiceId,
        firstNoteIds: [...mark.firstNoteIds],
        secondNoteIds: [...mark.secondNoteIds],
      });
    }
  }

  const {
    prepared: preparedArpeggioMarks,
    diagnostics: arpeggioDiagnostics,
  } = prepareArpeggiosFromState(performanceState, mountedNoteIds);
  for (const diagnostic of arpeggioDiagnostics) {
    diagnostics.push({
      code: "ARPEGGIO_RENDER_TARGET_UNAVAILABLE",
      message: diagnostic.message,
      noteId: diagnostic.noteId,
      arpeggioId: diagnostic.markId,
    });
  }
  const preparedArpeggios: PreparedArpeggioMark[] = preparedArpeggioMarks.map(
    (mark) => ({
      id: mark.id,
      instrumentId: mark.instrumentId,
      targetNoteIds: [...mark.targetNoteIds],
      direction: mark.direction,
      style: mark.style,
      spansStaves: mark.spansStaves,
      primaryNoteId: mark.primaryNoteId,
    })
  );

  const {
    prepared: preparedGlissandoMarks,
    diagnostics: glissandoDiagnostics,
  } = prepareGlissandosFromState(performanceState, mountedNoteIds);
  for (const diagnostic of glissandoDiagnostics) {
    diagnostics.push({
      code:
        diagnostic.code === "GLISSANDO_FRAGMENT_UNAVAILABLE"
          ? "GLISSANDO_FRAGMENT_UNAVAILABLE"
          : "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
      message: diagnostic.message,
      noteId: diagnostic.noteId,
      glissandoId: diagnostic.markId,
    });
  }
  const preparedGlissandos = preparedGlissandoMarks.map((mark) => ({
    id: mark.id,
    instrumentId: mark.instrumentId,
    voiceId: mark.voiceId,
    fromNoteId: mark.fromNoteId,
    toNoteId: mark.toNoteId,
    kind: mark.kind,
    lineStyle: mark.lineStyle,
    text: mark.text,
  }));

  return {
    voices: prepared,
    measureCount,
    tickableCountsByMeasure,
    diagnostics,
    crossStaffBeams: preparedBeams,
    ties: preparedTies,
    slurs: preparedSlurs,
    tuplets: preparedTuplets,
    beamOverrides: preparedBeamOverrides,
    articulations: preparedArticulations as PreparedArticulation[],
    dynamics: preparedDynamics as PreparedDynamicMark[],
    hairpins: preparedHairpins as PreparedHairpinMark[],
    expressionTexts: preparedExpressionTexts as PreparedExpressionTextMark[],
    pedals: preparedPedals as PreparedPedalMark[],
    ottavas: preparedOttavas as PreparedOttavaMark[],
    singleTremolos: preparedSingleTremolos,
    betweenTremolos: preparedBetweenTremolos,
    arpeggios: preparedArpeggios,
    glissandos: preparedGlissandos,
  };
}

/** Width helper: tickable counts → stave widths. */
export function measureWidthsFromVoicePlan(
  tickableCountsByMeasure: readonly number[],
  measureStaveWidthForTickables: (count: number) => number
): number[] {
  return tickableCountsByMeasure.map((count) =>
    measureStaveWidthForTickables(count)
  );
}
