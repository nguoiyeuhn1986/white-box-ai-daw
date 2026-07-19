/**
 * Phase 3H.6 — Pure planner for UPDATE_INSTRUMENT_CHANGE_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asMeasureId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { UpdateInstrumentChangePayloadV1 } from "./commands";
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
  type InstrumentChangeEventId,
} from "./doublingChangeTypes";
import {
  isUnsafePercussionInstrumentConversion,
} from "./registryDoublingCapabilities";
import { asCanonicalInstrumentId } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listInstrumentChanges,
  listInstrumentDoublings,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type UpdateInstrumentChangePlanDetails = {
  instrumentChangeId: InstrumentChangeEventId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanUpdateInstrumentChangeResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdateInstrumentChangePlanDetails;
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

export function planUpdateInstrumentChange(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdateInstrumentChangePayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: Partial<ScoreTopologySnapshot> & {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanUpdateInstrumentChangeResult {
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

  const existing = listInstrumentChanges(topology);
  const current = existing.find(
    (c) => String(c.id) === String(payload.instrumentChangeId)
  );
  if (!current) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_NOT_FOUND,
        "error",
        `Instrument change not found: "${String(payload.instrumentChangeId)}"`,
        [String(payload.instrumentChangeId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(current.projectInstrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Instrument not found for change`,
        [String(current.projectInstrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const next = cloneInstrumentChangeEvent(current);
  if (payload.measureId !== undefined) {
    next.measureId = asMeasureId(String(payload.measureId));
  }
  if (payload.position !== undefined) {
    next.position = {
      numerator: payload.position.numerator,
      denominator: payload.position.denominator,
    };
  }
  if (payload.toRegistryInstrumentId !== undefined) {
    next.toRegistryInstrumentId = asCanonicalInstrumentId(
      resolveCanonicalInstrumentId(payload.toRegistryInstrumentId)
    );
  }
  if (payload.displayText !== undefined) {
    if (payload.displayText === null) {
      delete next.displayText;
    } else {
      next.displayText = payload.displayText;
    }
  }
  if (payload.displayPolicy !== undefined) {
    if (payload.displayPolicy === null) {
      delete next.displayPolicy;
    } else {
      next.displayPolicy = {
        label: payload.displayPolicy.label,
        showAtSystemStart: payload.displayPolicy.showAtSystemStart,
        cautionary: payload.displayPolicy.cautionary,
      };
      if (payload.displayPolicy.label !== undefined) {
        next.displayText = payload.displayPolicy.label;
      }
    }
  }

  for (const other of existing) {
    if (String(other.id) === String(current.id)) continue;
    if (String(other.projectInstrumentId) !== String(current.projectInstrumentId)) {
      continue;
    }
    if (sameInstrumentChangeAnchor(other, next)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_CONFLICT,
          "error",
          `Updated change conflicts with existing change at the same anchor`,
          [String(other.id)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  if (
    isUnsafePercussionInstrumentConversion(
      next.fromRegistryInstrumentId,
      next.toRegistryInstrumentId
    )
  ) {
    const hasNotes = (() => {
      const keys = new Set(
        [
          instrument.templateKey,
          instrument.legacyTrackId,
          String(instrument.id),
        ]
          .filter(Boolean)
          .map((s) => String(s).toLowerCase())
      );
      for (const family of Object.values(input.state.tracks)) {
        for (const note of family) {
          if (
            note.instrument &&
            keys.has(String(note.instrument).toLowerCase())
          ) {
            return true;
          }
        }
      }
      return false;
    })();
    if (hasNotes) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_UNSAFE_PERCUSSION,
          "error",
          `Unsafe pitched/unpitched percussion conversion with existing note content`,
          [
            String(next.fromRegistryInstrumentId),
            String(next.toRegistryInstrumentId),
          ]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  const nextChanges = sortInstrumentChangeEvents(
    existing.map((c) =>
      String(c.id) === String(current.id) ? next : cloneInstrumentChangeEvent(c)
    ),
    input.context.measureOrder
  );

  const doubling = listInstrumentDoublings(topology).find(
    (d) => String(d.projectInstrumentId) === String(instrument.id)
  );
  const owned = nextChanges.filter(
    (c) => String(c.projectInstrumentId) === String(instrument.id)
  );
  let cursor = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      doubling?.primaryRegistryInstrumentId ?? instrument.templateKey
    )
  );
  for (const c of owned) {
    // After a move, rebuild from links: from must equal previous to.
    if (String(c.fromRegistryInstrumentId) !== String(cursor)) {
      // Repair from-link for the updated event only when continuous with predecessor.
      if (String(c.id) === String(next.id)) {
        next.fromRegistryInstrumentId = cursor;
      } else {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_SEQUENCE_INVALID,
            "error",
            `Instrument change sequence is not continuous after update`,
            [String(c.id)]
          )
        );
        return { ok: false, diagnostics };
      }
    }
    cursor =
      String(c.id) === String(next.id)
        ? next.toRegistryInstrumentId
        : c.toRegistryInstrumentId;
  }

  const repairedChanges = sortInstrumentChangeEvents(
    existing.map((c) =>
      String(c.id) === String(current.id) ? next : cloneInstrumentChangeEvent(c)
    ),
    input.context.measureOrder
  );

  // Re-check continuity after optional from repair.
  cursor = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      doubling?.primaryRegistryInstrumentId ?? instrument.templateKey
    )
  );
  for (const c of repairedChanges.filter(
    (e) => String(e.projectInstrumentId) === String(instrument.id)
  )) {
    if (String(c.fromRegistryInstrumentId) !== String(cursor)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_SEQUENCE_INVALID,
          "error",
          `Instrument change sequence is not continuous after update`,
          [String(c.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    cursor = c.toRegistryInstrumentId;
  }

  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: [instrument.id],
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      instrumentChangeId: current.id,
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
        instrumentChanges: repairedChanges,
      },
      changeSet,
    },
    changeSet,
  };
}
