import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMusicStore } from "@/store/useMusicStore";
import { hashLegacyScoreEvents } from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";
import {
  CORRUPT_SCORE_KEY_PREFIX,
  backupCorruptPersistedPayload,
} from "@/lib/orchestralScore/persistence/corruptPayloadRecovery";
import {
  loadPersistedProject,
  safeQuickSavePayload,
  serializePersistedProject,
} from "@/lib/orchestralScore/persistence/loadSave";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { emptyTracks } from "@/types/music";
import * as validateMigration from "@/lib/orchestralScore/validation/validateMigration";

function revisionMatchesStore(): boolean {
  const { scoreEvents, orchestralDocument } = useMusicStore.getState();
  if (!orchestralDocument) return false;
  return (
    orchestralDocument.scoreEventsRevision === hashLegacyScoreEvents(scoreEvents)
  );
}

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

describe("refreshDerivedOrchestralScoreEvents", () => {
  it("materializes derived events when revision differs", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: baseScoreEvents(),
      timeSignature: "4/4",
    });
    const document = migrated.project.orchestralDocument!;
    const staleDocument = {
      ...document,
      scoreEventsRevision: "stale-revision",
      scoreEvents: [],
    };

    const result = refreshDerivedOrchestralScoreEvents({
      orchestralDocument: staleDocument,
      scoreEvents: baseScoreEvents(),
    });

    expect(result.refreshed).toBe(true);
    expect(result.orchestralDocument?.scoreEvents.length).toBeGreaterThan(0);
    expect(result.scoreEventsRevision).toBe(hashLegacyScoreEvents(baseScoreEvents()));
  });
});

describe("store derived score event synchronization", () => {
  beforeEach(() => {
    useMusicStore.setState({
      historyPast: [],
      historyFuture: [],
    });
  });

  it("adding a tempo event refreshes document.scoreEvents immediately", () => {
    const beforeCount =
      useMusicStore.getState().orchestralDocument?.scoreEvents.length ?? 0;

    useMusicStore.getState().addScoreEventAtMeasure(2, {
      kind: "tempo",
      bpm: 96,
      text: "Moderato",
    });

    const { orchestralDocument, scoreEvents } = useMusicStore.getState();
    expect(orchestralDocument?.scoreEvents.length).toBeGreaterThan(beforeCount);
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "tempo" && event.payload.bpm === 96
      )
    ).toBe(true);
    expect(revisionMatchesStore()).toBe(true);
    expect(scoreEvents.tempoEvents.some((event) => event.bpm === 96)).toBe(true);
  });

  it("updating key, time, clef, and rehearsal events refreshes derived events", () => {
    useMusicStore.getState().addScoreEventAtMeasure(1, { kind: "clef", clef: "bass" });
    useMusicStore.getState().addScoreEventAtMeasure(2, {
      kind: "rehearsalMark",
      label: "A",
    });
    useMusicStore.getState().addScoreEventAtMeasure(3, {
      kind: "timeSignature",
      numerator: 3,
      denominator: 4,
    });
    useMusicStore.getState().addScoreEventAtMeasure(4, {
      kind: "keySignature",
      key: "G",
    });

    const { scoreEvents } = useMusicStore.getState();
    const clefId = scoreEvents.clefEvents.find((event) => event.clef === "bass")!.id;
    const rehearsalId = scoreEvents.rehearsalMarkEvents.find((event) => event.label === "A")!.id;
    const meterId = scoreEvents.timeSignatureEvents.find(
      (event) => event.numerator === 3 && event.denominator === 4
    )!.id;
    const keyId = scoreEvents.keySignatureEvents.find((event) => event.key === "G")!.id;

    useMusicStore.getState().updateScoreEvent("clef", clefId, { clef: "treble" });
    useMusicStore.getState().updateScoreEvent("rehearsalMark", rehearsalId, { label: "B" });
    useMusicStore.getState().updateScoreEvent("timeSignature", meterId, {
      numerator: 6,
      denominator: 8,
    });
    useMusicStore.getState().updateScoreEvent("keySignature", keyId, { key: "D" });

    const { orchestralDocument } = useMusicStore.getState();
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "clef" && event.payload.clef === "treble"
      )
    ).toBe(true);
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "rehearsalMark" && event.payload.label === "B"
      )
    ).toBe(true);
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) =>
          event.type === "timeSignature" &&
          event.payload.numerator === 6 &&
          event.payload.denominator === 8
      )
    ).toBe(true);
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "keySignature" && event.payload.key === "D"
      )
    ).toBe(true);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("deleting an event refreshes derived events", () => {
    useMusicStore.getState().addScoreEventAtMeasure(1, {
      kind: "rehearsalMark",
      label: "Delete Me",
    });
    const rehearsalId = useMusicStore
      .getState()
      .scoreEvents.rehearsalMarkEvents.find((event) => event.label === "Delete Me")!.id;

    useMusicStore.getState().deleteScoreEvent("rehearsalMark", rehearsalId);

    const { orchestralDocument } = useMusicStore.getState();
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "rehearsalMark" && event.payload.label === "Delete Me"
      )
    ).toBe(false);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("undo refreshes derived events to match restored legacy scoreEvents", () => {
    const initialRevision = hashLegacyScoreEvents(useMusicStore.getState().scoreEvents);

    useMusicStore.getState().addScoreEventAtMeasure(1, { kind: "tempo", bpm: 140 });
    expect(revisionMatchesStore()).toBe(true);

    useMusicStore.getState().undoNotation();

    const { scoreEvents, orchestralDocument } = useMusicStore.getState();
    expect(hashLegacyScoreEvents(scoreEvents)).toBe(initialRevision);
    expect(orchestralDocument?.scoreEventsRevision).toBe(initialRevision);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("redo refreshes derived events to match restored legacy scoreEvents", () => {
    useMusicStore.getState().addScoreEventAtMeasure(1, { kind: "tempo", bpm: 150 });
    useMusicStore.getState().undoNotation();
    useMusicStore.getState().redoNotation();

    const { scoreEvents, orchestralDocument } = useMusicStore.getState();
    expect(scoreEvents.tempoEvents.some((event) => event.bpm === 150)).toBe(true);
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "tempo" && event.payload.bpm === 150
      )
    ).toBe(true);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("does not create an extra undo history entry during derived synchronization", () => {
    const historyBefore = useMusicStore.getState().historyPast.length;
    useMusicStore.getState().addScoreEventAtMeasure(1, { kind: "tempo", bpm: 132 });
    expect(useMusicStore.getState().historyPast.length).toBe(historyBefore + 1);
  });

  it("setGlobalSettings tempo mutation refreshes derived events", () => {
    useMusicStore.getState().setGlobalSettings({ tempo: 88 });
    expect(revisionMatchesStore()).toBe(true);
    expect(
      useMusicStore
        .getState()
        .orchestralDocument?.scoreEvents.some(
          (event) => event.type === "tempo" && event.payload.bpm === 88
        )
    ).toBe(true);
  });
});

