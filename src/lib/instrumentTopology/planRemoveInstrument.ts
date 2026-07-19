/**
 * Phase 3H.2 — Pure planner for REMOVE_INSTRUMENT_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import { pickFallbackVisibleInstrument } from "@/lib/instrumentRegistry/projectPartInstruments";
import {
  buildStandardFamilyScoreGroups,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import type {
  InstrumentDefinition,
  InstrumentId,
  OrchestralScoreDocument,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asProjectId } from "@/types/orchestralScore";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { analyzeInstrumentRemoval } from "./analyzeInstrumentRemoval";
import {
  normalizeTopologyChangeSet,
} from "./changeSet";
import type { RemoveInstrumentPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import type { TopologyChangeSet } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  orderedInstruments,
  reindexInstrumentScoreOrders,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { cleanupPartDefinitionsForRemovedInstruments } from "./resolvePartDefinition";
import { cleanupCondensingGroupsForRemovedInstruments } from "./planCondensingGroup";
import {
  cleanupPercussionMapsForRemovedInstrument,
} from "./resolvePercussionMap";

export type RemoveInstrumentPlanDetails = {
  removedInstrumentId: InstrumentId;
  removedStaffIds: readonly StaffId[];
  ownedNoteIds: readonly string[];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
  fallbackActiveInstrumentKey: string | null;
  clearActiveCurrentPart: boolean;
  analysisNoteIds: readonly string[];
  relationIds: readonly string[];
  engravingMarkIds: readonly string[];
};

export type PlanRemoveInstrumentResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveInstrumentPlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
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
    };
  }
  return emptyScoreTopologySnapshot();
}

function documentForFallback(
  topology: ScoreTopologySnapshot
): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("project-topology"),
    title: "",
    timeline: { measures: [] },
    instruments: topology.instruments,
    staves: topology.staves,
    groups: topology.groups,
    staffTrackMappings: topology.staffTrackMappings,
    layoutSettings: {
      hideEmptyStaves: false,
      showAllStaves: true,
      staffSpacing: 1,
      systemSpacing: 1,
      pageMargins: { top: 0, right: 0, bottom: 0, left: 0 },
      defaultView: "fullScore",
      scrollMode: "continuous",
      pitchDisplay: "concert",
      activeTemplateId: "symphonyStandard",
      useOrchestralScoreRenderer: true,
    },
    scoreEvents: [],
    scoreEventsRevision: "0",
    noteRouting: {
      assignments: {},
      contentFingerprint: "",
      staleHeuristicNoteIds: [],
    },
    retiredMeasureIds: [],
  };
}

export function planRemoveInstrument(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveInstrumentPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    projectId?: string;
    activeInstrumentId?: string | null;
    activeTrack?: string | null;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanRemoveInstrumentResult {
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
        `expectedRevision ${String(input.command.expectedRevision)} does not match current revision ${String(input.context.currentRevision)}`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(payload.instrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Instrument not found: "${String(payload.instrumentId)}"`,
        [String(payload.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (topology.instruments.length <= 1) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_MINIMUM_INSTRUMENT_REQUIRED,
        "error",
        "Cannot remove the last remaining project instrument",
        [String(payload.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const analysis = analyzeInstrumentRemoval({
    topology,
    state: input.state,
    instrumentId: payload.instrumentId,
    activeInstrumentId: input.context.activeInstrumentId,
    activeTrack: input.context.activeTrack,
  });
  if (!analysis) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Instrument not found during analysis: "${String(payload.instrumentId)}"`,
        [String(payload.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (payload.contentPolicy === "requireEmpty") {
    if (analysis.hasCanonicalContent || analysis.hasDependentMetadata) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONTENT_NOT_EMPTY,
          "error",
          `requireEmpty rejected: instrument "${String(payload.instrumentId)}" still has content or dependent metadata`,
          [
            String(payload.instrumentId),
            ...analysis.ownedNoteIds.slice(0, 8),
          ]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  if (
    payload.routingPolicy === "rejectUnsafe" &&
    analysis.noteRoutingIds.length > 0 &&
    payload.contentPolicy !== "deleteContents"
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_ROUTING_UNSAFE,
        "error",
        `rejectUnsafe: instrument still owns noteRouting entries`,
        analysis.noteRoutingIds.slice(0, 8)
      )
    );
    return { ok: false, diagnostics };
  }

  const removedStaffIds = [...analysis.ownedStaffIds];
  const staffIdSet = new Set(removedStaffIds.map(String));
  const instrumentIdKey = String(payload.instrumentId);

  let ordered = orderedInstruments(topology).filter(
    (i) => String(i.id) !== instrumentIdKey
  );
  ordered = reindexInstrumentScoreOrders(ordered);

  const nextStaves = topology.staves.filter(
    (s) => !staffIdSet.has(String(s.id))
  );
  const nextMappings = topology.staffTrackMappings.filter(
    (m) =>
      !staffIdSet.has(String(m.staffId)) &&
      String(m.instrumentId) !== instrumentIdKey
  );

  const retainedBraces = topology.groups.filter((g) => {
    if (g.connector !== "brace") return false;
    return !g.staffIds.some((sid) => staffIdSet.has(String(sid)));
  });
  const customGroups = topology.groups.filter(
    (g) => g.connector !== "brace" && g.connector !== "bracket"
  );
  const projectId = String(input.context.projectId ?? "project-topology");
  const familyGroups = buildStandardFamilyScoreGroups(
    projectId,
    ordered,
    nextStaves
  );

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.instruments = ordered;
  nextTopology.staves = nextStaves;
  nextTopology.groups = [...retainedBraces, ...familyGroups, ...customGroups];
  nextTopology.staffTrackMappings = nextMappings;

  const partCleanup = cleanupPartDefinitionsForRemovedInstruments({
    parts: nextTopology.partDefinitions ?? [],
    removedInstrumentIds: [payload.instrumentId],
  });
  nextTopology.partDefinitions = partCleanup.nextParts;

  const condensingCleanup = cleanupCondensingGroupsForRemovedInstruments({
    groups: nextTopology.condensingGroups ?? [],
    removedInstrumentIds: [instrumentIdKey],
  });
  nextTopology.condensingGroups = condensingCleanup.nextGroups;

  const mapCleanup = cleanupPercussionMapsForRemovedInstrument({
    maps: nextTopology.percussionMaps ?? [],
    removedInstrumentId: instrumentIdKey,
  });
  nextTopology.percussionMaps = mapCleanup.nextMaps;

  if (nextTopology.instrumentDoublings?.length) {
    nextTopology.instrumentDoublings = nextTopology.instrumentDoublings.filter(
      (d) => String(d.projectInstrumentId) !== instrumentIdKey
    );
  }
  if (nextTopology.instrumentChanges?.length) {
    nextTopology.instrumentChanges = nextTopology.instrumentChanges.filter(
      (c) => String(c.projectInstrumentId) !== instrumentIdKey
    );
  }
  if (nextTopology.cueDirectives?.length) {
    nextTopology.cueDirectives = nextTopology.cueDirectives.filter(
      (c) =>
        String(c.destinationInstrumentId) !== instrumentIdKey &&
        String(c.source.instrumentId) !== instrumentIdKey
    );
  }
  if (nextTopology.divisiStructures?.length) {
    nextTopology.divisiStructures = nextTopology.divisiStructures.filter(
      (d) => String(d.instrumentId) !== instrumentIdKey
    );
  }
  if (nextTopology.instrumentTranspositionPolicies?.length) {
    nextTopology.instrumentTranspositionPolicies =
      nextTopology.instrumentTranspositionPolicies.filter(
        (p) => String(p.instrumentId) !== instrumentIdKey
      );
  }
  if (nextTopology.staffClefPolicies?.length) {
    nextTopology.staffClefPolicies = nextTopology.staffClefPolicies.filter(
      (p) => !staffIdSet.has(String(p.staffId))
    );
  }
  if (nextTopology.staffTypePolicies?.length) {
    nextTopology.staffTypePolicies = nextTopology.staffTypePolicies.filter(
      (p) => !staffIdSet.has(String(p.staffId))
    );
  }

  const fallbackDoc = documentForFallback(nextTopology);
  const fallbackActiveInstrumentKey = analysis.isActiveCurrentPart
    ? pickFallbackVisibleInstrument(fallbackDoc, {
        previousScoreOrder: instrument.scoreOrder,
      })
    : null;

  const changeSet = normalizeTopologyChangeSet({
    removedInstrumentIds: [payload.instrumentId],
    removedStaffIds,
    affectedFamilyIds: [instrument.family],
  });

  const ownedNoteIds =
    payload.contentPolicy === "deleteContents" ? analysis.ownedNoteIds : [];

  return {
    ok: true,
    diagnostics,
    details: {
      removedInstrumentId: payload.instrumentId,
      removedStaffIds,
      ownedNoteIds,
      nextTopology,
      changeSet,
      fallbackActiveInstrumentKey,
      clearActiveCurrentPart: analysis.isActiveCurrentPart,
      analysisNoteIds: analysis.ownedNoteIds,
      relationIds: analysis.relationTargetIds,
      engravingMarkIds: [
        ...analysis.expressiveMarkIds,
        ...analysis.performanceMarkIds,
      ],
    },
    changeSet,
  };
}
