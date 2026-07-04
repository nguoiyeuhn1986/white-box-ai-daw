import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import {
  asGroupId,
  asProjectId,
  type GroupId,
  type OrchestralScoreDocument,
  type ScoreGroupKind,
  type StaffId,
} from "@/types/orchestralScore";
import type { PersistedScoreProject } from "@/types/persistedScoreProject";
import { loadPersistedProject } from "@/lib/orchestralScore/persistence/loadSave";
import { validateOrchestralDocument } from "@/lib/orchestralScore/validation/validateDocument";
import { validateScoreGroupTopology } from "@/lib/orchestralScore/groups/scoreGroupTopologyValidation";
import {
  normalizeScoreGroup,
  scoreGroupHasBarlinePolicy,
  scoreGroupHasConnector,
} from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveEngravingGroupConnectors } from "@/lib/engraving/groupConnectorResolver";
import { resolveGroupBarlineSpans } from "@/lib/engraving/groupBarlineResolver";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";

const projectId = asProjectId("legacy-score-group-persistence");

type LegacyPersistedScoreGroup = {
  id: GroupId;
  kind: ScoreGroupKind;
  staffIds: StaffId[];
  label?: string;
};

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

function buildLegacyGroupPersistedProject(): {
  payload: PersistedScoreProject;
  legacyGroups: LegacyPersistedScoreGroup[];
} {
  const tracks = emptyTracks();
  tracks.woodwinds.push(
    createNote({
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    })
  );

  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: baseScoreEvents(),
    timeSignature: "4/4",
    projectId,
  });

  const document = migrated.project.orchestralDocument!;
  const piano = document.instruments.find((entry) => entry.templateKey === "piano")!;
  const woodwinds = document.groups.find((group) => group.name === "Woodwinds")!;

  const pianoStaffIds = document.staves
    .filter((staff) => staff.instrumentId === piano.id)
    .map((staff) => staff.id);
  const stringStaffIds = document.staves
    .filter((staff) => {
      const instrument = document.instruments.find((entry) => entry.id === staff.instrumentId);
      return (
        instrument?.templateKey === "violin1" ||
        instrument?.templateKey === "violin2" ||
        instrument?.templateKey === "viola" ||
        instrument?.templateKey === "cello" ||
        instrument?.templateKey === "contrabass"
      );
    })
    .map((staff) => staff.id);

  const legacyGroups: LegacyPersistedScoreGroup[] = [
    {
      id: asGroupId("legacy-brace-piano"),
      kind: "brace",
      staffIds: pianoStaffIds,
      label: "Pno.",
    },
    {
      id: woodwinds.id,
      kind: "bracket",
      staffIds: [...woodwinds.staffIds],
      label: "Woodwinds",
    },
    {
      id: asGroupId("legacy-barline-strings"),
      kind: "barline",
      staffIds: stringStaffIds,
      label: "Strings",
    },
  ];

  const orchestralDocument: OrchestralScoreDocument = {
    ...document,
    groups: legacyGroups as unknown as OrchestralScoreDocument["groups"],
  };

  const payload: PersistedScoreProject = {
    ...migrated.project,
    orchestralDocument,
  };

  return { payload, legacyGroups };
}

describe("legacy ScoreGroup persistence compatibility", () => {
  it("loads legacy kind-only groups through persistence and render pipeline", () => {
    const { payload, legacyGroups } = buildLegacyGroupPersistedProject();
    const payloadSnapshot = structuredClone(payload);
    const serializedBefore = JSON.stringify(payloadSnapshot);

    const loaded = loadPersistedProject(payloadSnapshot);
    expect(JSON.stringify(payloadSnapshot)).toBe(serializedBefore);
    expect(payloadSnapshot.orchestralDocument?.groups).toEqual(legacyGroups);

    expect(loaded.orchestralDocument).toBeTruthy();
    const documentValidation = validateOrchestralDocument(loaded.orchestralDocument!);
    expect(documentValidation.valid).toBe(true);

    const topologyValidation = validateScoreGroupTopology(
      loaded.orchestralDocument!.groups,
      loaded.orchestralDocument!.instruments,
      loaded.orchestralDocument!.staves
    );
    expect(topologyValidation.valid).toBe(true);

    const materialized = loaded.orchestralDocument!.groups;
    const pianoBrace = materialized.find((group) => group.id === legacyGroups[0]!.id)!;
    const woodwindsBracket = materialized.find((group) => group.id === legacyGroups[1]!.id)!;
    const stringsBarline = materialized.find((group) => group.id === legacyGroups[2]!.id)!;

    expect(scoreGroupHasConnector(pianoBrace, "brace")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(pianoBrace, "none")).toBe(true);
    expect(normalizeScoreGroup(pianoBrace).connector).toBe("brace");
    expect(normalizeScoreGroup(pianoBrace).barlinePolicy).toBe("none");

    expect(scoreGroupHasConnector(woodwindsBracket, "bracket")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(woodwindsBracket, "group")).toBe(true);

    expect(scoreGroupHasConnector(stringsBarline, "none")).toBe(true);
    expect(scoreGroupHasBarlinePolicy(stringsBarline, "group")).toBe(true);
    expect(normalizeScoreGroup(stringsBarline).connector).toBe("none");
    expect(normalizeScoreGroup(stringsBarline).barlinePolicy).toBe("group");

    const renderProject = {
      orchestralDocument: loaded.orchestralDocument,
      tracks: loaded.tracks,
      integrityFlags: loaded.integrityFlags ?? emptyIntegrityFlags(),
    };

    const built = buildOrchestralRenderModel(renderProject, {
      useOrchestralScoreRenderer: true,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const builtAgain = buildOrchestralRenderModel(renderProject, {
      useOrchestralScoreRenderer: true,
    });
    expect(builtAgain.ok).toBe(true);
    if (!builtAgain.ok) return;

    expect(JSON.stringify(built.model.groups)).toBe(JSON.stringify(builtAgain.model.groups));

    const visible = resolveVisibleStaves(loaded.orchestralDocument!, loaded.tracks);
    const connectorsA = resolveEngravingGroupConnectors(
      loaded.orchestralDocument!.groups,
      visible
    );
    const connectorsB = resolveEngravingGroupConnectors(
      loaded.orchestralDocument!.groups,
      visible
    );
    const barlinesA = resolveGroupBarlineSpans(loaded.orchestralDocument!.groups, visible);
    const barlinesB = resolveGroupBarlineSpans(loaded.orchestralDocument!.groups, visible);

    expect(JSON.stringify(connectorsA)).toBe(JSON.stringify(connectorsB));
    expect(JSON.stringify(barlinesA)).toBe(JSON.stringify(barlinesB));
  });

  it("loads legacy kind-only groups from serialized JSON without mutating source raw", () => {
    const { payload } = buildLegacyGroupPersistedProject();
    const raw = JSON.stringify(payload);
    const rawBefore = raw;

    const loaded = loadPersistedProject(raw);
    expect(raw).toBe(rawBefore);
    expect(loaded.orchestralDocument).toBeTruthy();
    expect(validateOrchestralDocument(loaded.orchestralDocument!).valid).toBe(true);
  });
});
