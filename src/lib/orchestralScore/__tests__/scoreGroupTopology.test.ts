import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import {
  asGroupId,
  asProjectId,
  asStaffId,
  type ScoreGroup,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { buildCinematicExpandedTemplate } from "@/lib/orchestralScore/templates/cinematicExpanded";
import {
  findScoreGroupByName,
  instrumentTemplateKeysInGroup,
  STANDARD_FAMILY_GROUP_NAMES,
  STRINGS_SECTION_TEMPLATE_KEYS,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import {
  adaptLegacyScoreGroup,
  normalizeScoreGroup,
  scoreGroupHasBarlinePolicy,
  scoreGroupHasConnector,
} from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import { validateScoreGroupTopology } from "@/lib/orchestralScore/groups/scoreGroupTopologyValidation";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { resolveEngravingGroupConnectors } from "@/lib/engraving/groupConnectorResolver";
import { resolveGroupBarlineSpans } from "@/lib/engraving/groupBarlineResolver";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";

const projectId = asProjectId("score-group-topology-test");

function buildProject(tracks = emptyTracks(), hideEmptyStaves = false) {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId,
  });
  const document = migrated.project.orchestralDocument!;
  document.layoutSettings.hideEmptyStaves = hideEmptyStaves;
  return { document, tracks: migrated.tracks };
}

