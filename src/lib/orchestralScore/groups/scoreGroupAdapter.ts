import type {
  OrchestralScoreDocument,
  ScoreGroup,
  ScoreGroupBarlinePolicy,
  ScoreGroupConnector,
  ScoreGroupKind,
} from "@/types/orchestralScore";

export type NormalizedScoreGroup = {
  id: ScoreGroup["id"];
  staffIds: ScoreGroup["staffIds"];
  name: string;
  connector: ScoreGroupConnector;
  barlinePolicy: ScoreGroupBarlinePolicy;
  family?: ScoreGroup["family"];
};

function legacyKindToConnector(kind: ScoreGroupKind): ScoreGroupConnector {
  if (kind === "brace") return "brace";
  if (kind === "bracket") return "bracket";
  return "none";
}

function legacyKindToBarlinePolicy(kind: ScoreGroupKind): ScoreGroupBarlinePolicy {
  if (kind === "barline") return "group";
  if (kind === "bracket") return "group";
  return "none";
}

export function scoreGroupDisplayName(group: ScoreGroup): string {
  return group.name ?? group.label ?? group.id;
}

export function normalizeScoreGroup(group: ScoreGroup): NormalizedScoreGroup {
  const connector =
    group.connector ??
    (group.kind ? legacyKindToConnector(group.kind) : "none");
  const barlinePolicy =
    group.barlinePolicy ??
    (group.kind ? legacyKindToBarlinePolicy(group.kind) : "none");

  return {
    id: group.id,
    staffIds: group.staffIds,
    name: scoreGroupDisplayName(group),
    connector,
    barlinePolicy,
    family: group.family,
  };
}

export function normalizeScoreGroups(groups: ScoreGroup[]): NormalizedScoreGroup[] {
  return groups.map(normalizeScoreGroup);
}

export function scoreGroupHasConnector(
  group: ScoreGroup,
  connector: ScoreGroupConnector
): boolean {
  return normalizeScoreGroup(group).connector === connector;
}

export function scoreGroupHasBarlinePolicy(
  group: ScoreGroup,
  policy: ScoreGroupBarlinePolicy
): boolean {
  return normalizeScoreGroup(group).barlinePolicy === policy;
}

export function materializeLegacyScoreGroup(group: ScoreGroup): ScoreGroup {
  if (
    group.connector !== undefined &&
    group.barlinePolicy !== undefined &&
    (group.name !== undefined || group.label !== undefined)
  ) {
    return {
      ...group,
      name: group.name ?? group.label ?? group.id,
    };
  }

  if (group.kind) {
    return {
      ...adaptLegacyScoreGroup({
        id: group.id,
        staffIds: group.staffIds,
        kind: group.kind,
        label: group.label,
        name: group.name,
      }),
      family: group.family,
    };
  }

  return {
    ...group,
    name: group.name ?? group.label ?? group.id,
    connector: group.connector ?? "none",
    barlinePolicy: group.barlinePolicy ?? "none",
  };
}

export function materializeLegacyScoreGroups(groups: ScoreGroup[]): ScoreGroup[] {
  return groups.map(materializeLegacyScoreGroup);
}

export function cloneDocumentWithMaterializedScoreGroups(
  document: OrchestralScoreDocument
): OrchestralScoreDocument {
  return {
    ...document,
    groups: materializeLegacyScoreGroups(document.groups),
  };
}

export function adaptLegacyScoreGroup(
  legacy: Pick<ScoreGroup, "id" | "staffIds"> & {
    kind: ScoreGroupKind;
    label?: string;
    name?: string;
  }
): ScoreGroup {
  const connector = legacyKindToConnector(legacy.kind);
  const barlinePolicy = legacyKindToBarlinePolicy(legacy.kind);
  return {
    id: legacy.id,
    staffIds: legacy.staffIds,
    name: legacy.name ?? legacy.label ?? legacy.id,
    connector,
    barlinePolicy,
    label: legacy.label,
    kind: legacy.kind,
  };
}
