/**
 * Phase 4.7 — Conservative condensing eligibility planner (pure).
 * Blocks on unknown/ambiguous cases. Never mutates tracks or creates notes.
 */

import type { Note, Tracks } from "@/types/music";
import type {
  InstrumentDefinition,
  StaffDefinition,
} from "@/types/orchestralScore";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { TieRelationState } from "@/types/notationTie";
import type { SlurRelationState } from "@/types/notationSlur";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import type { StructuralMeasureRange } from "@/lib/structuralEditing/types";
import type { DivisiStructure } from "./divisiTypes";
import { isSplittingSectionMode } from "./divisiTypes";
import type { CueDirective } from "./cueDirectiveTypes";
import type { InstrumentChangeEvent } from "./doublingChangeTypes";
import {
  asCondensingGroupId,
  cloneCondensingDecision,
  type CondensedLanePlan,
  type CondensingBlocker,
  type CondensingDecision,
  type CondensingDerivedLabel,
  type CondensingGroup,
  type CondensingPlan,
} from "./condensingTypes";

export type CondensingPlanningDocument = {
  instruments: readonly InstrumentDefinition[];
  staves: readonly StaffDefinition[];
  divisiStructures?: readonly DivisiStructure[];
  cueDirectives?: readonly CueDirective[];
  instrumentChanges?: readonly InstrumentChangeEvent[];
};

export type PlanCondensingEligibilityInput = {
  group: CondensingGroup;
  range: StructuralMeasureRange;
  document: CondensingPlanningDocument;
  tracks: Tracks;
  noteRouting?: NoteRoutingState | null;
  expressiveMarks?: ExpressiveMarkState | null;
  ties?: TieRelationState | null;
  slurs?: SlurRelationState | null;
  /**
   * Full Score defaults to false — planning only runs when a layout profile
   * explicitly enables eligible condensing planning.
   */
  layoutCondensingPlanningEnabled?: boolean;
  /** When true, caller already created this group explicitly (manualGroupOnly). */
  explicitManualGroup?: boolean;
  timelineMeasures?: readonly MeasureDefinition[];
  measureBeats?: number;
};

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function noteMatchesInstrument(
  note: Note,
  instrument: InstrumentDefinition
): boolean {
  const raw = (note.instrument ?? "").toLowerCase();
  if (!raw) return false;
  const template = resolveCanonicalInstrumentId(instrument.templateKey).toLowerCase();
  const legacy = resolveCanonicalInstrumentId(
    instrument.legacyTrackId ?? instrument.templateKey
  ).toLowerCase();
  const id = String(instrument.id).toLowerCase();
  return (
    raw === template ||
    raw === legacy ||
    raw === id ||
    raw === instrument.displayName.toLowerCase()
  );
}

function transpositionKey(instrument: InstrumentDefinition): string {
  const t = instrument.transposition;
  if (!t) return "concert";
  return [
    t.direction,
    t.chromaticSemitones,
    t.diatonicSteps,
    t.keySignatureFifthsOffset,
    t.displayOctaveShift ?? 0,
    t.displayName,
  ].join("|");
}

function staffTopologyKey(
  instrument: InstrumentDefinition,
  staves: readonly StaffDefinition[]
): string {
  const owned = staves
    .filter((s) => String(s.instrumentId) === String(instrument.id))
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s) => `${s.staffIndex}:${s.defaultClef}`)
    .join(",");
  const templates = instrument.staffTemplates
    .map((t) => `${t.staffIndex}:${t.defaultClef}:${t.role}`)
    .join(",");
  return `${owned || templates}|count:${instrument.staffTemplates.length}`;
}

function measureOrderMap(
  measures: readonly MeasureDefinition[] | undefined
): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of measures ?? []) {
    map.set(String(m.id), m.order);
  }
  return map;
}

function rangeContainsMeasure(
  range: StructuralMeasureRange,
  measureId: string,
  order: ReadonlyMap<string, number>
): boolean {
  const start = order.get(String(range.startMeasureId));
  const end = order.get(String(range.endMeasureId));
  const mid = order.get(measureId);
  if (start === undefined || end === undefined || mid === undefined) {
    // Ambiguous without topology — conservative: only exact endpoint match.
    return (
      measureId === String(range.startMeasureId) ||
      measureId === String(range.endMeasureId)
    );
  }
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  return mid >= lo && mid <= hi;
}

