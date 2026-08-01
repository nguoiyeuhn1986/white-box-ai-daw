import { describe, expect, it } from "vitest";
import { buildStringOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import {
  loadPersistedProject,
  serializePersistedProject,
} from "@/lib/orchestralScore/persistence/loadSave";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";

function persistedFixture() {
  const fixture = buildStringOrchestraFixture();
  return {
    schemaVersion: 1 as const,
    orchestralDocument: structuredClone(fixture.orchestralDocument),
    tracks: structuredClone(fixture.tracks),
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    measureChords: {},
    globalSettings: {
      tempo: 120,
      key: "C",
      density: 80,
      year: 2024,
      style: "symphonic" as const,
    },
    timeSignature: "4/4",
    derivedScorePositions: {},
    timelineMigrationAudit: undefined,
    integrityFlags: emptyIntegrityFlags(),
  };
}

describe("Phase 16.2 — renderer capability persistence cleanup", () => {
  it.each([true, false])("loads schema-1 documents with persisted %s", (flag) => {
    const payload = persistedFixture();
    payload.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = flag;
    const loaded = loadPersistedProject(payload);
    if (flag) {
      expect(loaded.orchestralDocument?.layoutSettings.useOrchestralScoreRenderer).toBe(true);
    }
    expect(loaded.orchestralDocument?.id).toBe(payload.orchestralDocument.id);
  });

  it("loads schema-1 documents with the field absent", () => {
    const payload = persistedFixture();
    delete payload.orchestralDocument.layoutSettings.useOrchestralScoreRenderer;
    const loaded = loadPersistedProject(payload);
    expect(loaded.orchestralDocument?.timeline.measures.map((m) => m.id)).toEqual(
      payload.orchestralDocument.timeline.measures.map((m) => m.id)
    );
    expect(loaded.orchestralDocument?.staffTrackMappings).toEqual(
      payload.orchestralDocument.staffTrackMappings
    );
  });

  it("loads malformed legacy values without making them a validation gate", () => {
    const payload = persistedFixture();
    (payload.orchestralDocument.layoutSettings as Record<string, unknown>)[
      "useOrchestralScoreRenderer"
    ] = "legacy-bad-value";
    const loaded = loadPersistedProject(payload);
    expect(loaded.orchestralDocument?.id).toBe(payload.orchestralDocument.id);
    expect(typeof loaded.orchestralDocument?.scoreEventsRevision).toBe("string");
  });

  it("preserves a full schema-1 document while omitting the deprecated field on new save", () => {
    const payload = persistedFixture();
    payload.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
    const saved = serializePersistedProject(payload);
    expect(saved.orchestralDocument?.layoutSettings).not.toHaveProperty(
      "useOrchestralScoreRenderer"
    );
    expect(saved.orchestralDocument?.instruments).toEqual(payload.orchestralDocument.instruments);
    expect(saved.orchestralDocument?.staves).toEqual(payload.orchestralDocument.staves);
    expect(saved.orchestralDocument?.noteRouting).toEqual(payload.orchestralDocument.noteRouting);
    expect(typeof saved.orchestralDocument?.scoreEventsRevision).toBe("string");
  });

  it("round-trips an empty schema-1 document without creating capability history", () => {
    const payload = persistedFixture();
    payload.tracks = { strings: [], woodwinds: [], brass: [], percussion: [] };
    payload.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const before = JSON.stringify(payload.orchestralDocument);
    const loaded = loadPersistedProject(payload);
    expect(loaded.tracks).toEqual(payload.tracks);
    expect(loaded.orchestralDocument?.timeline.measures.map((m) => m.id)).toEqual(
      payload.orchestralDocument.timeline.measures.map((m) => m.id)
    );
    expect(JSON.stringify(payload.orchestralDocument)).toBe(before);
  });
});
