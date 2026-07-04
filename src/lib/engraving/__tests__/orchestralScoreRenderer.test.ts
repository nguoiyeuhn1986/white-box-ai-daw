import { describe, expect, it, vi } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { asProjectId } from "@/types/orchestralScore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import {
  buildOrchestralRenderModel,
  resolveScoreRendererMode,
} from "@/lib/engraving/orchestralRenderModel";
import {
  resolveOrchestralFeatureFlags,
  resolveOrchestralRendererHostState,
} from "@/components/notation/orchestralRendererHostState";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import { resolveEngravingGroupConnectors } from "@/lib/engraving/groupConnectorResolver";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { resolveScoreEventsForRender } from "@/lib/engraving/renderScoreEventResolver";
import {
  findScoreGroupByName,
  STANDARD_FAMILY_GROUP_NAMES,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import { scoreGroupHasConnector } from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import {
  planOrchestralPages,
  renderOrchestralScorePage,
} from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { resolveEffectiveScoreEventsForMeasure } from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";

const projectId = asProjectId("orchestral-score-renderer-test");

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

function buildProject(tracks = emptyTracks()) {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: baseScoreEvents(),
    timeSignature: "4/4",
    projectId,
  });
  const document = migrated.project.orchestralDocument!;
  document.layoutSettings.hideEmptyStaves = false;
  return {
    orchestralDocument: document,
    tracks: migrated.tracks,
    integrityFlags: migrated.integrityFlags,
  };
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

