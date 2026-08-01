import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { asNoteId, asProjectId, asScoreEventId } from "@/types/orchestralScore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import {
  buildOrchestralRenderModel,
  resolveScoreRendererMode,
  type OrchestralRenderProject,
} from "@/lib/engraving/orchestralRenderModel";
import { canUseOrchestralScoreRenderer } from "@/lib/engraving/renderEligibility";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { resolveRenderGroups } from "@/lib/engraving/renderGroupResolver";
import {
  resolveNoteRenderResolution,
  resolveNotesForRender,
} from "@/lib/engraving/renderNoteResolver";
import {
  isClefEventScopedToStaff,
  resolveScoreEventsForRender,
} from "@/lib/engraving/renderScoreEventResolver";
import {
  buildOrchestralRenderRevision,
  inspectorStateRevision,
} from "@/lib/engraving/renderRevision";
import { CURRENT_HEURISTIC_VERSION } from "@/types/noteRouting";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";

const projectId = asProjectId("render-model-test");

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

function buildProject(
  tracks = emptyTracks(),
  options?: { hideEmptyStaves?: boolean }
): OrchestralRenderProject {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: baseScoreEvents(),
    timeSignature: "4/4",
    projectId,
  });

  const project: OrchestralRenderProject = {
    orchestralDocument: migrated.project.orchestralDocument ?? null,
    tracks: migrated.tracks,
    integrityFlags: migrated.integrityFlags,
  };

  if (project.orchestralDocument) {
    project.orchestralDocument.layoutSettings.hideEmptyStaves =
      options?.hideEmptyStaves ?? false;
  }

  return project;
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

describe("renderer mode resolution", () => {
  it("feature flag false always resolves to legacy mode", () => {
    const project = buildProject();
    const resolution = resolveScoreRendererMode(project, {
      useOrchestralScoreRenderer: false,
    });
    expect(resolution.mode).toBe("legacy");
    expect(resolution.eligibility.eligible).toBe(false);
    if (!resolution.eligibility.eligible) {
      expect(resolution.eligibility.reason).toBe("FEATURE_FLAG_DISABLED");
    }
  });

  it("returns orchestral mode only when flag is enabled and eligibility passes", () => {
    const project = buildProject();
    const resolution = resolveScoreRendererMode(project, {
      useOrchestralScoreRenderer: true,
    });
    expect(resolution.mode).toBe("orchestral");
    expect(resolution.eligibility.eligible).toBe(true);
  });
});

describe("render eligibility", () => {
  it("missing document returns INVALID_DOCUMENT", () => {
    const eligibility = canUseOrchestralScoreRenderer(
      { tracks: emptyTracks(), orchestralDocument: null },
      { useOrchestralScoreRenderer: true }
    );
    expect(eligibility.eligible).toBe(false);
    if (!eligibility.eligible) {
      expect(eligibility.reason).toBe("INVALID_DOCUMENT");
    }
  });

  it("timeline conflict returns TIMELINE_CONFLICT", () => {
    const project = buildProject();
    project.integrityFlags = {
      ...emptyIntegrityFlags(),
      timelineConflictNoteIds: [asNoteId("conflict-note")],
    };
    const eligibility = canUseOrchestralScoreRenderer(project, {
      useOrchestralScoreRenderer: true,
    });
    expect(eligibility.eligible).toBe(false);
    if (!eligibility.eligible) {
      expect(eligibility.reason).toBe("TIMELINE_CONFLICT");
    }
  });

  it("timeline error returns TIMELINE_ERROR", () => {
    const project = buildProject();
    project.integrityFlags = {
      ...emptyIntegrityFlags(),
      timelineErrorNoteIds: [asNoteId("error-note")],
    };
    const eligibility = canUseOrchestralScoreRenderer(project, {
      useOrchestralScoreRenderer: true,
    });
    expect(eligibility.eligible).toBe(false);
    if (!eligibility.eligible) {
      expect(eligibility.reason).toBe("TIMELINE_ERROR");
    }
  });

  it("invalid mapping returns INVALID_STAFF_MAPPING", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    document.staffTrackMappings = document.staffTrackMappings.slice(1);
    const eligibility = canUseOrchestralScoreRenderer(project, {
      useOrchestralScoreRenderer: true,
    });
    expect(eligibility.eligible).toBe(false);
    if (!eligibility.eligible) {
      expect(eligibility.reason).toBe("INVALID_STAFF_MAPPING");
    }
  });
});

