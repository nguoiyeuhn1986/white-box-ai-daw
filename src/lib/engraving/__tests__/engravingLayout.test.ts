import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import {
  asGroupId,
  asProjectId,
  type StaffId,
} from "@/types/orchestralScore";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import {
  resolveEngravingStaffOrder,
  validateEngravingStaffOrder,
  validatePairedStaffVisibility,
} from "@/lib/engraving/staffOrderResolver";
import {
  adaptLegacyScoreGroup,
  scoreGroupHasConnector,
} from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import { resolveStaffLabels } from "@/lib/engraving/staffLabelResolver";
import { resolveEngravingGroupConnectors } from "@/lib/engraving/groupConnectorResolver";
import { resolveGroupBarlineSpans } from "@/lib/engraving/groupBarlineResolver";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import { DEFAULT_UNISON_TRANSPOSITION } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";

const projectId = asProjectId("engraving-layout-test");

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

function buildDocument(tracks = emptyTracks(), hideEmptyStaves = false) {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: baseScoreEvents(),
    timeSignature: "4/4",
    projectId,
  });
  const document = migrated.project.orchestralDocument!;
  document.layoutSettings.hideEmptyStaves = hideEmptyStaves;
  return { document, tracks: migrated.tracks };
}

function visibleRenderStaves(tracks = emptyTracks(), hideEmptyStaves = false) {
  const { document, tracks: projectTracks } = buildDocument(tracks, hideEmptyStaves);
  return {
    document,
    tracks: projectTracks,
    staves: resolveVisibleStaves(document, projectTracks),
  };
}