describe("persistence recovery and migration atomicity", () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
      clear: () => storage.clear(),
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      get length() {
        return storage.size;
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("backs up malformed localStorage raw payload before fallback", () => {
    const raw = "{ this is not json";
    loadPersistedProject(raw);

    const backupKey = Array.from(storage.keys()).find((key) =>
      key.startsWith(CORRUPT_SCORE_KEY_PREFIX)
    );
    expect(backupKey).toBeTruthy();
    expect(storage.get(backupKey!)).toBe(raw);
  });

  it("never overwrites corrupt payload before backup succeeds", () => {
    const raw = "not-json";
    const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });

    expect(() => backupCorruptPersistedPayload(raw, "JSON parse failed")).not.toThrow();
    expect(setItem).toHaveBeenCalled();
    setItem.mockRestore();
  });

  it("failed migration does not partially persist orchestralDocument", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: baseScoreEvents(),
      timeSignature: "4/4",
    });
    const document = migrated.project.orchestralDocument!;

    vi.spyOn(validateMigration, "validatePersistedProject").mockReturnValue({
      valid: false,
      errors: ["forced validation failure"],
    });

    const payload = safeQuickSavePayload({
      tracks: emptyTracks(),
      globalSettings: migrated.project.globalSettings,
      measureChords: {},
      timeSignature: "4/4",
      scoreEvents: baseScoreEvents(),
      orchestralDocument: {
        ...document,
        scoreEventsRevision: "invalid",
      },
      derivedScorePositions: migrated.derivedScorePositions,
      integrityFlags: migrated.integrityFlags,
      timelineMigrationAudit: migrated.project.timelineMigrationAudit,
    });

    const parsed = JSON.parse(payload) as Record<string, unknown>;
    expect(parsed.orchestralDocument).toBeUndefined();
    expect(parsed.tracks).toBeTruthy();
    expect(parsed.scoreEvents).toBeTruthy();
  });

  it("valid migration persists complete project atomically", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: baseScoreEvents(),
      timeSignature: "4/4",
    });
    const project = serializePersistedProject({
      tracks: migrated.tracks,
      globalSettings: migrated.project.globalSettings,
      measureChords: {},
      timeSignature: "4/4",
      scoreEvents: baseScoreEvents(),
      orchestralDocument: migrated.project.orchestralDocument ?? null,
      derivedScorePositions: migrated.derivedScorePositions,
      integrityFlags: migrated.integrityFlags,
      timelineMigrationAudit: migrated.project.timelineMigrationAudit,
    });

    expect(project.schemaVersion).toBe(1);
    expect(project.orchestralDocument).toBeTruthy();
    expect(project.orchestralDocument?.scoreEvents.length).toBeGreaterThan(0);
    expect(project.orchestralDocument?.scoreEventsRevision).toBe(
      hashLegacyScoreEvents(baseScoreEvents())
    );
  });
});
