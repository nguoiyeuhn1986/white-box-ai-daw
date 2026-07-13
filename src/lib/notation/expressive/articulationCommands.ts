/**
 * Phase 2F.5B — Pure explicit articulation add / remove / placement commands.
 * Never mutates pitch, duration, staff, voice, tracks, or routing.
 * Never infers articulations from entry-mode flags or proximity.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  InstrumentId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import { buildStableArticulationId } from "@/lib/notation/expressive/expressiveMarkIds";
import {
  articulationTargetNoteIds,
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  normalizeArticulationTarget,
  SUPPORTED_ARTICULATION_KINDS,
  type ArticulationAttachment,
  type ArticulationKind,
  type ArticulationTarget,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";

export type ArticulationCommandResult = {
  expressiveMarks: ExpressiveMarkState;
  changedArticulationIds: string[];
  diagnostics: ExpressiveMarkDiagnostic[];
  changed: boolean;
};

export type AddArticulationInput = {
  noteIds: readonly string[];
  kind: ArticulationKind;
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  expressiveMarks: ExpressiveMarkState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  placement?: MarkPlacement;
};

export type RemoveArticulationInput = {
  noteIds: readonly string[];
  expressiveMarks: ExpressiveMarkState;
  /** When set, only remove this kind from intersecting targets. */
  kind?: ArticulationKind;
};

