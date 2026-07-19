/**
 * Phase 3H.6 — Pure planner for ADD_INSTRUMENT_CHANGE_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asMeasureId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { AddInstrumentChangePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneInstrumentChangeEvent,
  cloneInstrumentDoublingDefinition,
  sameInstrumentChangeAnchor,
  sortInstrumentChangeEvents,
  type InstrumentChangeEvent,
  type InstrumentChangeEventId,
} from "./doublingChangeTypes";
import {
  areRegistryInstrumentsDoublingCompatible,
  isUnsafePercussionInstrumentConversion,
} from "./registryDoublingCapabilities";
import { resolveRegistryInstrumentBeforeAnchor } from "./resolveDisplayInstrument";
import { isDestinationStaffTopologyCompatible } from "./resolveEffectiveInstrumentChange";
import { asCanonicalInstrumentId } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listInstrumentChanges,
  listInstrumentDoublings,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { createTopologyIdFactory } from "./topologyIdentity";
import type { TopologyChangeSet } from "./types";

export type AddInstrumentChangePlanDetails = {
  createdChangeId: InstrumentChangeEventId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanAddInstrumentChangeResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: AddInstrumentChangePlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: Partial<ScoreTopologySnapshot> & {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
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
      instrumentDoublings: [...(doc.instrumentDoublings ?? [])],
      instrumentChanges: [...(doc.instrumentChanges ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

function instrumentHasCanonicalNotes(
  state: CommandBusHistoryState,
  instrument: InstrumentDefinition
): boolean {
  const keys = new Set(
    [
      instrument.templateKey,
      instrument.legacyTrackId,
      String(instrument.id),
      instrument.displayName,
    ]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase())
  );
  for (const family of Object.values(state.tracks)) {
    for (const note of family) {
      if (note.instrument && keys.has(String(note.instrument).toLowerCase())) {
        return true;
      }
    }
  }
  // Also treat any noteRouting onto owned staves as content.
  const staffIds = new Set(
    (state.scoreTopology?.staves ?? [])
      .filter((s) => String(s.instrumentId) === String(instrument.id))
      .map((s) => String(s.id))
  );
  for (const a of Object.values(state.noteRouting?.assignments ?? {})) {
    if (a && staffIds.has(String(a.staffId))) return true;
  }
  return false;
}

export function planAddInstrumentChange(input: {
  state: CommandBusHistoryState;
  command: {
    payload: AddInstrumentChangePayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: Partial<ScoreTopologySnapshot> & {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanAddInstrumentChangeResult {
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

  const toId = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(payload.toRegistryInstrumentId)
  );
  const doubling = listInstrumentDoublings(topology).find(
    (d) => String(d.projectInstrumentId) === String(instrument.id)
  );

  const available = new Set(
    (doubling?.availableRegistryInstrumentIds ?? [
      asCanonicalInstrumentId(
        resolveCanonicalInstrumentId(instrument.templateKey)
      ),
    ]).map(String)
  );

  if (!available.has(String(toId))) {
    // Allow change only within declared doubling (or primary alone).
    if (
      doubling &&
      !available.has(String(toId))
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_NOT_IN_DOUBLING,
          "error",
          `Target "${toId}" is not in the instrument's doubling set`,
          [String(instrument.id), toId]
        )
      );
      return { ok: false, diagnostics };
    }
    if (!doubling) {
      // Without doubling definition, only allow compatible registry pairs with primary.
      if (
        !areRegistryInstrumentsDoublingCompatible(instrument.templateKey, toId)
      ) {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED,
            "error",
            `Instrument change to "${toId}" is not compatible with "${instrument.templateKey}"`,
            [String(instrument.id), toId]
          )
        );
        return { ok: false, diagnostics };
      }
    }
  }

  const measureId = asMeasureId(String(payload.measureId));
  const position = {
    numerator: payload.position.numerator,
    denominator: payload.position.denominator,
  };

  const existing = listInstrumentChanges(topology);
  for (const other of existing) {
    if (String(other.projectInstrumentId) !== String(instrument.id)) continue;
    if (sameInstrumentChangeAnchor(other, { measureId, position })) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_CONFLICT,
          "error",
          `Conflicting instrument change already exists at the same anchor`,
          [String(other.id)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  const inferredFrom = resolveRegistryInstrumentBeforeAnchor({
    instrument,
    doubling,
    changes: existing,
    measureId,
    position,
    measureOrder: input.context.measureOrder,
  });

  const fromId = payload.fromRegistryInstrumentId
    ? asCanonicalInstrumentId(
        resolveCanonicalInstrumentId(payload.fromRegistryInstrumentId)
      )
    : inferredFrom;

  if (String(fromId) !== String(inferredFrom)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_SEQUENCE_INVALID,
        "error",
        `fromRegistryInstrumentId "${fromId}" does not match continuous sequence (expected "${inferredFrom}")`,
        [String(fromId), String(inferredFrom)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (
    isUnsafePercussionInstrumentConversion(fromId, toId) &&
    instrumentHasCanonicalNotes(input.state, instrument)
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_UNSAFE_PERCUSSION,
        "error",
        `Unsafe pitched/unpitched percussion conversion with existing note content`,
        [String(fromId), String(toId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const staffCount = topology.staves.filter(
    (s) => String(s.instrumentId) === String(instrument.id)
  ).length;
  if (
    !isDestinationStaffTopologyCompatible({
      instrument,
      destinationRegistryInstrumentId: toId,
      staffCount,
    })
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED,
        "error",
        `Destination "${toId}" requires unsupported staff topology for this player`,
        [String(instrument.id), toId]
      )
    );
    return { ok: false, diagnostics };
  }

  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const idFactory = createTopologyIdFactory(input.context.idFactory);
  const createdChangeId = idFactory.nextInstrumentChangeEventId();

  const event: InstrumentChangeEvent = {
    id: createdChangeId,
    projectInstrumentId: instrument.id,
    measureId,
    position,
    fromRegistryInstrumentId: fromId,
    toRegistryInstrumentId: toId,
    displayText: payload.displayText ?? payload.displayPolicy?.label,
    displayPolicy: payload.displayPolicy
      ? {
          label: payload.displayPolicy.label,
          showAtSystemStart: payload.displayPolicy.showAtSystemStart,
          cautionary: payload.displayPolicy.cautionary,
        }
      : payload.displayText
        ? { label: payload.displayText }
        : undefined,
  };

  const nextChanges = sortInstrumentChangeEvents(
    [...existing.map(cloneInstrumentChangeEvent), event],
    input.context.measureOrder
  );

  // Re-validate continuity of the full ordered sequence for this instrument.
  const owned = nextChanges.filter(
    (c) => String(c.projectInstrumentId) === String(instrument.id)
  );
  let cursor = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      doubling?.primaryRegistryInstrumentId ?? instrument.templateKey
    )
  );
  for (const c of owned) {
    if (String(c.fromRegistryInstrumentId) !== String(cursor)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_SEQUENCE_INVALID,
          "error",
          `Instrument change sequence is not continuous at "${String(c.id)}"`,
          [String(c.id), String(c.fromRegistryInstrumentId), String(cursor)]
        )
      );
      return { ok: false, diagnostics };
    }
    cursor = c.toRegistryInstrumentId;
  }

  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: [instrument.id],
    affectedFamilyIds: [instrument.family],
    affectedInstrumentChangeIds: [String(createdChangeId)],
    invalidation: {
      instrumentChangeTimelineChanged: true,
      staffLabelsChanged: true,
    },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdChangeId,
      nextTopology: {
        ...topology,
        instruments: [...topology.instruments],
        staves: [...topology.staves],
        groups: [...topology.groups],
        staffTrackMappings: [...topology.staffTrackMappings],
        divisiStructures: [...(topology.divisiStructures ?? [])],
        instrumentDoublings: listInstrumentDoublings(topology).map(
          cloneInstrumentDoublingDefinition
        ),
        instrumentChanges: nextChanges,
      },
      changeSet,
    },
    changeSet,
  };
}