describe("visible staff resolution", () => {
  it("violin I resolves to one treble staff", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const violin = document.instruments.find((i) => i.templateKey === "violin1")!;
    const staves = resolveVisibleStaves(document, project.tracks);
    const violinStaves = staves.filter((s) => s.instrumentId === violin.id);
    expect(violinStaves).toHaveLength(1);
    expect(violinStaves[0]?.clef).toBe("treble");
  });

  it("viola resolves to alto clef", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const viola = document.instruments.find((i) => i.templateKey === "viola")!;
    const staff = resolveVisibleStaves(document, project.tracks).find(
      (s) => s.instrumentId === viola.id
    );
    expect(staff?.clef).toBe("alto");
  });

  it("cello and contrabass resolve to bass clef", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const cello = document.instruments.find((i) => i.templateKey === "cello")!;
    const bass = document.instruments.find((i) => i.templateKey === "contrabass")!;
    const staves = resolveVisibleStaves(document, project.tracks);
    expect(staves.find((s) => s.instrumentId === cello.id)?.clef).toBe("bass");
    expect(staves.find((s) => s.instrumentId === bass.id)?.clef).toBe("bass");
  });

  it("piano and harp resolve to two real staves", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const piano = document.instruments.find((i) => i.templateKey === "piano")!;
    const harp = document.instruments.find((i) => i.templateKey === "harp")!;
    const staves = resolveVisibleStaves(document, project.tracks);
    expect(staves.filter((s) => s.instrumentId === piano.id)).toHaveLength(2);
    expect(staves.filter((s) => s.instrumentId === harp.id)).toHaveLength(2);
  });

  it("full score follows standard score order", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const staves = resolveVisibleStaves(document, project.tracks, {
      mode: "fullScore",
    });
    for (let i = 1; i < staves.length; i++) {
      const prev = staves[i - 1]!;
      const current = staves[i]!;
      expect(prev.scoreOrder).toBeLessThanOrEqual(current.scoreOrder);
      if (prev.scoreOrder === current.scoreOrder) {
        expect(prev.staffIndex).toBeLessThanOrEqual(current.staffIndex);
      }
    }
  });

  it("selected family includes only its family", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const staves = resolveVisibleStaves(document, project.tracks, {
      mode: "selectedFamily",
      selectedFamily: "strings",
    });
    expect(staves.length).toBeGreaterThan(0);
    expect(staves.every((s) => s.family === "strings")).toBe(true);
  });

  it("current part includes only mapped instrument staves", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const flute = document.instruments.find((i) => i.templateKey === "flute")!;
    const staves = resolveVisibleStaves(document, project.tracks, {
      mode: "currentPart",
      selectedInstrumentId: flute.id,
    });
    expect(staves.length).toBe(1);
    expect(staves[0]?.instrumentId).toBe(flute.id);
  });

  it("hide empty staves preserves piano paired structure", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        pitch: "B3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const project = buildProject(tracks, { hideEmptyStaves: true });
    const document = project.orchestralDocument!;

    const piano = document.instruments.find((i) => i.templateKey === "piano")!;
    const staves = resolveVisibleStaves(document, project.tracks);
    const pianoStaves = staves.filter((s) => s.instrumentId === piano.id);
    expect(pianoStaves).toHaveLength(2);
  });

  it("keeps an all-empty orchestral score renderable when hiding empty staves", () => {
    const project = buildProject(emptyTracks(), { hideEmptyStaves: true });
    const document = project.orchestralDocument!;
    const before = JSON.stringify(document);
    const visible = resolveVisibleStaves(document, project.tracks);

    expect(visible.length).toBeGreaterThan(0);
    expect(JSON.stringify(document)).toBe(before);
  });

  it("keeps empty piano grand-staff pairs together", () => {
    const project = buildProject(emptyTracks(), { hideEmptyStaves: true });
    const document = project.orchestralDocument!;
    const piano = document.instruments.find((instrument) => instrument.templateKey === "piano")!;
    const visible = resolveVisibleStaves(document, project.tracks);

    expect(visible.filter((staff) => staff.instrumentId === piano.id)).toHaveLength(2);
  });

  it("hides empty staves once another staff contains musical content", () => {
    const tracks = emptyTracks();
    tracks.strings.push(createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    }));
    const project = buildProject(tracks, { hideEmptyStaves: true });
    const document = project.orchestralDocument!;
    const visible = resolveVisibleStaves(document, project.tracks);

    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(document.staves.length);
  });

  it("is deterministic for a large all-empty orchestral score", () => {
    const project = getOrchestralFixture("large-orchestra");
    const document = project.orchestralDocument!;
    const first = resolveVisibleStaves(document, project.tracks).map((staff) => staff.staffId);
    const second = resolveVisibleStaves(document, project.tracks).map((staff) => staff.staffId);

    expect(first.length).toBeGreaterThan(50);
    expect(second).toEqual(first);
  });
});

