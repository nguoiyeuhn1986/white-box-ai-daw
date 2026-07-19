/**
 * Phase 4.5 — Pure planner for CREATE_CUE_DIRECTIVE_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asCueDirectiveId } from "@/lib/orchestralSemantics/types";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { CreateCueDirectivePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { cloneCueDirective, type CueDirective } from "./cueDirectiveTypes";
import { validateCueDirective } from "./validateCueDirective";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listCueDirectives,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type CreateCueDirectivePlanDetails = {
  createdCueDirectiveId: ReturnType<typeof asCueDirectiveId>;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanCreateCueDirectiveResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: CreateCueDirectivePlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
    divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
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
      divisiStructures: [...(doc.divisiStructures ?? [])],
      cueDirectives: [...(doc.cueDirectives ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

export function planCreateCueDirective(input: {
  state: CommandBusHistoryState;
  command: {
    payload: CreateCueDirectivePayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      cueDirectives?: ScoreTopologySnapshot["cueDirectives"];
    };
  };
}): PlanCreateCueDirectiveResult {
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

  const validated = validateCueDirective({
    directive: {
      destinationPartId: payload.destinationPartId,
      destinationInstrumentId: payload.destinationInstrumentId,
      destinationStaffId: payload.destinationStaffId,
      destinationRange: payload.destinationRange,
      source: payload.source,
      display: {
        labelPolicy: payload.display.labelPolicy,
        customLabel: payload.display.customLabel,
        size: "cue",
        stemPolicy: payload.display.stemPolicy ?? "derived",
        transposeToDestinationWrittenPitch:
          payload.display.transposeToDestinationWrittenPitch ?? false,
      },
    },
    instruments: topology.instruments,
    staves: topology.staves,
    existingCues: listCueDirectives(topology),
    measureOrder: input.context.measureOrder,
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) {
    return { ok: false, diagnostics };
  }

  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const cueId = asCueDirectiveId(
    `cue-topo-${String(input.context.idFactory.nextCommandId())}`
  );
  const directive: CueDirective = {
    id: cueId,
    destinationPartId: payload.destinationPartId,
    destinationInstrumentId: payload.destinationInstrumentId,
    destinationStaffId: payload.destinationStaffId,
    destinationRange: {
      start: {
        measureId: payload.destinationRange.start.measureId,
        position: { ...payload.destinationRange.start.position },
      },
      end: {
        measureId: payload.destinationRange.end.measureId,
        position: { ...payload.destinationRange.end.position },
      },
    },
    source: {
      instrumentId: payload.source.instrumentId,
      staffId: payload.source.staffId,
      voiceId: payload.source.voiceId,
      sourceRange: {
        start: {
          measureId: payload.source.sourceRange.start.measureId,
          position: { ...payload.source.sourceRange.start.position },
        },
        end: {
          measureId: payload.source.sourceRange.end.measureId,
          position: { ...payload.source.sourceRange.end.position },
        },
      },
    },
    display: {
      labelPolicy: payload.display.labelPolicy,
      customLabel: payload.display.customLabel,
      size: "cue",
      stemPolicy: payload.display.stemPolicy ?? "derived",
      transposeToDestinationWrittenPitch:
        payload.display.transposeToDestinationWrittenPitch ?? false,
    },
    sourceDeletionPolicy: payload.sourceDeletionPolicy ?? "invalidate",
  };

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.cueDirectives = [
    ...listCueDirectives(nextTopology),
    cloneCueDirective(directive),
  ];

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    reorderedStaffIds: [payload.destinationStaffId],
    affectedCueDirectiveIds: [String(cueId)],
    invalidation: { cueProjectionChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdCueDirectiveId: cueId,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