function notesInRangeForInstrument(input: {
  tracks: Tracks;
  instrument: InstrumentDefinition;
  range: StructuralMeasureRange;
  timelineMeasures?: readonly MeasureDefinition[];
  measureBeats: number;
}): Note[] {
  const order = measureOrderMap(input.timelineMeasures);
  const beats = input.measureBeats;
  return allNotes(input.tracks)
    .filter((n) => noteMatchesInstrument(n, input.instrument))
    .filter((n) => {
      if (!input.timelineMeasures?.length) return true;
      const measureIndex = Math.floor(Number(n.time) / beats);
      const measure = input.timelineMeasures.find((m) => m.order === measureIndex);
      if (!measure) return true;
      return rangeContainsMeasure(input.range, String(measure.id), order);
    })
    .sort((a, b) => {
      if (a.time !== b.time) return a.time - b.time;
      return String(a.id).localeCompare(String(b.id));
    });
}

function rhythmSignature(notes: readonly Note[]): string {
  return notes.map((n) => `${n.time}:${n.duration}`).join("|");
}

function pitchSequence(notes: readonly Note[]): string {
  return notes.map((n) => n.pitch).join("|");
}

function groupIsContiguousAmongDocument(
  members: readonly InstrumentDefinition[],
  all: readonly InstrumentDefinition[]
): boolean {
  const memberIds = new Set(members.map((m) => String(m.id)));
  const ordered = [...all].sort((a, b) => {
    if (a.scoreOrder !== b.scoreOrder) return a.scoreOrder - b.scoreOrder;
    return String(a.id).localeCompare(String(b.id));
  });
  const indices = ordered
    .map((inst, index) => (memberIds.has(String(inst.id)) ? index : -1))
    .filter((i) => i >= 0);
  if (indices.length < 2) return true;
  const min = Math.min(...indices);
  const max = Math.max(...indices);
  for (let i = min; i <= max; i++) {
    if (!memberIds.has(String(ordered[i]!.id))) return false;
  }
  return true;
}

function resolveDerivedLabels(input: {
  group: CondensingGroup;
  members: readonly InstrumentDefinition[];
}): CondensingDerivedLabel[] {
  const policy = input.group.labelPolicy;
  if (policy.style === "a2") {
    return [
      {
        text: "a2",
        sourceInstrumentIds: input.members.map((m) => m.id),
      },
    ];
  }
  if (policy.style === "custom") {
    return [
      {
        text: policy.text,
        sourceInstrumentIds: input.members.map((m) => m.id),
      },
    ];
  }
  if (policy.style === "instrumentShortNames") {
    return input.members.map((m) => ({
      text: m.shortName,
      sourceInstrumentIds: [m.id],
    }));
  }
  // playerNumbers
  return input.members.map((m, index) => ({
    text: `${index + 1}.`,
    sourceInstrumentIds: [m.id],
  }));
}

function buildLanes(input: {
  group: CondensingGroup;
  members: readonly InstrumentDefinition[];
  notesByInstrument: Map<string, Note[]>;
}): CondensedLanePlan[] {
  const signatures = input.members.map((m) => ({
    id: m.id,
    rhythm: rhythmSignature(input.notesByInstrument.get(String(m.id)) ?? []),
    pitches: pitchSequence(input.notesByInstrument.get(String(m.id)) ?? []),
    noteIds: (input.notesByInstrument.get(String(m.id)) ?? []).map((n) =>
      String(n.id)
    ),
  }));

  const allEmpty = signatures.every((s) => s.noteIds.length === 0);
  if (allEmpty) {
    return [
      {
        laneId: `lane:${String(input.group.id)}:empty-unison`,
        kind: "unison",
        sourceInstrumentIds: input.members.map((m) => m.id),
        sourceNoteIds: [],
        playerLabel:
          input.group.labelPolicy.style === "a2" ? "a2" : undefined,
      },
    ];
  }

  const rhythmSet = new Set(signatures.map((s) => s.rhythm));
  const pitchSet = new Set(signatures.map((s) => s.pitches));

  if (rhythmSet.size === 1 && pitchSet.size === 1) {
    return [
      {
        laneId: `lane:${String(input.group.id)}:unison`,
        kind: "unison",
        sourceInstrumentIds: input.members.map((m) => m.id),
        sourceNoteIds: signatures.flatMap((s) => s.noteIds).sort(),
        playerLabel:
          input.group.labelPolicy.style === "a2"
            ? "a2"
            : input.members.length === 2
              ? "a2"
              : undefined,
      },
    ];
  }

  if (rhythmSet.size === 1 && pitchSet.size > 1) {
    return [
      {
        laneId: `lane:${String(input.group.id)}:shared-rhythm`,
        kind: "sharedRhythmInterval",
        sourceInstrumentIds: input.members.map((m) => m.id),
        sourceNoteIds: signatures.flatMap((s) => s.noteIds).sort(),
      },
    ];
  }

  // Independent rhythms → one lane per player (still source references only).
  return signatures.map((s, index) => ({
    laneId: `lane:${String(input.group.id)}:voice-${index + 1}`,
    kind: "independentVoices" as const,
    sourceInstrumentIds: [s.id],
    sourceNoteIds: [...s.noteIds],
    playerLabel: `${index + 1}.`,
  }));
}

