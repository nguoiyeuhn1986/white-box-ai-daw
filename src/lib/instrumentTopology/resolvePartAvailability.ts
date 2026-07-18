/**
 * Phase 3H.8 — Pure part availability / extraction-prep resolvers.
 * Descriptors are views only — no printed or exported part files.
 */

import type {
  InstrumentDefinition,
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import type { TrackFamily } from "@/types/music";
import {
  listDivisiStructures,
  listInstrumentChanges,
  listInstrumentDoublings,
  orderedInstruments,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import {
  resolveDisplayInstrumentAt,
  type DisplayInstrumentResolution,
} from "./resolveDisplayInstrument";
import {
  cloneCanonicalPartDescriptor,
  partDescriptorIdForInstrument,
  type CanonicalPartDescriptor,
  type PartExtractionPolicy,
} from "./partDescriptorTypes";
import type { DivisiStructure } from "./divisiTypes";
import { TOPOLOGY_DIAGNOSTIC_CODES, topologyDiagnostic, type TopologyDiagnostic } from "./diagnostics";

export type PartAvailabilityDocument = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves"
> &
  Partial<
    Pick<
      OrchestralScoreDocument,
      | "divisiStructures"
      | "instrumentDoublings"
      | "instrumentChanges"
      | "staffTrackMappings"
      | "groups"
    >
  >;

function asTopology(doc: PartAvailabilityDocument): ScoreTopologySnapshot {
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

function staffIdsForInstrument(
  staves: readonly StaffDefinition[],
  instrumentId: InstrumentId
): StaffId[] {
  return [...staves]
    .filter((s) => String(s.instrumentId) === String(instrumentId))
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s) => s.id);
}

function divisiStaffIdsForInstrument(
  structures: readonly DivisiStructure[],
  instrumentId: InstrumentId
): StaffId[] {
  const ids: StaffId[] = [];
  const seen = new Set<string>();
  for (const structure of structures) {
    if (String(structure.instrumentId) !== String(instrumentId)) continue;
    for (const staffId of structure.divisionStaffIds) {
      const key = String(staffId);
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(staffId);
    }
  }
  return ids;
}

function resolveExtractionPolicy(input: {
  instrument: InstrumentDefinition;
  hasDivisi: boolean;
}): PartExtractionPolicy {
  if (input.hasDivisi) return "combinedDivisi";
  const key = resolveCanonicalInstrumentId(input.instrument.templateKey);
  if (
    input.instrument.family === "strings" &&
    key !== "harp" &&
    ["violin1", "violin2", "viola", "cello", "contrabass"].includes(key)
  ) {
    return "sectionPart";
  }
  return "singlePlayerPart";
}

/**
 * Build deterministic part descriptors for every project instrument.
 * Registry-only templates never appear — only live project instruments.
 */
export function resolveCanonicalPartDescriptors(
  document: PartAvailabilityDocument
): CanonicalPartDescriptor[] {
  const topology = asTopology(document);
  const doublings = listInstrumentDoublings(topology);
  const divisi = listDivisiStructures(topology);
  const ordered = orderedInstruments(topology);

  return ordered.map((instrument) => {
    const staffIds = staffIdsForInstrument(topology.staves, instrument.id);
    const includedDivisiStaffIds = divisiStaffIdsForInstrument(
      divisi,
      instrument.id
    );
    const doubling = doublings.find(
      (d) => String(d.projectInstrumentId) === String(instrument.id)
    );
    const extractionPolicy = resolveExtractionPolicy({
      instrument,
      hasDivisi: includedDivisiStaffIds.length > 0,
    });
    const descriptor: CanonicalPartDescriptor = {
      id: partDescriptorIdForInstrument(instrument.id),
      projectInstrumentId: instrument.id,
      displayName: instrument.displayName,
      shortName: instrument.shortName,
      visible: instrument.visible,
      staffIds,
      includedDivisiStaffIds,
      extractionPolicy,
    };
    if (doubling) {
      descriptor.doublingDefinitionId = doubling.id;
    }
    return descriptor;
  });
}

export type PartStaffTopology = {
  partId: CanonicalPartDescriptor["id"];
  projectInstrumentId: InstrumentId;
  staves: StaffDefinition[];
  divisiStaves: StaffDefinition[];
  primaryStaffIds: StaffId[];
};

/** Staff topology for one part — no note duplication. */
export function resolvePartStaffTopology(input: {
  document: PartAvailabilityDocument;
  descriptor: CanonicalPartDescriptor;
}): PartStaffTopology {
  const stavesById = new Map(
    input.document.staves.map((s) => [String(s.id), s] as const)
  );
  const staves = input.descriptor.staffIds
    .map((id) => stavesById.get(String(id)))
    .filter((s): s is StaffDefinition => Boolean(s));
  const divisiStaves = input.descriptor.includedDivisiStaffIds
    .map((id) => stavesById.get(String(id)))
    .filter((s): s is StaffDefinition => Boolean(s));
  const divisiKeys = new Set(
    input.descriptor.includedDivisiStaffIds.map(String)
  );
  const primaryStaffIds = input.descriptor.staffIds.filter(
    (id) => !divisiKeys.has(String(id))
  );
  return {
    partId: input.descriptor.id,
    projectInstrumentId: input.descriptor.projectInstrumentId,
    staves,
    divisiStaves,
    primaryStaffIds,
  };
}

export type PartInstrumentChangeLabel = {
  changeEventId: string;
  measureId: MeasureId;
  position: Rational;
  displayLabel: string;
  registryInstrumentId: string;
  source: DisplayInstrumentResolution["source"];
};

/**
 * Instrument-change labels for a single player part at canonical anchors.
 */
export function resolvePartInstrumentChanges(input: {
  document: PartAvailabilityDocument;
  descriptor: CanonicalPartDescriptor;
  measureOrder?: ReadonlyMap<string, number>;
}): PartInstrumentChangeLabel[] {
  const topology = asTopology(input.document);
  const instrument = topology.instruments.find(
    (i) =>
      String(i.id) === String(input.descriptor.projectInstrumentId)
  );
  if (!instrument) return [];

  const doubling =
    listInstrumentDoublings(topology).find(
      (d) => String(d.projectInstrumentId) === String(instrument.id)
    ) ?? null;
  const changes = listInstrumentChanges(topology).filter(
    (c) => String(c.projectInstrumentId) === String(instrument.id)
  );

  return changes.map((event) => {
    const resolved = resolveDisplayInstrumentAt({
      instrument,
      doubling,
      changes,
      measureId: event.measureId,
      position: event.position,
      measureOrder: input.measureOrder,
    });
    return {
      changeEventId: String(event.id),
      measureId: event.measureId,
      position: {
        numerator: event.position.numerator,
        denominator: event.position.denominator,
      },
      displayLabel: resolved.displayLabel,
      registryInstrumentId: String(resolved.registryInstrumentId),
      source: resolved.source,
    };
  });
}

export type PartDescriptorValidationResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
};