function staffByTemplateKey(staves: RenderStaff[], templateKey: string, document: ReturnType<typeof buildDocument>["document"]) {
  const instrument = document.instruments.find((entry) => entry.templateKey === templateKey);
  expect(instrument).toBeTruthy();
  return staves.filter((staff) => staff.instrumentId === instrument!.id);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function makeRenderStaff(overrides: Partial<RenderStaff> & Pick<RenderStaff, "staffId" | "instrumentId">): RenderStaff {
  return {
    displayName: "Test",
    shortName: "Tst.",
    family: "strings",
    scoreOrder: 100,
    staffIndex: 0,
    clef: "treble",
    visible: true,
    role: "main",
    noteIds: [],
    transposition: DEFAULT_UNISON_TRANSPOSITION,
    transpositionSource: "defaultConcert",
    ...overrides,
  };
}

describe("Phase 2B engraving layout metadata", () => {
  it("1. standard orchestra order is deterministic", () => {
    const { staves } = visibleRenderStaves();
    const first = resolveEngravingStaffOrder(staves);
    const second = resolveEngravingStaffOrder([...staves].reverse());
    expect(first.map((staff) => staff.staffId)).toEqual(second.map((staff) => staff.staffId));
    for (let i = 1; i < first.length; i++) {
      const prev = first[i - 1]!;
      const next = first[i]!;
      expect(prev.scoreOrder).toBeLessThanOrEqual(next.scoreOrder);
      if (prev.scoreOrder === next.scoreOrder) {
        expect(prev.staffIndex).toBeLessThanOrEqual(next.staffIndex);
      }
    }
  });

  it("2. violin I and violin II each resolve to one treble staff", () => {
    const { document, staves } = visibleRenderStaves();
    const violin1 = staffByTemplateKey(staves, "violin1", document);
    const violin2 = staffByTemplateKey(staves, "violin2", document);
    expect(violin1).toHaveLength(1);
    expect(violin2).toHaveLength(1);
    expect(violin1[0]!.clef).toBe("treble");
    expect(violin2[0]!.clef).toBe("treble");
  });

  it("3. viola resolves to alto clef", () => {
    const { document, staves } = visibleRenderStaves();
    const viola = staffByTemplateKey(staves, "viola", document);
    expect(viola).toHaveLength(1);
    expect(viola[0]!.clef).toBe("alto");
  });

  it("4. cello and contrabass resolve to bass clef", () => {
    const { document, staves } = visibleRenderStaves();
    const cello = staffByTemplateKey(staves, "cello", document);
    const contrabass = staffByTemplateKey(staves, "contrabass", document);
    expect(cello[0]!.clef).toBe("bass");
    expect(contrabass[0]!.clef).toBe("bass");
  });

  it("5. piano resolves upper treble then lower bass", () => {
    const { document, staves } = visibleRenderStaves();
    const piano = staffByTemplateKey(staves, "piano", document).sort(
      (a, b) => a.staffIndex - b.staffIndex
    );
    expect(piano).toHaveLength(2);
    expect(piano[0]!.clef).toBe("treble");
    expect(piano[0]!.role).toBe("upper");
    expect(piano[1]!.clef).toBe("bass");
    expect(piano[1]!.role).toBe("lower");
  });

  it("6. harp resolves upper treble then lower bass", () => {
    const { document, staves } = visibleRenderStaves();
    const harp = staffByTemplateKey(staves, "harp", document).sort(
      (a, b) => a.staffIndex - b.staffIndex
    );
    expect(harp).toHaveLength(2);
    expect(harp[0]!.clef).toBe("treble");
    expect(harp[1]!.clef).toBe("bass");
  });

  it("7. first system uses full labels", () => {
    const { document, staves } = visibleRenderStaves();
    const labels = resolveStaffLabels(staves, 0);
    const violin1 = document.instruments.find((entry) => entry.templateKey === "violin1")!;
    const labeled = labels.find((entry) => entry.instrumentId === violin1.id);
    expect(labeled?.labelKind).toBe("full");
    expect(labeled?.label).toBe("Violin I");
  });

  it("8. later systems use short labels", () => {
    const { document, staves } = visibleRenderStaves();
    const labels = resolveStaffLabels(staves, 1);
    const violin1 = document.instruments.find((entry) => entry.templateKey === "violin1")!;
    const labeled = labels.find((entry) => entry.instrumentId === violin1.id);
    expect(labeled?.labelKind).toBe("short");
    expect(labeled?.label).toBe("Vln. I");
  });

  it("9. piano and harp lower staff labels are blank by default", () => {
    const { document, staves } = visibleRenderStaves();
    for (const templateKey of ["piano", "harp"] as const) {
      const labels = resolveStaffLabels(staves, 0);
      const instrument = document.instruments.find((entry) => entry.templateKey === templateKey)!;
      const instrumentLabels = labels.filter((entry) => entry.instrumentId === instrument.id);
      expect(instrumentLabels).toHaveLength(2);
      expect(instrumentLabels.find((entry) => entry.role === "upper")?.label).toBeTruthy();
      expect(instrumentLabels.find((entry) => entry.role === "lower")?.label).toBe("");
    }
  });

  it("10. piano brace spans exactly its two staves", () => {
    const { document, staves } = visibleRenderStaves();
    const piano = staffByTemplateKey(staves, "piano", document);
    const brace = document.groups.find(
      (group) =>
        scoreGroupHasConnector(group, "brace") &&
        group.staffIds.every((id) => piano.some((staff) => staff.staffId === id))
    );
    expect(brace).toBeTruthy();
    const connectors = resolveEngravingGroupConnectors(document.groups, staves);
    const pianoConnector = connectors.find((connector) => connector.groupId === brace!.id);
    expect(pianoConnector?.kind).toBe("brace");
    expect(pianoConnector?.staffIds).toHaveLength(2);
    expect(pianoConnector?.startSystemStaffIndex).toBe(
      resolveEngravingStaffOrder(staves).findIndex((staff) => staff.staffId === piano[0]!.staffId)
    );
    expect(
      pianoConnector!.endSystemStaffIndex - pianoConnector!.startSystemStaffIndex
    ).toBe(1);
  });

  it("11. string bracket spans visible string staves", () => {
    const { document, staves } = visibleRenderStaves();
    const stringStaffIds = staves
      .filter((staff) => staff.family === "strings" && staff.role !== "upper" && staff.role !== "lower")
      .map((staff) => staff.staffId);
    const bracketGroup = adaptLegacyScoreGroup({
      id: asGroupId("strings-bracket"),
      kind: "bracket",
      staffIds: stringStaffIds,
      label: "Strings",
    });
    const connectors = resolveEngravingGroupConnectors([bracketGroup, ...document.groups], staves);
    const bracket = connectors.find((connector) => connector.groupId === bracketGroup.id);
    expect(bracket?.kind).toBe("bracket");
    expect(bracket?.staffIds.length).toBeGreaterThanOrEqual(2);
    expect(bracket?.staffIds).toEqual(stringStaffIds);
  });

  it("12. hidden staves update connector spans correctly", () => {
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
    const { document, staves } = visibleRenderStaves(tracks, true);
    const stringStaffIds = staves
      .filter((staff) => staff.family === "strings" && staff.role === "main")
      .map((staff) => staff.staffId);
    expect(stringStaffIds).toHaveLength(1);
    const bracketGroup = adaptLegacyScoreGroup({
      id: asGroupId("strings-bracket-hidden"),
      kind: "bracket",
      staffIds: document.staves
        .filter((staff) => {
          const instrument = document.instruments.find((entry) => entry.id === staff.instrumentId);
          return instrument?.family === "strings" && instrument.templateKey !== "harp";
        })
        .map((staff) => staff.id),
      label: "Strings",
    });
    const connectors = resolveEngravingGroupConnectors([bracketGroup], staves);
    expect(connectors.filter((connector) => connector.groupId === bracketGroup.id)).toHaveLength(0);
  });

  it("13. non-contiguous group members do not create invalid connector spans", () => {
    const { document, staves } = visibleRenderStaves();
    const violin1 = staffByTemplateKey(staves, "violin1", document)[0]!;
    const cello = staffByTemplateKey(staves, "cello", document)[0]!;
    const bracketGroup = adaptLegacyScoreGroup({
      id: asGroupId("non-contiguous-bracket"),
      kind: "bracket",
      staffIds: [violin1.staffId, cello.staffId],
      label: "Split",
    });
    const connectors = resolveEngravingGroupConnectors([bracketGroup], staves);
    expect(connectors).toHaveLength(0);
  });

  it("14. hide-empty keeps paired staves when either contains notes", () => {
    const tracks = emptyTracks();
    tracks.woodwinds.push(
      createNote({
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const { document, staves } = visibleRenderStaves(tracks, true);
    const piano = staffByTemplateKey(staves, "piano", document);
    expect(piano).toHaveLength(2);
  });

  it("15. both empty piano staves can be hidden together", () => {
    const { document, staves } = visibleRenderStaves(emptyTracks(), true);
    const piano = staffByTemplateKey(staves, "piano", document);
    expect(piano).toHaveLength(0);
  });

  it("16. orphan lower staff is detected as invalid", () => {
    const orphanLower = makeRenderStaff({
      staffId: "staff-lower" as StaffId,
      instrumentId: "inst-piano" as RenderStaff["instrumentId"],
      role: "lower",
      staffIndex: 1,
      clef: "bass",
    });
    const validation = validatePairedStaffVisibility([orphanLower]);
    expect(validation.valid).toBe(false);
    expect(validation.warnings.some((entry) => entry.code === "ORPHAN_LOWER_STAFF")).toBe(true);
  });

  it("17. group barline spans are separate from connector metadata", () => {
    const { document, staves } = visibleRenderStaves();
    const piano = staffByTemplateKey(staves, "piano", document);
    const barlineGroup = adaptLegacyScoreGroup({
      id: asGroupId("keyboard-barline"),
      kind: "barline",
      staffIds: piano.map((staff) => staff.staffId),
      label: "Keyboard barline",
    });
    const connectors = resolveEngravingGroupConnectors([barlineGroup, ...document.groups], staves);
    const barlineSpans = resolveGroupBarlineSpans([barlineGroup], staves);
    expect(connectors.some((connector) => connector.groupId === barlineGroup.id)).toBe(false);
    expect(barlineSpans).toHaveLength(1);
    expect(barlineSpans[0]?.groupId).toBe(barlineGroup.id);
    expect(barlineSpans[0]?.staffIds).toHaveLength(2);
  });

  it("18. system layout is deterministic", () => {
    const { document, staves } = visibleRenderStaves();
    const first = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: staves,
      groups: document.groups,
    });
    const second = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: staves,
      groups: document.groups,
    });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("19. layout builder does not mutate inputs", () => {
    const { document, staves } = visibleRenderStaves();
    const groups = document.groups.map((group) => ({ ...group, staffIds: [...group.staffIds] }));
    const stavesCopy = staves.map((staff) => ({ ...staff, noteIds: [...staff.noteIds] }));
    deepFreeze(groups);
    deepFreeze(stavesCopy);

    buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: stavesCopy,
      groups,
    });

    expect(Object.isFrozen(stavesCopy)).toBe(true);
    expect(Object.isFrozen(groups)).toBe(true);
  });

  it("20. invalid group references return structured validation results", () => {
    const { staves } = visibleRenderStaves();
    const validation = validateEngravingStaffOrder(staves, [
      adaptLegacyScoreGroup({
        id: asGroupId("missing-staff-group"),
        kind: "brace",
        staffIds: ["missing-staff-id" as StaffId],
        label: "Broken",
      }),
    ]);
    expect(validation.valid).toBe(false);
    expect(
      validation.warnings.some((entry) => entry.code === "GROUP_STAFF_REFERENCE_MISSING")
    ).toBe(true);
  });
});
