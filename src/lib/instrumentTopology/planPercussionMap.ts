/**
 * Phase 4.8 — Pure planners for percussion map / sound / notehead commands.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { Note, Tracks } from "@/types/music";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asPercussionMapId } from "@/lib/orchestralSemantics/types";
import { normalizeTopologyChangeSet } from "./changeSet";
import type {
  CreatePercussionMapPayloadV1,
  UpdatePercussionMapPayloadV1,
  RemovePercussionMapPayloadV1,
  SetPercussionSoundPayloadV1,
  SetPercussionNoteheadPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  clonePercussionMap,
  clonePercussionSoundDefinition,
  type PercussionMap,
  type PercussionSoundRemovalPolicy,
} from "./percussionMapTypes";
import {
  validateNotePercussionAssociation,
  validatePercussionMap,
} from "./validatePercussionMap";
import {
  cleanupNotesForRemovedPercussionSounds,
  listPercussionMaps,
} from "./resolvePercussionMap";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
    percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
  };
}): ScoreTopologySnapshot {
  if (input.stateTopology) {
    return cloneScoreTopologySnapshot(input.stateTopology);
  }
  const doc = input.contextDocument;
  if (doc?.instruments && doc.staves) {
    return {
      instruments: [...doc.instruments],
      staves: [...doc.staves],
      groups: [...(doc.groups ?? [])],
      staffTrackMappings: [...(doc.staffTrackMappings ?? [])],
      percussionMaps: [...(doc.percussionMaps ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

function cloneTracks(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

function mapNotes(
  tracks: Tracks,
  fn: (note: Note) => Note
): Tracks {
  return {
    strings: tracks.strings.map(fn),
    woodwinds: tracks.woodwinds.map(fn),
    brass: tracks.brass.map(fn),
    percussion: tracks.percussion.map(fn),
  };
}

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

export type CreatePercussionMapPlanDetails = {
  createdPercussionMapId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanCreatePercussionMapResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: CreatePercussionMapPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planCreatePercussionMap(input: {
  state: CommandBusHistoryState;
  command: {
    payload: CreatePercussionMapPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
    };
  };
}): PlanCreatePercussionMapResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const payload = input.command.payload;

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REVISION_CONFLICT,
        "error",
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const existing = listPercussionMaps(topology);

  const mapId = payload.id
    ? String(payload.id)
    : input.context.idFactory
      ? `pm-${String(input.context.idFactory.nextCommandId())}`
      : "pm:pending";

  const draft: PercussionMap = {
    id: asPercussionMapId(mapId),
    instrumentId: payload.instrumentId,
    staffLineCount: payload.staffLineCount,
    sounds: payload.sounds.map(clonePercussionSoundDefinition),
  };

  const validated = validatePercussionMap({
    map: draft,
    instruments: topology.instruments,
    existingMaps: existing,
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) return { ok: false, diagnostics };

  if (!input.context.idFactory && !payload.id) {
    return { ok: true, diagnostics };
  }

  // One map per instrument (deterministic replace of prior map for same instrument)
  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.percussionMaps = [
    ...existing.filter(
      (m) => String(m.instrumentId) !== String(payload.instrumentId)
    ),
    clonePercussionMap(draft),
  ];

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: ["percussion"],
    affectedPercussionMapIds: [String(draft.id)],
    invalidation: { percussionGlyphMappingChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      createdPercussionMapId: String(draft.id),
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type UpdatePercussionMapPlanDetails = {
  percussionMapId: string;
  nextTopology: ScoreTopologySnapshot;
  nextTracks?: Tracks;
  changeSet: TopologyChangeSet;
};

export type PlanUpdatePercussionMapResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdatePercussionMapPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planUpdatePercussionMap(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdatePercussionMapPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
    };
  };
}): PlanUpdatePercussionMapResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const payload = input.command.payload;

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REVISION_CONFLICT,
        "error",
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const existing = listPercussionMaps(topology);
  const index = existing.findIndex(
    (m) => String(m.id) === String(payload.percussionMapId)
  );
  if (index < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_NOT_FOUND,
        "error",
        `PercussionMap not found: ${String(payload.percussionMapId)}`,
        [String(payload.percussionMapId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const prev = existing[index]!;
  const next: PercussionMap = clonePercussionMap({
    ...prev,
    staffLineCount: payload.staffLineCount ?? prev.staffLineCount,
    sounds: payload.sounds
      ? payload.sounds.map(clonePercussionSoundDefinition)
      : prev.sounds,
  });

  const validated = validatePercussionMap({
    map: next,
    instruments: topology.instruments,
    existingMaps: existing,
    excludeMapId: String(prev.id),
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) return { ok: false, diagnostics };

  const removedSoundIds = prev.sounds
    .filter((s) => !next.sounds.some((n) => String(n.id) === String(s.id)))
    .map((s) => String(s.id));

  const removalPolicy: PercussionSoundRemovalPolicy =
    payload.soundRemovalPolicy ?? "clearReferences";

  let nextTracks: Tracks | undefined;
  if (removedSoundIds.length > 0) {
    const referenced = allNotes(input.state.tracks).filter(
      (n) =>
        n.percussionSoundId &&
        removedSoundIds.includes(String(n.percussionSoundId))
    );
    if (removalPolicy === "rejectIfReferenced" && referenced.length > 0) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_SOUND_IN_USE,
          "error",
          "Cannot remove percussion sounds still referenced by notes",
          referenced.slice(0, 8).map((n) => String(n.id))
        )
      );
      return { ok: false, diagnostics };
    }
    if (removalPolicy === "clearReferences") {
      const cleared = cleanupNotesForRemovedPercussionSounds({
        notes: allNotes(input.state.tracks),
        removedSoundIds,
      });
      const byId = new Map(cleared.nextNotes.map((n) => [String(n.id), n]));
      nextTracks = mapNotes(input.state.tracks, (n) => byId.get(String(n.id)) ?? n);
    }
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  const nextMaps = listPercussionMaps(nextTopology);
  nextMaps[index] = next;
  nextTopology.percussionMaps = nextMaps;

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: ["percussion"],
    affectedPercussionMapIds: [String(next.id)],
    invalidation: { percussionGlyphMappingChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      percussionMapId: String(next.id),
      nextTopology,
      nextTracks,
      changeSet,
    },
    changeSet,
  };
}

export type RemovePercussionMapPlanDetails = {
  removedPercussionMapId: string;
  nextTopology: ScoreTopologySnapshot;
  nextTracks?: Tracks;
  changeSet: TopologyChangeSet;
};

export type PlanRemovePercussionMapResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemovePercussionMapPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planRemovePercussionMap(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemovePercussionMapPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
    };
  };
}): PlanRemovePercussionMapResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const payload = input.command.payload;

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REVISION_CONFLICT,
        "error",
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const existing = listPercussionMaps(topology);
  const found = existing.find(
    (m) => String(m.id) === String(payload.percussionMapId)
  );
  if (!found) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_NOT_FOUND,
        "error",
        `PercussionMap not found: ${String(payload.percussionMapId)}`,
        [String(payload.percussionMapId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const removalPolicy: PercussionSoundRemovalPolicy =
    payload.soundRemovalPolicy ?? "clearReferences";
  const soundIds = found.sounds.map((s) => String(s.id));
  const referenced = allNotes(input.state.tracks).filter(
    (n) =>
      n.percussionSoundId && soundIds.includes(String(n.percussionSoundId))
  );
  if (removalPolicy === "rejectIfReferenced" && referenced.length > 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_SOUND_IN_USE,
        "error",
        "Cannot remove percussion map while notes reference its sounds",
        referenced.slice(0, 8).map((n) => String(n.id))
      )
    );
    return { ok: false, diagnostics };
  }

  let nextTracks: Tracks | undefined;
  if (removalPolicy === "clearReferences" && soundIds.length > 0) {
    const cleared = cleanupNotesForRemovedPercussionSounds({
      notes: allNotes(input.state.tracks),
      removedSoundIds: soundIds,
    });
    const byId = new Map(cleared.nextNotes.map((n) => [String(n.id), n]));
    nextTracks = mapNotes(input.state.tracks, (n) => byId.get(String(n.id)) ?? n);
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.percussionMaps = listPercussionMaps(nextTopology).filter(
    (m) => String(m.id) !== String(payload.percussionMapId)
  );

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: ["percussion"],
    affectedPercussionMapIds: [String(payload.percussionMapId)],
    invalidation: { percussionGlyphMappingChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      removedPercussionMapId: String(payload.percussionMapId),
      nextTopology,
      nextTracks,
      changeSet,
    },
    changeSet,
  };
}

export type SetPercussionSoundPlanDetails = {
  noteIds: string[];
  nextTracks: Tracks;
  changeSet: TopologyChangeSet;
};

export type PlanSetPercussionSoundResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetPercussionSoundPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planSetPercussionSound(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetPercussionSoundPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
    };
  };
}): PlanSetPercussionSoundResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const payload = input.command.payload;

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REVISION_CONFLICT,
        "error",
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const maps = listPercussionMaps(topology);
  const map =
    maps.find((m) => String(m.id) === String(payload.percussionMapId)) ??
    maps.find(
      (m) => String(m.instrumentId) === String(payload.instrumentId ?? "")
    ) ??
    null;

  if (!map) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_NOT_FOUND,
        "error",
        "Active percussion map required to set sound",
        payload.percussionMapId ? [String(payload.percussionMapId)] : undefined
      )
    );
    return { ok: false, diagnostics };
  }

  const sound = map.sounds.find(
    (s) => String(s.id) === String(payload.percussionSoundId)
  );
  if (!sound) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_SOUND_NOT_FOUND,
        "error",
        `Sound not in map: ${String(payload.percussionSoundId)}`,
        [String(payload.percussionSoundId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const noteIdSet = new Set(payload.noteIds.map(String));
  const foundIds: string[] = [];
  for (const n of allNotes(input.state.tracks)) {
    if (!noteIdSet.has(String(n.id))) continue;
    foundIds.push(String(n.id));
    const probe = {
      ...n,
      percussionSoundId: payload.percussionSoundId,
    };
    const validated = validateNotePercussionAssociation({
      note: probe,
      map,
    });
    diagnostics.push(...validated.diagnostics);
  }
  if (foundIds.length !== noteIdSet.size) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_EDIT_UNSUPPORTED,
        "error",
        "One or more noteIds not found",
        [...noteIdSet].filter((id) => !foundIds.includes(id))
      )
    );
  }
  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  const nextTracks = mapNotes(input.state.tracks, (n) => {
    if (!noteIdSet.has(String(n.id))) return n;
    return { ...n, percussionSoundId: payload.percussionSoundId };
  });

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: ["percussion"],
    affectedPercussionMapIds: [String(map.id)],
    invalidation: { percussionGlyphMappingChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      noteIds: foundIds.sort(),
      nextTracks,
      changeSet,
    },
    changeSet,
  };
}

export type SetPercussionNoteheadPlanDetails = {
  noteIds: string[];
  nextTracks: Tracks;
  changeSet: TopologyChangeSet;
};

export type PlanSetPercussionNoteheadResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetPercussionNoteheadPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planSetPercussionNotehead(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetPercussionNoteheadPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
    };
  };
}): PlanSetPercussionNoteheadResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const payload = input.command.payload;

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REVISION_CONFLICT,
        "error",
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const maps = listPercussionMaps(topology);
  const noteIdSet = new Set(payload.noteIds.map(String));
  const foundIds: string[] = [];

  for (const n of allNotes(input.state.tracks)) {
    if (!noteIdSet.has(String(n.id))) continue;
    foundIds.push(String(n.id));
    const map =
      (n.percussionSoundId &&
        maps.find((m) =>
          m.sounds.some((s) => String(s.id) === String(n.percussionSoundId))
        )) ||
      null;
    const probe = {
      ...n,
      percussionNotehead:
        payload.notehead === null ? undefined : payload.notehead,
    };
    const validated = validateNotePercussionAssociation({
      note: probe,
      map,
    });
    diagnostics.push(...validated.diagnostics);
  }

  if (foundIds.length !== noteIdSet.size) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_EDIT_UNSUPPORTED,
        "error",
        "One or more noteIds not found",
        [...noteIdSet].filter((id) => !foundIds.includes(id))
      )
    );
  }
  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  const nextTracks = mapNotes(input.state.tracks, (n) => {
    if (!noteIdSet.has(String(n.id))) return n;
    if (payload.notehead === null) {
      const { percussionNotehead: _cleared, ...rest } = n;
      void _cleared;
      return { ...rest };
    }
    return { ...n, percussionNotehead: payload.notehead };
  });

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: ["percussion"],
    invalidation: { percussionGlyphMappingChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      noteIds: foundIds.sort(),
      nextTracks,
      changeSet,
    },
    changeSet,
  };
}

void cloneTracks;