describe("Phase 2B.1 standard orchestral group topology", () => {
  it("symphonyStandard has Woodwinds, Brass, Percussion, Choir, and Strings groups", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    for (const name of [
      STANDARD_FAMILY_GROUP_NAMES.woodwinds,
      STANDARD_FAMILY_GROUP_NAMES.brass,
      STANDARD_FAMILY_GROUP_NAMES.percussion,
      STANDARD_FAMILY_GROUP_NAMES.choir,
      STANDARD_FAMILY_GROUP_NAMES.strings,
    ]) {
      expect(findScoreGroupByName(built.groups, name)).toBeTruthy();
    }
  });

  it("Strings bracket spans Violin I through Contrabass", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const stringsGroup = findScoreGroupByName(
      built.groups,
      STANDARD_FAMILY_GROUP_NAMES.strings
    )!;
    const templateKeys = instrumentTemplateKeysInGroup(
      stringsGroup,
      built.instruments,
      built.staves
    );
    expect(templateKeys).toEqual([
      "violin1",
      "violin2",
      "viola",
      "cello",
      "contrabass",
    ]);
    expect(stringsGroup.staffIds.length).toBe(5);
    expect(scoreGroupHasConnector(stringsGroup, "bracket")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(stringsGroup, "group")).toBe(true);
  });

  it("Piano and Harp each have only a two-staff brace", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const piano = built.instruments.find((entry) => entry.templateKey === "piano")!;
    const harp = built.instruments.find((entry) => entry.templateKey === "harp")!;
    const pianoStaves = built.staves.filter((staff) => staff.instrumentId === piano.id);
    const harpStaves = built.staves.filter((staff) => staff.instrumentId === harp.id);

    const pianoBrace = built.groups.find(
      (group) =>
        scoreGroupHasConnector(group, "brace") &&
        group.staffIds.every((staffId) => pianoStaves.some((staff) => staff.id === staffId))
    );
    const harpBrace = built.groups.find(
      (group) =>
        scoreGroupHasConnector(group, "brace") &&
        group.staffIds.every((staffId) => harpStaves.some((staff) => staff.id === staffId))
    );

    expect(pianoBrace?.staffIds).toHaveLength(2);
    expect(harpBrace?.staffIds).toHaveLength(2);
    expect(scoreGroupHasBarlinePolicy(pianoBrace!, "none")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(harpBrace!, "none")).toBe(true);
  });

  it("family barline policy is separate from brace policy", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const stringsGroup = findScoreGroupByName(
      built.groups,
      STANDARD_FAMILY_GROUP_NAMES.strings
    )!;
    const pianoBrace = built.groups.find(
      (group) =>
        scoreGroupHasConnector(group, "brace") &&
        built.instruments.find((entry) => entry.templateKey === "piano")?.id &&
        group.staffIds.some(
          (staffId) =>
            built.staves.find((staff) => staff.id === staffId)?.instrumentId ===
            built.instruments.find((entry) => entry.templateKey === "piano")!.id
        )
    )!;

    expect(scoreGroupHasConnector(stringsGroup, "bracket")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(stringsGroup, "group")).toBe(true);
    expect(scoreGroupHasConnector(pianoBrace, "brace")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(pianoBrace, "none")).toBe(true);

    const { document, tracks } = buildProject();
    const visible = resolveVisibleStaves(document, tracks);
    const barlineSpans = resolveGroupBarlineSpans(document.groups, visible);
    const connectors = resolveEngravingGroupConnectors(document.groups, visible);

    expect(barlineSpans.some((span) => span.groupId === stringsGroup.id)).toBe(true);
    expect(connectors.some((connector) => connector.groupId === pianoBrace.id)).toBe(true);
    expect(connectors.some((connector) => connector.groupId === stringsGroup.id)).toBe(true);
    expect(
      barlineSpans.some((span) => span.groupId === pianoBrace.id)
    ).toBe(false);
  });

  it("cinematicExpanded preserves valid group topology", () => {
    const built = buildCinematicExpandedTemplate(projectId);
    const validation = validateScoreGroupTopology(
      built.groups,
      built.instruments,
      built.staves
    );
    expect(validation.valid).toBe(true);
    expect(findScoreGroupByName(built.groups, STANDARD_FAMILY_GROUP_NAMES.strings)).toBeTruthy();
    expect(findScoreGroupByName(built.groups, STANDARD_FAMILY_GROUP_NAMES.woodwinds)).toBeTruthy();
  });

  it("hide-empty filtering never creates invalid group metadata", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      })
    );
    const { document, tracks: projectTracks } = buildProject(tracks, true);
    const groupsBefore = JSON.stringify(document.groups);
    resolveVisibleStaves(document, projectTracks);
    expect(JSON.stringify(document.groups)).toBe(groupsBefore);

    const validation = validateScoreGroupTopology(
      document.groups,
      document.instruments,
      document.staves
    );
    expect(validation.valid).toBe(true);
  });

  it("Phase 2B connector and barline resolvers remain deterministic", () => {
    const { document, tracks } = buildProject();
    const visible = resolveVisibleStaves(document, tracks);
    const connectorsA = resolveEngravingGroupConnectors(document.groups, visible);
    const connectorsB = resolveEngravingGroupConnectors(document.groups, visible);
    const barlinesA = resolveGroupBarlineSpans(document.groups, visible);
    const barlinesB = resolveGroupBarlineSpans(document.groups, visible);
    const layoutA = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: visible,
      groups: document.groups,
    });
    const layoutB = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: visible,
      groups: document.groups,
    });

    expect(JSON.stringify(connectorsA)).toBe(JSON.stringify(connectorsB));
    expect(JSON.stringify(barlinesA)).toBe(JSON.stringify(barlinesB));
    expect(JSON.stringify(layoutA)).toBe(JSON.stringify(layoutB));
  });

  it("persisted documents using the previous group shape still load safely", () => {
    const legacyGroup = adaptLegacyScoreGroup({
      id: asGroupId("legacy-brace"),
      kind: "brace",
      staffIds: [asStaffId("staff-a"), asStaffId("staff-b")],
      label: "Pno.",
    });
    expect(normalizeScoreGroup(legacyGroup)).toEqual({
      id: legacyGroup.id,
      staffIds: legacyGroup.staffIds,
      name: "Pno.",
      connector: "brace",
      barlinePolicy: "none",
      family: undefined,
    });

    const legacyBarline = adaptLegacyScoreGroup({
      id: asGroupId("legacy-barline"),
      kind: "barline",
      staffIds: [asStaffId("staff-a"), asStaffId("staff-b"), asStaffId("staff-c")],
      label: "Woodwinds",
    });
    expect(normalizeScoreGroup(legacyBarline).connector).toBe("none");
    expect(normalizeScoreGroup(legacyBarline).barlinePolicy).toBe("group");

    const legacyBracket = adaptLegacyScoreGroup({
      id: asGroupId("legacy-bracket"),
      kind: "bracket",
      staffIds: [asStaffId("staff-a"), asStaffId("staff-b")],
      label: "Strings",
    });
    expect(normalizeScoreGroup(legacyBracket).connector).toBe("bracket");
    expect(normalizeScoreGroup(legacyBracket).barlinePolicy).toBe("group");
  });

  it("rejects duplicated staff IDs inside one group", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const invalidGroup: ScoreGroup = {
      id: asGroupId("duplicate-staff-group"),
      name: "Invalid",
      connector: "bracket",
      barlinePolicy: "group",
      staffIds: [
        built.staves[0]!.id,
        built.staves[0]!.id,
      ],
    };
    const validation = validateScoreGroupTopology(
      [invalidGroup],
      built.instruments,
      built.staves
    );
    expect(validation.valid).toBe(false);
    expect(
      validation.warnings.some((warning) => warning.code === "DUPLICATE_STAFF_IN_GROUP")
    ).toBe(true);
  });

  it("strings section template keys exclude harp", () => {
    expect(STRINGS_SECTION_TEMPLATE_KEYS.has("harp")).toBe(false);
    const built = buildSymphonyStandardTemplate(projectId);
    const stringsGroup = findScoreGroupByName(
      built.groups,
      STANDARD_FAMILY_GROUP_NAMES.strings
    )!;
    const templateKeys = instrumentTemplateKeysInGroup(
      stringsGroup,
      built.instruments,
      built.staves
    );
    expect(templateKeys).not.toContain("harp");
  });
});
