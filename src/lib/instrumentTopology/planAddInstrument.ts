/**
 * Phase 3H.2 — Pure planner for ADD_INSTRUMENT_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  buildStandardFamilyScoreGroups,
  createInstrumentBraceGroup,
  TWO_STAFF_BRACE_TEMPLATE_KEYS,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import { transpositionForTemplateKey } from "@/lib/orchestralScore/transposition/presets";
import type {
  InstrumentDefinition,
  InstrumentId,
  ProjectId,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asProjectId } from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { TopologyChangeSet } from "./types";
import type { AddInstrumentPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { planDuplicateDisplayNames } from "./duplicateDisplayNames";
import { asCanonicalInstrumentId } from "./types";
import {
  insertInstrumentAt,
  resolveInstrumentInsertionIndex,
} from "./resolveInstrumentInsertionIndex";
import { resolveStaffTopologyTemplate } from "./resolveStaffTopologyTemplate";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  orderedInstruments,
  reindexInstrumentScoreOrders,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { createTopologyIdFactory } from "./topologyIdentity";
import { ensureDefaultPartForInstrument } from "./planPartDefinition";

export type AddInstrumentPlanDetails = {
  createdInstrumentId: InstrumentId;
  createdStaffIds: readonly StaffId[];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanAddInstrumentResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: AddInstrumentPlanDetails;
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

export function validateAddInstrumentPlan(input: {
  state: { scoreTopology?: ScoreTopologySnapshot | null };
  command: {
    payload: AddInstrumentPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanAddInstrumentResult {
  return planAddInstrument({
    ...input,
    context: { ...input.context, idFactory: undefined },
  });
}

export function planAddInstrument(input: {
  state: { scoreTopology?: ScoreTopologySnapshot | null };
  command: {
    payload: AddInstrumentPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    projectId?: string;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanAddInstrumentResult {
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

  const registryKey = resolveCanonicalInstrumentId(
    String(payload.registryInstrumentId)
  );
  const registry = getCanonicalInstrument(registryKey);
  if (!registry) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REGISTRY_INSTRUMENT_UNKNOWN,
        "error",
        `Unknown registry instrument "${registryKey}"`,
        [registryKey]
      )
    );
    return { ok: false, diagnostics };
  }

  // Freeze check: registry object identity must remain stable (no mutation).
  void asCanonicalInstrumentId(registry.id);

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });

  const insertion = resolveInstrumentInsertionIndex({
    topology,
    insertionPoint: payload.insertionPoint,
  });
  if (!insertion.ok) {
    return { ok: false, diagnostics: insertion.diagnostics };
  }

  // Validation-only path: no ID minting.
  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const idFactory = createTopologyIdFactory(input.context.idFactory);
  const instrumentId = idFactory.nextInstrumentId();
  const staffTemplates = resolveStaffTopologyTemplate(registryKey);
  const createdStaffIds: StaffId[] = [];
  const newStaves: StaffDefinition[] = [];
  const newMappings: StaffTrackMapping[] = [];

  for (const template of staffTemplates) {
    const staffId = idFactory.nextStaffId();
    createdStaffIds.push(staffId);
    newStaves.push({
      id: staffId,
      instrumentId,
      staffIndex: template.staffIndex,
      defaultClef: template.defaultClef,
      visible: payload.visible,
      showEmptyStaff: payload.visible,
    });
    newMappings.push({
      staffId,
      instrumentId,
      legacyInstrumentId: registryKey,
    });
  }

  const existingSame = topology.instruments.filter(
    (i) => i.templateKey === registryKey
  );
  const names = planDuplicateDisplayNames({
    registry,
    existingSameTemplate: existingSame,
    displayNameOverride: payload.displayName,
    shortNameOverride: payload.shortName,
  });

  const scoreFamily = payload.scoreFamily ?? registry.scoreFamily;
  const instrument: InstrumentDefinition = {
    id: instrumentId,
    templateKey: registryKey,
    displayName: names.displayName,
    shortName: names.shortName,
    family: scoreFamily,
    scoreOrder: 0,
    staffTemplates: staffTemplates.map((t) => ({ ...t })),
    transposition: transpositionForTemplateKey(registryKey),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    supportsPedalNotation: registryKey === "piano",
    visible: payload.visible,
    legacyTrackId: registryKey,
  };

  let ordered = orderedInstruments(topology);
  for (const rename of names.renameExisting) {
    ordered = ordered.map((inst) =>
      String(inst.id) === rename.instrumentId
        ? {
            ...inst,
            displayName: rename.displayName,
            shortName: rename.shortName,
          }
        : inst
    );
  }
  ordered = insertInstrumentAt(ordered, insertion.index, instrument);
  ordered = reindexInstrumentScoreOrders(ordered);

  const projectId: ProjectId = asProjectId(
    input.context.projectId ?? "project-topology"
  );

  const braceGroups = [...topology.groups].filter((g) => g.connector === "brace");
  // Drop brace groups that will be rebuilt for this instrument's staff pair.
  const retainedBraces = braceGroups.filter((g) => {
    const staffSet = new Set(g.staffIds.map(String));
    return !createdStaffIds.some((id) => staffSet.has(String(id)));
  });

  // Keep braces for other instruments; rebuild from remaining instruments.
  const otherBraceGroups = retainedBraces.filter((g) => {
    const owned = topology.staves.some(
      (s) =>
        g.staffIds.some((id) => String(id) === String(s.id)) &&
        String(s.instrumentId) === String(instrumentId)
    );
    return !owned;
  });

  const nextInstruments = ordered;
  const nextStaves = [
    ...topology.staves.filter(
      (s) => !createdStaffIds.some((id) => String(id) === String(s.id))
    ),
    ...newStaves,
  ];
  const nextMappings = [
    ...topology.staffTrackMappings.filter(
      (m) => !createdStaffIds.some((id) => String(id) === String(m.staffId))
    ),
    ...newMappings,
  ];

  const nextBraceGroups = [...otherBraceGroups];
  if (
    TWO_STAFF_BRACE_TEMPLATE_KEYS.has(registryKey) &&
    createdStaffIds.length === 2
  ) {
    const instanceCount = existingSame.length;
    nextBraceGroups.push(
      createInstrumentBraceGroup(
        String(projectId),
        registryKey,
        instanceCount,
        createdStaffIds,
        names.shortName
      )
    );
  }

  // Preserve non-family, non-brace groups; rebuild standard family brackets.
  const customGroups = topology.groups.filter(
    (g) => g.connector !== "brace" && g.connector !== "bracket"
  );
  const familyGroups = buildStandardFamilyScoreGroups(
    String(projectId),
    nextInstruments,
    nextStaves
  );

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.instruments = nextInstruments;
  nextTopology.staves = nextStaves;
  nextTopology.groups = [...nextBraceGroups, ...familyGroups, ...customGroups];
  nextTopology.staffTrackMappings = nextMappings;
  // Seed default part definition for the new instrument (stable id).
  const withPart = ensureDefaultPartForInstrument({
    topology: nextTopology,
    instrumentId: String(instrumentId),
  });

  const changeSet = normalizeTopologyChangeSet({
    createdInstrumentIds: [instrumentId],
    createdStaffIds,
    affectedFamilyIds: [scoreFamily],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdInstrumentId: instrumentId,
      createdStaffIds,
      nextTopology: withPart,
      changeSet,
    },
    changeSet,
  };
}