/**
 * Validate a part descriptor against live project topology.
 */
export function validatePartDescriptor(input: {
  document: PartAvailabilityDocument;
  descriptor: CanonicalPartDescriptor;
}): PartDescriptorValidationResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const instrument = input.document.instruments.find(
    (i) => String(i.id) === String(input.descriptor.projectInstrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Part descriptor references missing instrument ${String(input.descriptor.projectInstrumentId)}`,
        [String(input.descriptor.projectInstrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const expectedId = partDescriptorIdForInstrument(instrument.id);
  if (String(input.descriptor.id) !== String(expectedId)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_COMMAND_SCOPE_INVALID,
        "error",
        `Part descriptor id mismatch: expected ${String(expectedId)}`,
        [String(input.descriptor.id)]
      )
    );
  }

  const owned = new Set(
    staffIdsForInstrument(input.document.staves, instrument.id).map(String)
  );
  for (const staffId of input.descriptor.staffIds) {
    if (!owned.has(String(staffId))) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID,
          "error",
          `Staff ${String(staffId)} is not owned by part instrument`,
          [String(staffId), String(instrument.id)]
        )
      );
    }
  }

  for (const staffId of input.descriptor.includedDivisiStaffIds) {
    if (!owned.has(String(staffId))) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID,
          "error",
          `Divisi staff ${String(staffId)} is not owned by part instrument`,
          [String(staffId), String(instrument.id)]
        )
      );
    }
  }

  if (
    input.descriptor.doublingDefinitionId &&
    !(input.document.instrumentDoublings ?? []).some(
      (d) =>
        String(d.id) === String(input.descriptor.doublingDefinitionId) &&
        String(d.projectInstrumentId) === String(instrument.id)
    )
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED,
        "error",
        `Doubling definition ${String(input.descriptor.doublingDefinitionId)} missing for part`,
        [String(input.descriptor.doublingDefinitionId)]
      )
    );
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
  };
}

function storageFamilyOfTemplate(templateKey: string): TrackFamily {
  const key = resolveCanonicalInstrumentId(templateKey);
  if (
    [
      "flute",
      "oboe",
      "clarinet",
      "bassoon",
      "piccolo",
      "english_horn",
      "bass_clarinet",
      "contrabassoon",
    ].includes(key)
  ) {
    return "woodwinds";
  }
  if (
    ["horn", "trumpet", "trombone", "tuba", "bass_trombone"].some((k) =>
      key.startsWith(k)
    )
  ) {
    return "brass";
  }
  if (
    [
      "timpani",
      "cymbal",
      "snare",
      "bass_drum",
      "triangle",
      "tubular_bells",
      "percussion",
    ].includes(key)
  ) {
    return "percussion";
  }
  return "strings";
}

/**
 * Deterministic fallback among visible, valid part descriptors.
 * Never reinserts a hidden or removed active instrument.
 */
export function pickFallbackVisiblePart(input: {
  document: PartAvailabilityDocument;
  preferredStorageFamily?: TrackFamily;
  previousScoreOrder?: number;
  /** Reject this project instrument / legacy key as the fallback target. */
  excludeInstrumentKeys?: readonly string[];
}): CanonicalPartDescriptor | null {
  const exclude = new Set(
    (input.excludeInstrumentKeys ?? []).map((k) =>
      resolveCanonicalInstrumentId(k)
    )
  );
  const descriptors = resolveCanonicalPartDescriptors(input.document).filter(
    (d) => {
      if (!d.visible) return false;
      const instrument = input.document.instruments.find(
        (i) => String(i.id) === String(d.projectInstrumentId)
      );
      if (!instrument) return false;
      const legacy = resolveCanonicalInstrumentId(
        instrument.legacyTrackId ?? instrument.templateKey
      );
      if (exclude.has(legacy) || exclude.has(String(instrument.id))) {
        return false;
      }
      return validatePartDescriptor({
        document: input.document,
        descriptor: d,
      }).ok;
    }
  );

  if (descriptors.length === 0) return null;

  const withOrder = descriptors.map((d) => {
    const instrument = input.document.instruments.find(
      (i) => String(i.id) === String(d.projectInstrumentId)
    )!;
    return { descriptor: d, instrument };
  });

  if (input.preferredStorageFamily) {
    const sameFamily = withOrder.find(
      ({ instrument }) =>
        storageFamilyOfTemplate(instrument.templateKey) ===
        input.preferredStorageFamily
    );
    if (sameFamily) return cloneCanonicalPartDescriptor(sameFamily.descriptor);
  }

  if (input.previousScoreOrder !== undefined) {
    let best = withOrder[0]!;
    let bestDistance = Math.abs(
      best.instrument.scoreOrder - input.previousScoreOrder
    );
    for (const entry of withOrder) {
      const distance = Math.abs(
        entry.instrument.scoreOrder - input.previousScoreOrder
      );
      if (distance < bestDistance) {
        best = entry;
        bestDistance = distance;
      }
    }
    return cloneCanonicalPartDescriptor(best.descriptor);
  }

  return cloneCanonicalPartDescriptor(withOrder[0]!.descriptor);
}

/**
 * Whether the active part key still refers to a visible, valid descriptor.
 */
export function isActivePartRetained(input: {
  document: PartAvailabilityDocument;
  activeInstrumentKey: string;
}): boolean {
  const active = resolveCanonicalInstrumentId(input.activeInstrumentKey);
  const descriptors = resolveCanonicalPartDescriptors(input.document);
  for (const descriptor of descriptors) {
    if (!descriptor.visible) continue;
    const instrument = input.document.instruments.find(
      (i) => String(i.id) === String(descriptor.projectInstrumentId)
    );
    if (!instrument) continue;
    const keys = [
      String(instrument.id),
      resolveCanonicalInstrumentId(instrument.templateKey),
      resolveCanonicalInstrumentId(instrument.legacyTrackId ?? instrument.templateKey),
    ];
    if (!keys.includes(active) && !keys.includes(input.activeInstrumentKey)) {
      continue;
    }
    return validatePartDescriptor({
      document: input.document,
      descriptor,
    }).ok;
  }
  return false;
}

/** Picker-facing visible descriptors in project score order. */
export function resolveVisiblePartDescriptors(
  document: PartAvailabilityDocument
): CanonicalPartDescriptor[] {
  return resolveCanonicalPartDescriptors(document).filter((d) => {
    if (!d.visible) return false;
    return validatePartDescriptor({ document, descriptor: d }).ok;
  });
}

export function legacyKeyForDescriptor(
  document: PartAvailabilityDocument,
  descriptor: CanonicalPartDescriptor
): string {
  const instrument = document.instruments.find(
    (i) => String(i.id) === String(descriptor.projectInstrumentId)
  );
  if (!instrument) return String(descriptor.projectInstrumentId);
  return resolveCanonicalInstrumentId(
    instrument.legacyTrackId ?? instrument.templateKey
  );
}

/** Re-export branded helper for callers that mint ids. */
export { asPartDescriptorId } from "./partDescriptorTypes";