/**
 * Evaluate whether a condensing group may plan derived lanes for a range.
 * Conservative: any ambiguity or conflict yields blockers.
 */
export function planCondensingEligibility(
  input: PlanCondensingEligibilityInput
): CondensingDecision {
  const blockers: CondensingBlocker[] = [];
  const group = input.group;

  if (group.policy.mode === "disabled") {
    blockers.push({
      code: "policyDisabled",
      message: "Condensing policy is disabled for this group",
      entityIds: [String(group.id)],
    });
    return { status: "blocked", blockers };
  }

  if (group.policy.mode === "manualGroupOnly" && !input.explicitManualGroup) {
    blockers.push({
      code: "manualGroupOnly",
      message: "Group requires explicit manual creation before planning",
      entityIds: [String(group.id)],
    });
    return { status: "blocked", blockers };
  }

  if (input.layoutCondensingPlanningEnabled !== true) {
    blockers.push({
      code: "layoutProfileDisabled",
      message:
        "Full Score layout does not enable condensing planning (default uncondensed)",
      entityIds: [String(group.id)],
    });
    return { status: "blocked", blockers };
  }

  if (group.instrumentIds.length < 2) {
    blockers.push({
      code: "insufficientMembers",
      message: "Condensing requires at least two instruments",
      entityIds: [String(group.id)],
    });
    return { status: "blocked", blockers };
  }

  const members: InstrumentDefinition[] = [];
  for (const id of group.instrumentIds) {
    const found = input.document.instruments.find(
      (i) => String(i.id) === String(id)
    );
    if (!found) {
      blockers.push({
        code: "unknownInstrument",
        message: `Unknown instrument in condensing group: ${String(id)}`,
        entityIds: [String(id)],
      });
      continue;
    }
    members.push(found);
  }
  if (blockers.length > 0) {
    return { status: "blocked", blockers };
  }

  // Same-family validation
  for (const m of members) {
    if (m.family !== group.family) {
      blockers.push({
        code: "familyMismatch",
        message: `Instrument family ${m.family} does not match group ${group.family}`,
        entityIds: [String(m.id)],
      });
    }
  }

  // Percussion / unpitched — always block (mapping required in later phases)
  if (group.family === "percussion" || members.some((m) => m.family === "percussion")) {
    blockers.push({
      code: "percussionMapping",
      message: "Percussion condensing requires an explicit percussion map (unsupported)",
      entityIds: members.map((m) => String(m.id)),
    });
  }

  // Keyboard / paired-staff capability — conservative block
  for (const m of members) {
    if (m.family === "keyboard" || m.staffTemplates.length > 1) {
      blockers.push({
        code: "capabilityUnsupported",
        message: `Instrument topology does not support condensing: ${m.displayName}`,
        entityIds: [String(m.id)],
      });
    }
  }

  // Compatible transposition
  const transpositionKeys = new Set(members.map(transpositionKey));
  if (transpositionKeys.size > 1) {
    blockers.push({
      code: "transpositionMismatch",
      message: "Members have incompatible transposition",
      entityIds: members.map((m) => String(m.id)),
    });
  }

  // Compatible staff topology
  const topoKeys = new Set(
    members.map((m) => staffTopologyKey(m, input.document.staves))
  );
  if (topoKeys.size > 1) {
    blockers.push({
      code: "staffTopologyMismatch",
      message: "Members have incompatible staff topology",
      entityIds: members.map((m) => String(m.id)),
    });
  }

  // Non-contiguous order policy
  if (
    group.policy.mode === "conservative" &&
    group.policy.allowNonContiguousOrder !== true &&
    !groupIsContiguousAmongDocument(members, input.document.instruments)
  ) {
    blockers.push({
      code: "nonContiguousOrder",
      message: "Members are not contiguous in score order",
      entityIds: members.map((m) => String(m.id)),
    });
  }

  const memberIds = new Set(members.map((m) => String(m.id)));
  const order = measureOrderMap(input.timelineMeasures);

  // Divisi / solo / a2 splitting spans
  for (const span of input.document.divisiStructures ?? []) {
    if (!memberIds.has(String(span.instrumentId))) continue;
    const startId = String(span.start.measureId);
    if (!rangeContainsMeasure(input.range, startId, order) && order.size > 0) {
      // Also check if span overlaps range endpoints
      const endId = span.end ? String(span.end.measureId) : startId;
      if (
        !rangeContainsMeasure(input.range, startId, order) &&
        !rangeContainsMeasure(input.range, endId, order)
      ) {
        continue;
      }
    }
    const mode = span.mode;
    if (mode === "solo") {
      blockers.push({
        code: "soloActive",
        message: "Solo section mode blocks condensing",
        entityIds: [String(span.id), String(span.instrumentId)],
      });
    } else if (isSplittingSectionMode(mode) || mode === "divisi") {
      blockers.push({
        code: "divisiActive",
        message: "Active divisi / splitting section mode blocks condensing",
        entityIds: [String(span.id), String(span.instrumentId)],
      });
    }
  }

  // Cue presence on any member destination or source within range
  for (const cue of input.document.cueDirectives ?? []) {
    const touches =
      memberIds.has(String(cue.destinationInstrumentId)) ||
      memberIds.has(String(cue.source.instrumentId));
    if (!touches) continue;
    const destStart = String(cue.destinationRange.start.measureId);
    if (order.size === 0 || rangeContainsMeasure(input.range, destStart, order)) {
      blockers.push({
        code: "cuePresent",
        message: "Cue directives in range block condensing",
        entityIds: [String(cue.id)],
      });
    }
  }

  // Instrument changes
  for (const change of input.document.instrumentChanges ?? []) {
    if (!memberIds.has(String(change.projectInstrumentId))) continue;
    if (
      order.size === 0 ||
      rangeContainsMeasure(input.range, String(change.measureId), order)
    ) {
      blockers.push({
        code: "instrumentChangePresent",
        message: "Instrument changes in range block condensing",
        entityIds: [String(change.id)],
      });
    }
  }

  const measureBeats = input.measureBeats ?? 4;
  const notesByInstrument = new Map<string, Note[]>();
  for (const m of members) {
    notesByInstrument.set(
      String(m.id),
      notesInRangeForInstrument({
        tracks: input.tracks,
        instrument: m,
        range: input.range,
        timelineMeasures: input.timelineMeasures,
        measureBeats,
      })
    );
  }

  // Voice compatibility — multiple distinct voice ids on same instrument → block
  if (input.noteRouting) {
    for (const m of members) {
      const notes = notesByInstrument.get(String(m.id)) ?? [];
      const voiceIds = new Set<string>();
      for (const n of notes) {
        const assignment = input.noteRouting.assignments[String(n.id)];
        if (assignment && "voiceId" in assignment && assignment.voiceId) {
          voiceIds.add(String(assignment.voiceId));
        }
      }
      if (voiceIds.size > 1) {
        blockers.push({
          code: "voiceIncompatible",
          message: "Multiple voices on a member block conservative condensing",
          entityIds: [String(m.id), ...voiceIds],
        });
      }
    }
  }

  // Dynamic conflicts — independent dynamics on shared rhythm → block
  // Prefer legacy note.dynamic; also compare staff-position dynamics by instrument.
  const dynamicByNote = new Map<string, string>();
  for (const m of members) {
    for (const n of notesByInstrument.get(String(m.id)) ?? []) {
      if (n.dynamic) dynamicByNote.set(String(n.id), String(n.dynamic));
    }
  }
  const dynamics = Object.values(input.expressiveMarks?.dynamics ?? {});
  const dynamicByInstrument = new Map<string, string[]>();
  for (const mark of dynamics) {
    const instrumentId = String(mark.anchor.instrumentId);
    if (!memberIds.has(instrumentId)) continue;
    if (
      order.size > 0 &&
      !rangeContainsMeasure(input.range, String(mark.anchor.measureId), order)
    ) {
      continue;
    }
    const list = dynamicByInstrument.get(instrumentId) ?? [];
    list.push(String(mark.kind));
    dynamicByInstrument.set(instrumentId, list);
  }

  const articulationByNote = new Map<string, string>();
  for (const mark of Object.values(input.expressiveMarks?.articulations ?? {})) {
    if (!memberIds.has(String(mark.instrumentId))) continue;
    const targets =
      mark.target.type === "chord"
        ? mark.target.noteIds.map(String)
        : [String(mark.target.noteId)];
    for (const noteId of targets) {
      articulationByNote.set(noteId, String(mark.kind));
    }
  }
  for (const m of members) {
    for (const n of notesByInstrument.get(String(m.id)) ?? []) {
      if (n.accent) articulationByNote.set(String(n.id), "accent");
    }
  }

  const signatures = members.map((m) => ({
    id: String(m.id),
    rhythm: rhythmSignature(notesByInstrument.get(String(m.id)) ?? []),
    notes: notesByInstrument.get(String(m.id)) ?? [],
  }));
  const sharedRhythm =
    signatures.length > 0 &&
    signatures.every((s) => s.rhythm === signatures[0]!.rhythm);

  if (sharedRhythm && signatures[0]!.notes.length > 0) {
    const len = signatures[0]!.notes.length;
    for (let i = 0; i < len; i++) {
      const dynKeys = new Set(
        signatures.map((s) => {
          const n = s.notes[i];
          if (!n) return "";
          return dynamicByNote.get(String(n.id)) ?? "";
        })
      );
      if (dynKeys.size > 1) {
        blockers.push({
          code: "dynamicConflict",
          message: "Independent dynamics conflict under shared rhythm",
          entityIds: signatures.map((s) => String(s.notes[i]?.id ?? s.id)),
        });
        break;
      }
      const artKeys = new Set(
        signatures.map((s) => {
          const n = s.notes[i];
          if (!n) return "";
          return articulationByNote.get(String(n.id)) ?? "";
        })
      );
      if (artKeys.size > 1) {
        blockers.push({
          code: "articulationConflict",
          message: "Independent articulations conflict under shared rhythm",
          entityIds: signatures.map((s) => String(s.notes[i]?.id ?? s.id)),
        });
        break;
      }
    }
  }

  if (dynamicByInstrument.size > 1) {
    const values = [...dynamicByInstrument.values()].map((v) =>
      v.slice().sort().join("|")
    );
    if (new Set(values).size > 1) {
      blockers.push({
        code: "dynamicConflict",
        message: "Independent staff dynamics conflict among members",
        entityIds: [...dynamicByInstrument.keys()],
      });
    }
  }

  // Tie / slur conflicts — relations spanning different member sets
  const allMemberNoteIds = new Set(
    [...notesByInstrument.values()].flatMap((notes) =>
      notes.map((n) => String(n.id))
    )
  );

  for (const tie of Object.values(input.ties?.ties ?? {})) {
    const start = String(tie.fromNoteId);
    const end = String(tie.toNoteId);
    const startIn = allMemberNoteIds.has(start);
    const endIn = allMemberNoteIds.has(end);
    if (startIn !== endIn) {
      blockers.push({
        code: "tieSlurConflict",
        message: "Tie crosses condensing group boundary",
        entityIds: [String(tie.id), start, end],
      });
    } else if (startIn && endIn && sharedRhythm) {
      const owners = members.filter((m) =>
        (notesByInstrument.get(String(m.id)) ?? []).some(
          (n) => String(n.id) === start || String(n.id) === end
        )
      );
      if (owners.length === 1 && members.length > 1) {
        blockers.push({
          code: "tieSlurConflict",
          message: "Asymmetric tie among condensed members",
          entityIds: [String(tie.id), String(owners[0]!.id)],
        });
      }
    }
  }

  for (const slur of Object.values(input.slurs?.slurs ?? {})) {
    const start = String(slur.startNoteId);
    const end = String(slur.endNoteId);
    const startIn = allMemberNoteIds.has(start);
    const endIn = allMemberNoteIds.has(end);
    if (startIn !== endIn) {
      blockers.push({
        code: "tieSlurConflict",
        message: "Slur crosses condensing group boundary",
        entityIds: [String(slur.id), start, end],
      });
    } else if (startIn && endIn && sharedRhythm) {
      const owners = members.filter((m) =>
        (notesByInstrument.get(String(m.id)) ?? []).some(
          (n) => String(n.id) === start || String(n.id) === end
        )
      );
      if (owners.length === 1 && members.length > 1) {
        blockers.push({
          code: "tieSlurConflict",
          message: "Asymmetric slur among condensed members",
          entityIds: [String(slur.id), String(owners[0]!.id)],
        });
      }
    }
  }

  // Incompatible text — expression texts anchored differently
  const texts = Object.values(input.expressiveMarks?.expressionTexts ?? {});
  if (texts.length > 0) {
    const byInstrument = new Map<string, string[]>();
    for (const text of texts) {
      const instrumentId = String(text.anchor.instrumentId);
      if (!memberIds.has(instrumentId)) continue;
      if (
        order.size > 0 &&
        !rangeContainsMeasure(input.range, String(text.anchor.measureId), order)
      ) {
        continue;
      }
      const list = byInstrument.get(instrumentId) ?? [];
      list.push(String(text.text));
      byInstrument.set(instrumentId, list);
    }
    if (byInstrument.size > 1) {
      const values = [...byInstrument.values()].map((v) =>
        v.slice().sort().join("|")
      );
      if (new Set(values).size > 1) {
        blockers.push({
          code: "textConflict",
          message: "Incompatible expression text among members",
          entityIds: [...byInstrument.keys()],
        });
      }
    }
  }

  // Deduplicate blockers by code+message
  const seen = new Set<string>();
  const uniqueBlockers = blockers.filter((b) => {
    const key = `${b.code}|${b.message}|${(b.entityIds ?? []).join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (uniqueBlockers.length > 0) {
    return { status: "blocked", blockers: uniqueBlockers };
  }

  const derivedLanes = buildLanes({
    group,
    members,
    notesByInstrument,
  });
  const labels = resolveDerivedLabels({ group, members });

  const plan: CondensingPlan = {
    groupId: asCondensingGroupId(String(group.id)),
    range: {
      startMeasureId: input.range.startMeasureId,
      endMeasureId: input.range.endMeasureId,
    },
    sourceInstrumentIds: members.map((m) => m.id),
    derivedLanes,
    labels,
    planningOnly: true,
    noCanonicalNoteCreation: true,
  };

  return cloneCondensingDecision({ status: "eligible", plan });
}

export function validateCondensingGroup(input: {
  group: CondensingGroup;
  instruments: readonly InstrumentDefinition[];
  existingGroups?: readonly CondensingGroup[];
  excludeGroupId?: string;
}): { ok: boolean; blockers: CondensingBlocker[] } {
  const blockers: CondensingBlocker[] = [];
  const group = input.group;

  if (!String(group.id ?? "").trim()) {
    blockers.push({
      code: "ambiguous",
      message: "CondensingGroup id is required",
    });
  }
  if (group.instrumentIds.length < 2) {
    blockers.push({
      code: "insufficientMembers",
      message: "Condensing group requires at least two instruments",
      entityIds: [String(group.id)],
    });
  }
  const live = new Set(input.instruments.map((i) => String(i.id)));
  for (const id of group.instrumentIds) {
    if (!live.has(String(id))) {
      blockers.push({
        code: "unknownInstrument",
        message: `Unknown instrument: ${String(id)}`,
        entityIds: [String(id)],
      });
    }
  }
  for (const inst of input.instruments) {
    if (!group.instrumentIds.some((id) => String(id) === String(inst.id))) {
      continue;
    }
    if (inst.family !== group.family) {
      blockers.push({
        code: "familyMismatch",
        message: `Family mismatch for ${String(inst.id)}`,
        entityIds: [String(inst.id)],
      });
    }
  }
  const dup = (input.existingGroups ?? []).find(
    (g) =>
      String(g.id) === String(group.id) &&
      String(g.id) !== String(input.excludeGroupId ?? "")
  );
  if (dup) {
    blockers.push({
      code: "ambiguous",
      message: `Duplicate CondensingGroupId: ${String(group.id)}`,
      entityIds: [String(group.id)],
    });
  }

  return { ok: blockers.length === 0, blockers };
}

/** Deterministic serialization fingerprint for planning regression tests. */
export function condensingDecisionFingerprint(
  decision: CondensingDecision
): string {
  return JSON.stringify(cloneCondensingDecision(decision));
}