export type SetArticulationPlacementInput = {
  noteIds: readonly string[];
  expressiveMarks: ExpressiveMarkState;
  placement: MarkPlacement;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

const TIME_EPS = 1e-6;

type ResolvedNoteTarget = {
  note: Note;
  voiceId: string;
  instrumentId: string;
};

function findNote(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

function noteBelongsToInstrument(note: Note, instrumentId: string): boolean {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return note.instrument === instrumentId || note.instrument === canonical;
}

function isSupportedKind(kind: string): kind is ArticulationKind {
  return (SUPPORTED_ARTICULATION_KINDS as readonly string[]).includes(kind);
}

function targetKey(target: ArticulationTarget): string {
  const normalized = normalizeArticulationTarget(target);
  if (normalized.type === "note") return `note:${String(normalized.noteId)}`;
  return `chord:${articulationTargetNoteIds(normalized).join(",")}`;
}

function markIntersectsSelection(
  mark: ArticulationAttachment,
  selected: ReadonlySet<string>
): boolean {
  return articulationTargetNoteIds(mark.target).some((id) => selected.has(id));
}

/**
 * Group selection into articulation targets:
 * - one note → note-scoped
 * - same onset + voice + instrument (≥2) → one chord-scoped mark
 * - multiple unrelated onsets → independent targets
 */
export function resolveArticulationTargetsFromSelection(
  input: Omit<AddArticulationInput, "kind" | "expressiveMarks" | "placement">
): {
  targets: Array<{
    target: ArticulationTarget;
    instrumentId: InstrumentId;
    voiceId: ReturnType<typeof asVoiceId>;
  }>;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];

  if (uniqueIds.length === 0) {
    return {
      targets: [],
      diagnostics: [
        {
          code: "ARTICULATION_SELECTION_EMPTY",
          message: "Select one or more notes to add an articulation",
        },
      ],
    };
  }

  const resolved: ResolvedNoteTarget[] = [];
  for (const noteId of uniqueIds) {
    const note = findNote(input.tracks, noteId);
    if (!note) {
      diagnostics.push({
        code: "ARTICULATION_TARGET_MISSING",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (note.velocity <= 0) {
      diagnostics.push({
        code: "ARTICULATION_TARGET_MISSING",
        noteId,
        message: `Note ${noteId} is a rest and cannot take an articulation`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "ARTICULATION_TARGET_MISSING",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }

    const voice = resolveNoteVoice({
      noteId: note.id,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
    });
    if (!voice) {
      diagnostics.push({
        code: "ARTICULATION_TARGET_MISSING",
        noteId,
        message: `Could not resolve voice for note ${noteId}`,
      });
      continue;
    }

    resolved.push({
      note,
      voiceId: String(voice.voice.id),
      instrumentId: input.instrumentId,
    });
  }

  if (resolved.length === 0) {
    return { targets: [], diagnostics };
  }

  // Group by instrument + voice + absolute onset.
  const groups = new Map<string, ResolvedNoteTarget[]>();
  for (const entry of resolved) {
    const key = [
      entry.instrumentId,
      entry.voiceId,
      entry.note.time.toFixed(6),
    ].join("|");
    const bucket = groups.get(key) ?? [];
    bucket.push(entry);
    groups.set(key, bucket);
  }

  const targets: Array<{
    target: ArticulationTarget;
    instrumentId: InstrumentId;
    voiceId: ReturnType<typeof asVoiceId>;
  }> = [];

  for (const bucket of groups.values()) {
    const sorted = [...bucket].sort((a, b) =>
      String(a.note.id).localeCompare(String(b.note.id))
    );
    const voiceId = asVoiceId(sorted[0]!.voiceId);
    const instrumentId = asInstrumentId(sorted[0]!.instrumentId);
    if (sorted.length === 1) {
      targets.push({
        target: { type: "note", noteId: asNoteId(sorted[0]!.note.id) },
        instrumentId,
        voiceId,
      });
      continue;
    }
    // Same onset within eps (already keyed) → chord-scoped.
    const sameOnset = sorted.every(
      (entry) =>
        Math.abs(entry.note.time - sorted[0]!.note.time) <= TIME_EPS &&
        entry.voiceId === sorted[0]!.voiceId
    );
    if (!sameOnset) {
      for (const entry of sorted) {
        targets.push({
          target: { type: "note", noteId: asNoteId(entry.note.id) },
          instrumentId: asInstrumentId(entry.instrumentId),
          voiceId: asVoiceId(entry.voiceId),
        });
      }
      continue;
    }
    targets.push({
      target: normalizeArticulationTarget({
        type: "chord",
        noteIds: sorted.map((entry) => asNoteId(entry.note.id)),
      }),
      instrumentId,
      voiceId,
    });
  }

  return { targets, diagnostics };
}

export function addArticulation(
  input: AddArticulationInput
): ArticulationCommandResult {
  if (!isSupportedKind(input.kind)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [
        {
          code: "ARTICULATION_UNSUPPORTED_KIND",
          message: `Unsupported articulation kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
    };
  }

  const { targets, diagnostics: resolveDiagnostics } =
    resolveArticulationTargetsFromSelection(input);

  if (targets.length === 0) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedArticulationIds: [],
      diagnostics: resolveDiagnostics,
      changed: false,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  const changedArticulationIds: string[] = [];
  const diagnostics = [...resolveDiagnostics];
  const placement: MarkPlacement = input.placement ?? "auto";

  // Index existing by target+kind for duplicate detection.
  const existingByTargetKind = new Map<string, ArticulationAttachment>();
  for (const mark of Object.values(next.articulations)) {
    existingByTargetKind.set(`${targetKey(mark.target)}|${mark.kind}`, mark);
  }

  for (const entry of targets) {
    const key = `${targetKey(entry.target)}|${input.kind}`;
    const existing = existingByTargetKind.get(key);
    if (existing) {
      diagnostics.push({
        code: "ARTICULATION_DUPLICATE",
        markId: String(existing.id),
        message: `Articulation ${input.kind} already exists on this target`,
      });
      continue;
    }

    const id = buildStableArticulationId(
      entry.instrumentId,
      entry.voiceId,
      entry.target,
      input.kind
    );
    if (next.articulations[String(id)]) {
      diagnostics.push({
        code: "ARTICULATION_DUPLICATE",
        markId: String(id),
        message: `Articulation ${input.kind} already exists on this target`,
      });
      continue;
    }

    const mark: ArticulationAttachment = {
      mark: "articulation",
      id,
      instrumentId: entry.instrumentId,
      voiceId: entry.voiceId,
      target: normalizeArticulationTarget(entry.target),
      kind: input.kind,
      placement,
      origin: "explicit",
    };
    next.articulations[String(id)] = mark;
    existingByTargetKind.set(key, mark);
    changedArticulationIds.push(String(id));
  }

  return {
    expressiveMarks: next,
    changedArticulationIds,
    diagnostics,
    changed: changedArticulationIds.length > 0,
  };
}

export function removeArticulation(
  input: RemoveArticulationInput
): ArticulationCommandResult {
  const selected = new Set(input.noteIds.map(String));
  if (selected.size === 0) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [
        {
          code: "ARTICULATION_SELECTION_EMPTY",
          message: "Select notes to remove articulations",
        },
      ],
      changed: false,
    };
  }

  if (input.kind != null && !isSupportedKind(input.kind)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [
        {
          code: "ARTICULATION_UNSUPPORTED_KIND",
          message: `Unsupported articulation kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  const changedArticulationIds: string[] = [];

  for (const [id, mark] of Object.entries(next.articulations)) {
    if (!markIntersectsSelection(mark, selected)) continue;
    if (input.kind != null && mark.kind !== input.kind) continue;
    delete next.articulations[id];
    changedArticulationIds.push(id);
  }

  return {
    expressiveMarks: next,
    changedArticulationIds,
    diagnostics: [],
    changed: changedArticulationIds.length > 0,
  };
}

export function setArticulationPlacement(
  input: SetArticulationPlacementInput
): ArticulationCommandResult {
  const selected = new Set(input.noteIds.map(String));
  if (selected.size === 0) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [
        {
          code: "ARTICULATION_SELECTION_EMPTY",
          message: "Select notes to set articulation placement",
        },
      ],
      changed: false,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  const changedArticulationIds: string[] = [];

  for (const [id, mark] of Object.entries(next.articulations)) {
    if (!markIntersectsSelection(mark, selected)) continue;
    if (mark.placement === input.placement) continue;
    next.articulations[id] = { ...mark, placement: input.placement };
    changedArticulationIds.push(id);
  }

  return {
    expressiveMarks: next,
    changedArticulationIds,
    diagnostics: [],
    changed: changedArticulationIds.length > 0,
  };
}

export function emptyArticulationCommandResult(
  state?: ExpressiveMarkState
): ArticulationCommandResult {
  return {
    expressiveMarks: state ?? emptyExpressiveMarkState(),
    changedArticulationIds: [],
    diagnostics: [],
    changed: false,
  };
}
