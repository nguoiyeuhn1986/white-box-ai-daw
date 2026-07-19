/**
 * Phase 4.5 — UPDATE / REMOVE cue directive planners.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import type { CueDirectiveId } from "@/lib/orchestralSemantics/types";
import { normalizeTopologyChangeSet } from "./changeSet";
import type {
  RemoveCueDirectivePayloadV1,
  UpdateCueDirectivePayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { cloneCueDirective } from "./cueDirectiveTypes";
import { validateCueDirective } from "./validateCueDirective";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listCueDirectives,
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
    cueDirectives?: ScoreTopologySnapshot["cueDirectives"];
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
      cueDirectives: [...(doc.cueDirectives ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

export type UpdateCueDirectivePlanDetails = {
  cueDirectiveId: CueDirectiveId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanUpdateCueDirectiveResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdateCueDirectivePlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planUpdateCueDirective(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdateCueDirectivePayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      cueDirectives?: ScoreTopologySnapshot["cueDirectives"];
    };
  };
}): PlanUpdateCueDirectiveResult {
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
        `expectedRevision mismatch`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const cues = listCueDirectives(topology);
  const index = cues.findIndex(
    (c) => String(c.id) === String(payload.cueDirectiveId)
  );
  if (index < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_NOT_FOUND,
        "error",
        `Cue directive not found`,
        [String(payload.cueDirectiveId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const next = cloneCueDirective(cues[index]!);
  if (payload.destinationRange) {
    next.destinationRange = {
      start: {
        measureId: payload.destinationRange.start.measureId,
        position: { ...payload.destinationRange.start.position },
      },
      end: {
        measureId: payload.destinationRange.end.measureId,
        position: { ...payload.destinationRange.end.position },
      },
    };
  }
  if (payload.source) {
    next.source = {
      instrumentId: payload.source.instrumentId ?? next.source.instrumentId,
      staffId:
        payload.source.staffId === null
          ? undefined
          : (payload.source.staffId ?? next.source.staffId),
      voiceId:
        payload.source.voiceId === null
          ? undefined
          : (payload.source.voiceId ?? next.source.voiceId),
      sourceRange: payload.source.sourceRange
        ? {
            start: {
              measureId: payload.source.sourceRange.start.measureId,
              position: { ...payload.source.sourceRange.start.position },
            },
            end: {
              measureId: payload.source.sourceRange.end.measureId,
              position: { ...payload.source.sourceRange.end.position },
            },
          }
        : next.source.sourceRange,
    };
  }
  if (payload.display) {
    next.display = {
      ...next.display,
      ...payload.display,
      size: "cue",
      customLabel:
        payload.display.customLabel === null
          ? undefined
          : (payload.display.customLabel ?? next.display.customLabel),
    };
  }
  if (payload.destinationStaffId) {
    next.destinationStaffId = payload.destinationStaffId;
  }
  if (payload.destinationPartId !== undefined) {
    next.destinationPartId =
      payload.destinationPartId === null
        ? undefined
        : payload.destinationPartId;
  }

  const validated = validateCueDirective({
    directive: next,
    instruments: topology.instruments,
    staves: topology.staves,
    existingCues: cues,
    measureOrder: input.context.measureOrder,
    excludeCueId: String(next.id),
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) {
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  const nextList = [...listCueDirectives(nextTopology)];
  nextList[index] = next;
  nextTopology.cueDirectives = nextList;

  const changeSet = normalizeTopologyChangeSet({
    reorderedStaffIds: [next.destinationStaffId],
    affectedCueDirectiveIds: [String(next.id)],
    invalidation: { cueProjectionChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      cueDirectiveId: next.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type RemoveCueDirectivePlanDetails = {
  cueDirectiveId: CueDirectiveId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanRemoveCueDirectiveResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveCueDirectivePlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planRemoveCueDirective(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveCueDirectivePayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      cueDirectives?: ScoreTopologySnapshot["cueDirectives"];
    };
  };
}): PlanRemoveCueDirectiveResult {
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
        `expectedRevision mismatch`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const found = listCueDirectives(topology).find(
    (c) => String(c.id) === String(payload.cueDirectiveId)
  );
  if (!found) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_NOT_FOUND,
        "error",
        `Cue directive not found`,
        [String(payload.cueDirectiveId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.cueDirectives = listCueDirectives(nextTopology).filter(
    (c) => String(c.id) !== String(found.id)
  );

  const changeSet = normalizeTopologyChangeSet({
    reorderedStaffIds: [found.destinationStaffId],
    affectedCueDirectiveIds: [String(found.id)],
    invalidation: { cueProjectionChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      cueDirectiveId: found.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

/**
 * Explicit cleanup when source notes disappear.
 * Returns next cue list under invalidate | remove policy — never leaves copied notes.
 */
export function cleanupCueDirectivesForMissingSource(input: {
  cues: readonly import("./cueDirectiveTypes").CueDirective[];
  sourceStillValid: (cue: import("./cueDirectiveTypes").CueDirective) => boolean;
}): {
  nextCues: import("./cueDirectiveTypes").CueDirective[];
  removedIds: string[];
  invalidatedIds: string[];
} {
  const removedIds: string[] = [];
  const invalidatedIds: string[] = [];
  const nextCues: import("./cueDirectiveTypes").CueDirective[] = [];
  for (const cue of input.cues) {
    if (input.sourceStillValid(cue)) {
      nextCues.push(cloneCueDirective(cue));
      continue;
    }
    if (cue.sourceDeletionPolicy === "remove") {
      removedIds.push(String(cue.id));
      continue;
    }
    invalidatedIds.push(String(cue.id));
    nextCues.push(cloneCueDirective(cue));
  }
  return { nextCues, removedIds, invalidatedIds };
}