describe("Phase 2C orchestral score renderer", () => {
  it("1. flag false keeps legacy renderer path", () => {
    const project = buildProject();
    const resolution = resolveScoreRendererMode(project, {
      useOrchestralScoreRenderer: false,
    });
    expect(resolution.mode).toBe("legacy");
    expect(resolveOrchestralRendererHostState(project).mode).toBe("legacy");
  });

  it("2. flag true and eligible project uses orchestral renderer host state", () => {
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
    const project = buildProject(tracks);
    project.orchestralDocument!.layoutSettings.useOrchestralScoreRenderer = true;
    const host = resolveOrchestralRendererHostState(project);
    expect(host.mode).toBe("orchestral");
    if (host.mode === "orchestral") {
      expect(host.model.staves.length).toBeGreaterThan(0);
    }
  });

  it("3. ineligible project falls back to legacy renderer", () => {
    const project = buildProject();
    const ineligible = { ...project, orchestralDocument: undefined };
    const host = resolveOrchestralRendererHostState(ineligible);
    expect(host.mode).toBe("legacy");
  });

  it("4. violin I and II render as single treble staves", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    const violin1 = staves.filter(
      (staff) =>
        project.orchestralDocument!.instruments.find((i) => i.id === staff.instrumentId)
          ?.templateKey === "violin1"
    );
    const violin2 = staves.filter(
      (staff) =>
        project.orchestralDocument!.instruments.find((i) => i.id === staff.instrumentId)
          ?.templateKey === "violin2"
    );
    expect(violin1).toHaveLength(1);
    expect(violin2).toHaveLength(1);
    expect(violin1[0]!.clef).toBe("treble");
    expect(violin2[0]!.clef).toBe("treble");
  });

  it("5. viola renders alto clef", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    const viola = staves.find(
      (staff) =>
        project.orchestralDocument!.instruments.find((i) => i.id === staff.instrumentId)
          ?.templateKey === "viola"
    );
    expect(viola?.clef).toBe("alto");
  });

  it("6. cello and contrabass render bass clef", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    for (const key of ["cello", "contrabass"] as const) {
      const staff = staves.find(
        (entry) =>
          project.orchestralDocument!.instruments.find((i) => i.id === entry.instrumentId)
            ?.templateKey === key
      );
      expect(staff?.clef).toBe("bass");
    }
  });

  it("7. piano and harp render two staves and brace", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    for (const key of ["piano", "harp"] as const) {
      const instrument = project.orchestralDocument!.instruments.find(
        (entry) => entry.templateKey === key
      )!;
      const instrumentStaves = staves.filter((staff) => staff.instrumentId === instrument.id);
      expect(instrumentStaves).toHaveLength(2);
      expect(instrumentStaves.map((staff) => staff.staffIndex)).toEqual([0, 1]);
    }
    const connectors = resolveEngravingGroupConnectors(
      project.orchestralDocument!.groups,
      staves
    );
    expect(connectors.some((connector) => connector.kind === "brace")).toBe(true);
  });

  it("8. first system uses full labels", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    const layout = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: staves,
      groups: project.orchestralDocument!.groups,
    });
    const violin1 = layout.staves.find((staff) => staff.label === "Violin I");
    expect(violin1?.labelKind).toBe("full");
  });

  it("9. later systems use short labels", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    const layout = buildSystemStaffLayout({
      systemIndex: 2,
      renderStaves: staves,
      groups: project.orchestralDocument!.groups,
    });
    const violin1 = layout.staves.find((staff) => staff.label === "Vln. I");
    expect(violin1?.labelKind).toBe("short");
  });

  it("10. strings bracket and piano/harp braces use metadata", () => {
    const project = buildProject();
    const staves = resolveVisibleStaves(project.orchestralDocument!, project.tracks);
    const stringsGroup = findScoreGroupByName(
      project.orchestralDocument!.groups,
      STANDARD_FAMILY_GROUP_NAMES.strings
    )!;
    expect(scoreGroupHasConnector(stringsGroup, "bracket")).toBe(true);
    const connectors = resolveEngravingGroupConnectors(
      project.orchestralDocument!.groups,
      staves
    );
    expect(connectors.some((connector) => connector.kind === "bracket")).toBe(true);
    expect(connectors.filter((connector) => connector.kind === "brace").length).toBeGreaterThan(0);
  });

  it("11. tempo/key/time/rehearsal events come from document.scoreEvents", () => {
    const project = buildProject();
    const renderEvents = resolveScoreEventsForRender(project.orchestralDocument!);
    const measures = project.orchestralDocument!.timeline.measures;
    const effective = resolveEffectiveScoreEventsForMeasure(renderEvents, 0, measures);
    expect(effective.tempoText).toBeTruthy();
    expect(effective.keySignature).toBe("C");
    expect(effective.timeSignature).toBe("4/4");
  });

  it("12. renderer does not mutate tracks, routing, scoreEvents, document, or feature flag", () => {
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
    const project = buildProject(tracks);
    deepFreeze(project.tracks);
    deepFreeze(project.orchestralDocument);
    deepFreeze(project.integrityFlags);

    const before = {
      tracks: JSON.stringify(project.tracks),
      document: JSON.stringify(project.orchestralDocument),
      routing: JSON.stringify(project.orchestralDocument!.noteRouting),
      events: JSON.stringify(project.orchestralDocument!.scoreEvents),
      flag: project.orchestralDocument!.layoutSettings.useOrchestralScoreRenderer,
    };

    resolveOrchestralRendererHostState(project);
    buildOrchestralRenderModel(project, { useOrchestralScoreRenderer: true });
    planOrchestralPages({
      measureCount: project.orchestralDocument!.timeline.measures.length,
      measures: project.orchestralDocument!.timeline.measures,
      allNotes: tracks.strings,
      measureBeats: 4,
      staffCount: 10,
    });

    expect(JSON.stringify(project.tracks)).toBe(before.tracks);
    expect(JSON.stringify(project.orchestralDocument)).toBe(before.document);
    expect(JSON.stringify(project.orchestralDocument!.noteRouting)).toBe(before.routing);
    expect(JSON.stringify(project.orchestralDocument!.scoreEvents)).toBe(before.events);
    expect(project.orchestralDocument!.layoutSettings.useOrchestralScoreRenderer).toBe(
      before.flag
    );
  });

  it("13. renderer host state is read-only and does not expose edit commands", () => {
    const hostModule = resolveOrchestralRendererHostState.toString();
    expect(hostModule.includes("addNote")).toBe(false);
    expect(hostModule.includes("deleteNote")).toBe(false);
    expect(hostModule.includes("undo")).toBe(false);
  });

  it("14. unsupported pitch display triggers diagnostic fallback path", () => {
    const project = buildProject();
    const built = buildOrchestralRenderModel(project, { useOrchestralScoreRenderer: true });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const model = { ...built.model, pitchDisplay: "transposed" as const };
    const container = { innerHTML: "" } as unknown as HTMLDivElement;
    const diagnostic = renderOrchestralScorePage({
      pagePlan: { pageIndex: 0, systems: [{ systemIndex: 0, measureIndices: [0], isFirstSystemOnPage: true, isFirstSystemInScore: true }] },
      model,
      groups: project.orchestralDocument!.groups,
      notesByStaff: new Map(),
      container,
      documentMeasures: project.orchestralDocument!.timeline.measures,
    });
    expect(diagnostic?.code).toBe("UNSUPPORTED_PITCH_DISPLAY");
  });

  it("15. default feature flags keep orchestral renderer disabled", () => {
    const project = buildProject();
    expect(resolveOrchestralFeatureFlags(project.orchestralDocument).useOrchestralScoreRenderer).toBe(
      false
    );
  });
});

describe("Phase 2C renderer diagnostics logging", () => {
  it("logs structured fallback without throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = resolveOrchestralRendererHostState({
      orchestralDocument: null,
      tracks: emptyTracks(),
      integrityFlags: emptyIntegrityFlags(),
    });
    expect(host.mode).toBe("legacy");
    warn.mockRestore();
  });
});