describe("group resolution", () => {
  it("calculates correct connector spans", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const staves = resolveVisibleStaves(document, project.tracks);
    const groups = resolveRenderGroups(document, staves);
    const piano = document.instruments.find((i) => i.templateKey === "piano")!;
    const pianoStaffIds = staves
      .filter((s) => s.instrumentId === piano.id)
      .map((s) => s.staffId);
    const brace = groups.find(
      (g) =>
        g.type === "brace" &&
        g.staffIds.every((id) => pianoStaffIds.includes(id))
    );
    expect(brace).toBeTruthy();
    expect(brace!.endStaffIndex).toBeGreaterThanOrEqual(brace!.startStaffIndex);
    expect(brace!.staffIds).toHaveLength(2);
  });
});

describe("note and score-event resolution", () => {
  it("explicit routing wins over heuristic routing", () => {
    const tracks = emptyTracks();
    const note = createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    tracks.strings.push(note);

    const project = buildProject(tracks);
    const document = project.orchestralDocument!;
    const piano = document.instruments.find((i) => i.templateKey === "piano")!;
    const bassStaff = document.staves.find(
      (s) => s.instrumentId === piano.id && s.staffIndex === 1
    )!;

    document.noteRouting.assignments = {
      [note.id]: {
        noteId: asNoteId(note.id),
        staffId: bassStaff.id,
        origin: "explicit",
      },
    };

    const visible = resolveVisibleStaves(document, project.tracks);
    const resolution = resolveNoteRenderResolution(
      { orchestralDocument: document, tracks: project.tracks },
      visible
    );
    expect(resolution.notesByStaff.get(bassStaff.id)?.[0]?.id).toBe(note.id);
  });

  it("clef events target only their own staff", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const staff = document.staves[0]!;
    document.scoreEvents = [
      ...document.scoreEvents,
      {
        id: asScoreEventId("clef-test"),
        type: "clef",
        scope: "staff",
        staffId: staff.id,
        position: document.timeline.measures[0]!
          ? {
              measureId: document.timeline.measures[0]!.id,
              offset: { numerator: 0, denominator: 1 },
            }
          : { measureId: staff.id as never, offset: { numerator: 0, denominator: 1 } },
        payload: { clef: "bass" },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    const events = resolveScoreEventsForRender(document);
    const clef = events.find((entry) => entry.event.type === "clef");
    expect(clef?.targetStaffId).toBe(staff.id);
    expect(isClefEventScopedToStaff(clef!)).toBe(true);
  });

  it("render event order is deterministic", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    const first = resolveScoreEventsForRender(document);
    const second = resolveScoreEventsForRender(document);
    expect(first.map((e) => e.event.id)).toEqual(second.map((e) => e.event.id));
  });
});

