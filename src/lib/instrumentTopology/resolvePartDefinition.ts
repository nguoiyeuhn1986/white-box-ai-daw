/**
 * Phase 4.6 — Pure part catalog / projection helpers.
 * Deterministic defaults — no heuristic multi-player grouping.
 */

import type {
  InstrumentDefinition,
  InstrumentId,
  LayoutProfileId,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import { asLayoutProfileId } from "@/types/orchestralScore";
import type { LayoutProfile } from "@/lib/engravingLayoutEditing/types";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { isTwoStaffInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { PlayerId } from "@/lib/orchestralSemantics/types";
import {
  listInstrumentDoublings,
  orderedInstruments,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { partDescriptorIdForInstrument } from "./partDescriptorTypes";
import {
  clonePartDefinition,
  defaultLayoutProfileIdForPart,
  type PartDefinition,
  type PartPitchMode,
  type PartStaffSelection,
} from "./partDefinitionTypes";
import type { InstrumentDoublingDefinition } from "./doublingChangeTypes";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";

export type PartCatalogDocument = {
  instruments: readonly InstrumentDefinition[];
  staves: readonly StaffDefinition[];
  instrumentDoublings?: readonly InstrumentDoublingDefinition[];
  partDefinitions?: readonly PartDefinition[];
  layoutProfiles?: readonly LayoutProfile[];
};

export type PartProjectionResult = {
  partDefinitionId: string;
  name: string;
  shortName: string;
  playerId?: string;
  instrumentIds: string[];
  staffIds: StaffId[];
  pitchMode: PartPitchMode;
  layoutProfileId: string;
  cuePolicy: PartDefinition["cuePolicy"];
  multimeasureRestPolicy: PartDefinition["multimeasureRestPolicy"];
  instrumentChangePolicy: PartDefinition["instrumentChangePolicy"];
  ordering: number;
  /** True when projection references live topology without copied music. */
  canonicalOnly: true;
};

function staffIdsForInstrument(
  staves: readonly StaffDefinition[],
  instrumentId: InstrumentId
): StaffId[] {
  return [...staves]
    .filter((s) => String(s.instrumentId) === String(instrumentId))
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s) => s.id);
}

function instrumentIdsForPlayer(input: {
  instrument: InstrumentDefinition;
  doublings: readonly InstrumentDoublingDefinition[];
}): InstrumentId[] {
  const doubling = input.doublings.find(
    (d) => String(d.projectInstrumentId) === String(input.instrument.id)
  );
  if (!doubling) return [input.instrument.id];
  // Doubling part still owns one project instrument (player); registry
  // destinations are sounding identities, not extra project InstrumentIds.
  return [input.instrument.id];
}

/**
 * Deterministic default part catalog — one part per project instrument.
 * Never heuristically merges performers (e.g. Horns 1–2) without policy.
 */
export function buildDefaultPartDefinitions(
  document: PartCatalogDocument
): PartDefinition[] {
  const doublings = document.instrumentDoublings ?? [];
  const ordered = [...document.instruments].sort((a, b) => {
    if (a.scoreOrder !== b.scoreOrder) return a.scoreOrder - b.scoreOrder;
    return String(a.id).localeCompare(String(b.id));
  });

  return ordered.map((instrument, index) => {
    const id = partDescriptorIdForInstrument(instrument.id);
    const staffIds = staffIdsForInstrument(document.staves, instrument.id);
    const staffSelection: PartStaffSelection =
      staffIds.length > 0
        ? { kind: "allOwned" }
        : { kind: "explicit", staffIds: [] };

    return {
      id: id as unknown as PartDefinition["id"],
      name: resolvePartDisplayName({ instrument, doublings }),
      shortName: instrument.shortName,
      playerId: instrument.id as unknown as PlayerId,
      instrumentIds: instrumentIdsForPlayer({ instrument, doublings }),
      staffSelection,
      pitchMode: "written" as PartPitchMode,
      layoutProfileId: defaultLayoutProfileIdForPart(instrument.id),
      cuePolicy: { enabled: true, showLabels: true },
      multimeasureRestPolicy: { enabled: true },
      instrumentChangePolicy: { showLabels: true, showCautionary: true },
      ordering: (index + 1) * 10,
    };
  });
}

export function resolvePartDisplayName(input: {
  instrument: InstrumentDefinition;
  doublings?: readonly InstrumentDoublingDefinition[];
  part?: Pick<PartDefinition, "name"> | null;
}): string {
  if (input.part?.name?.trim()) return input.part.name.trim();
  const doubling = (input.doublings ?? []).find(
    (d) => String(d.projectInstrumentId) === String(input.instrument.id)
  );
  if (doubling && doubling.availableRegistryInstrumentIds.length > 1) {
    const secondaryLabels = doubling.availableRegistryInstrumentIds
      .filter((id) => String(id) !== String(doubling.primaryRegistryInstrumentId))
      .map((id) => {
        const catalog = getCanonicalInstrument(resolveCanonicalInstrumentId(String(id)));
        return catalog?.label ?? resolveCanonicalInstrumentId(String(id));
      });
    if (secondaryLabels.length > 0) {
      return `${input.instrument.displayName} / ${secondaryLabels.join(", ")} doubling`;
    }
  }
  return input.instrument.displayName;
}

export function resolvePartStaffSet(input: {
  part: PartDefinition;
  staves: readonly StaffDefinition[];
}): StaffId[] {
  const owned = input.part.instrumentIds.flatMap((instrumentId) =>
    staffIdsForInstrument(input.staves, instrumentId)
  );
  if (input.part.staffSelection.kind === "explicit") {
    const allowed = new Set(owned.map(String));
    return input.part.staffSelection.staffIds.filter((id) =>
      allowed.has(String(id))
    );
  }
  return owned;
}

export function resolvePartInstrumentSequence(input: {
  part: PartDefinition;
  instruments: readonly InstrumentDefinition[];
}): InstrumentDefinition[] {
  const byId = new Map(input.instruments.map((i) => [String(i.id), i] as const));
  return input.part.instrumentIds
    .map((id) => byId.get(String(id)))
    .filter((i): i is InstrumentDefinition => Boolean(i));
}

export function resolvePartLayoutProfile(input: {
  part: PartDefinition;
  layoutProfiles?: readonly LayoutProfile[] | null;
}): {
  layoutProfileId: LayoutProfileId;
  profile: LayoutProfile | null;
  source: "explicit" | "defaultReference";
} {
  const profiles = input.layoutProfiles ?? [];
  const found = profiles.find(
    (p) => String(p.id) === String(input.part.layoutProfileId)
  );
  if (found) {
    return {
      layoutProfileId: found.id,
      profile: found,
      source: "explicit",
    };
  }
  const byInstrument = profiles.find((p) => {
    if (p.target.type !== "part") return false;
    const targetInstrumentId = p.target.projectInstrumentId;
    return input.part.instrumentIds.some(
      (id) => String(targetInstrumentId) === String(id)
    );
  });
  if (byInstrument) {
    return {
      layoutProfileId: byInstrument.id,
      profile: byInstrument,
      source: "explicit",
    };
  }
  return {
    layoutProfileId: asLayoutProfileId(String(input.part.layoutProfileId)),
    profile: null,
    source: "defaultReference",
  };
}

export function resolvePartProjection(input: {
  part: PartDefinition;
  document: PartCatalogDocument;
}): PartProjectionResult {
  const staffIds = resolvePartStaffSet({
    part: input.part,
    staves: input.document.staves,
  });
  const primary = resolvePartInstrumentSequence({
    part: input.part,
    instruments: input.document.instruments,
  })[0];
  return {
    partDefinitionId: String(input.part.id),
    name: input.part.name,
    shortName: input.part.shortName ?? primary?.shortName ?? input.part.name,
    playerId: input.part.playerId ? String(input.part.playerId) : undefined,
    instrumentIds: input.part.instrumentIds.map(String),
    staffIds,
    pitchMode: input.part.pitchMode,
    layoutProfileId: String(input.part.layoutProfileId),
    cuePolicy: { ...input.part.cuePolicy },
    multimeasureRestPolicy: { ...input.part.multimeasureRestPolicy },
    instrumentChangePolicy: { ...input.part.instrumentChangePolicy },
    ordering: input.part.ordering,
    canonicalOnly: true,
  };
}

/**
 * Normalize catalog: prefer persisted parts, fill missing defaults, sort by ordering.
 * Idempotent — does not remint IDs for existing parts.
 */
export function normalizePartCatalog(
  document: PartCatalogDocument
): PartDefinition[] {
  const defaults = buildDefaultPartDefinitions(document);
  const existing = [...(document.partDefinitions ?? [])].map(clonePartDefinition);
  const byId = new Map(existing.map((p) => [String(p.id), p] as const));

  for (const def of defaults) {
    if (!byId.has(String(def.id))) {
      byId.set(String(def.id), def);
    }
  }

  // Drop parts whose instruments no longer exist.
  const liveInstrumentIds = new Set(
    document.instruments.map((i) => String(i.id))
  );
  const cleaned = [...byId.values()].filter((part) =>
    part.instrumentIds.some((id) => liveInstrumentIds.has(String(id)))
  );

  cleaned.sort((a, b) => {
    if (a.ordering !== b.ordering) return a.ordering - b.ordering;
    return String(a.id).localeCompare(String(b.id));
  });

  return cleaned.map(clonePartDefinition);
}

export function isPairedStaffPartInstrument(
  instrument: InstrumentDefinition
): boolean {
  return isTwoStaffInstrument(instrument);
}

/**
 * Drop or strip part definitions that reference removed instruments.
 * Deterministic: parts with no remaining instruments are removed;
 * multi-instrument parts keep surviving instrumentIds only.
 */
export function cleanupPartDefinitionsForRemovedInstruments(input: {
  parts: readonly PartDefinition[];
  removedInstrumentIds: readonly InstrumentId[];
}): {
  nextParts: PartDefinition[];
  removedPartIds: string[];
} {
  const removed = new Set(input.removedInstrumentIds.map(String));
  const removedPartIds: string[] = [];
  const nextParts: PartDefinition[] = [];
  for (const part of input.parts) {
    const keptIds = part.instrumentIds.filter(
      (id) => !removed.has(String(id))
    );
    if (keptIds.length === 0) {
      removedPartIds.push(String(part.id));
      continue;
    }
    if (keptIds.length !== part.instrumentIds.length) {
      nextParts.push(
        clonePartDefinition({
          ...part,
          instrumentIds: keptIds,
          playerId: keptIds[0] as unknown as PlayerId,
        })
      );
      continue;
    }
    nextParts.push(clonePartDefinition(part));
  }
  return { nextParts, removedPartIds };
}

export type CurrentPartResolution = {
  partDefinitionId: string;
  projection: PartProjectionResult;
  primaryInstrumentId: string;
  /** Edits must target canonical document — never a copied part score. */
  mutatesCanonicalDocument: true;
  preservesCanonicalNoteIds: true;
};

/**
 * Resolve Current Part through PartDefinitionId (not copied track state).
 */
export function resolveCurrentPartDefinition(input: {
  partDefinitionId: string;
  document: PartCatalogDocument;
}): CurrentPartResolution | null {
  const catalog = normalizePartCatalog(input.document);
  const part = catalog.find(
    (p) => String(p.id) === String(input.partDefinitionId)
  );
  if (!part) return null;
  const projection = resolvePartProjection({ part, document: input.document });
  const primary = projection.instrumentIds[0];
  if (!primary) return null;
  return {
    partDefinitionId: String(part.id),
    projection,
    primaryInstrumentId: primary,
    mutatesCanonicalDocument: true,
    preservesCanonicalNoteIds: true,
  };
}

/**
 * Map a legacy active instrument key to a stable PartDefinitionId.
 */
export function resolvePartDefinitionIdForInstrument(
  projectInstrumentId: InstrumentId | string
): string {
  return String(partDescriptorIdForInstrument(projectInstrumentId));
}

export function topologyFromPartCatalog(
  document: PartCatalogDocument
): ScoreTopologySnapshot {
  return {
    instruments: [...document.instruments],
    staves: [...document.staves],
    groups: [],
    staffTrackMappings: [],
    instrumentDoublings: [...(document.instrumentDoublings ?? [])],
    partDefinitions: document.partDefinitions
      ? document.partDefinitions.map(clonePartDefinition)
      : undefined,
  };
}

export { orderedInstruments, listInstrumentDoublings };