describe("immutability and revision", () => {
  it("resolver never mutates tracks, notes, routing, document, or score events", () => {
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
    deepFreeze(project.tracks);
    deepFreeze(project.orchestralDocument);
    deepFreeze(project.integrityFlags);

    const document = project.orchestralDocument!;
    const tracksBefore = JSON.stringify(project.tracks);
    const documentBefore = JSON.stringify(document);
    const routingBefore = JSON.stringify(document.noteRouting);
    const eventsBefore = JSON.stringify(document.scoreEvents);

    const visible = resolveVisibleStaves(document, project.tracks);
    resolveNotesForRender({ orchestralDocument: document, tracks: project.tracks }, visible);
    resolveRenderGroups(document, visible);
    resolveScoreEventsForRender(document);
    buildOrchestralRenderModel(project, ORCHESTRAL_SCORE_FEATURE_FLAGS);

    expect(JSON.stringify(project.tracks)).toBe(tracksBefore);
    expect(JSON.stringify(document)).toBe(documentBefore);
    expect(JSON.stringify(document.noteRouting)).toBe(routingBefore);
    expect(JSON.stringify(document.scoreEvents)).toBe(eventsBefore);
  });

  it("revision changes for note content change", () => {
    const projectA = buildProject();
    const revisionA = buildOrchestralRenderRevision(projectA);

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
    const projectB = buildProject(tracks);
    const revisionB = buildOrchestralRenderRevision(projectB);

    expect(revisionA).not.toBe(revisionB);
  });

  it("revision does not change for unrelated inspector state", () => {
    const project = buildProject();
    const options = { mode: "fullScore" as const };
    const renderRevision = buildOrchestralRenderRevision(project, options);
    const inspectorA = inspectorStateRevision({ sidebarOpen: false });
    const inspectorB = inspectorStateRevision({ sidebarOpen: true, aiPanelOpen: true });
    expect(inspectorA).not.toBe(inspectorB);
    expect(buildOrchestralRenderRevision(project, options)).toBe(renderRevision);
  });
});

describe("orchestral render model build", () => {
  it("builds a complete model when eligible", () => {
    const tracks = emptyTracks();
    tracks.brass.push(
      createNote({
        pitch: "C5",
        duration: 1,
        velocity: 90,
        time: 0,
        instrument: "trumpet",
      })
    );
    const project = buildProject(tracks);
    const built = buildOrchestralRenderModel(project, {
      useOrchestralScoreRenderer: true,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.model.staves.length).toBeGreaterThan(0);
      expect(built.model.scoreEvents.length).toBeGreaterThan(0);
      expect(built.model.revision).toBeTruthy();
    }
  });

  it("uses heuristic routing without mutating routing state", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      })
    );
    const project = buildProject(tracks);
    const document = project.orchestralDocument!;
    const noteId = tracks.strings[0]!.id;
    document.noteRouting.assignments[noteId] = {
      noteId: asNoteId(noteId),
      staffId: document.staves.find((s) =>
        document.instruments.find((i) => i.templateKey === "violin1")?.id === s.instrumentId
      )!.id,
      origin: "heuristic",
      heuristicVersion: CURRENT_HEURISTIC_VERSION,
    };

    const built = buildOrchestralRenderModel(project, {
      useOrchestralScoreRenderer: true,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.model.warnings).toContain("HEURISTIC_STAFF_ROUTING");
    }
  });
});
