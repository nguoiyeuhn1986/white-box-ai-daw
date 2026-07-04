import { beforeEach, describe, expect, it } from "vitest";
import { useMusicStore } from "@/store/useMusicStore";
import { hashLegacyScoreEvents } from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import {
  applyCanonicalGlobalsPatch,
  globalSettingsMatchMeasureZero,
} from "@/lib/orchestralScore/sync/canonicalGlobalSettings";
import { getEffectiveKeyAt } from "@/lib/scoreEvents";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";

function revisionMatchesStore(): boolean {
  const { scoreEvents, orchestralDocument } = useMusicStore.getState();
  if (!orchestralDocument) return false;
  return (
    orchestralDocument.scoreEventsRevision === hashLegacyScoreEvents(scoreEvents)
  );
}

describe("applyCanonicalGlobalsPatch", () => {
  it("derives globalSettings tempo and key from measure-zero score events", () => {
    const scoreEvents = migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    });

    const result = applyCanonicalGlobalsPatch(
      {
        scoreEvents,
        globalSettings: {
          tempo: 120,
          key: "C",
          density: 80,
          year: 2024,
          style: "symphonic",
        },
        orchestralDocument: null,
      },
      { key: "G", tempo: 96 }
    );

    expect(result.globalSettings.key).toBe("G");
    expect(result.globalSettings.tempo).toBe(96);
    expect(getEffectiveKeyAt(result.scoreEvents, 0).key).toBe("G");
    expect(globalSettingsMatchMeasureZero(result.scoreEvents, result.globalSettings)).toBe(
      true
    );
  });
});

describe("store global key and tempo canonicalization", () => {
  beforeEach(() => {
    useMusicStore.setState({
      historyPast: [],
      historyFuture: [],
    });
  });

  it("changeScoreKey updates canonical legacy key event at measure 0", () => {
    useMusicStore.getState().changeScoreKey("G");

    const { scoreEvents, globalSettings } = useMusicStore.getState();
    expect(getEffectiveKeyAt(scoreEvents, 0).key).toBe("G");
    expect(globalSettings.key).toBe("G");
    expect(globalSettingsMatchMeasureZero(scoreEvents, globalSettings)).toBe(true);
  });

  it("changeScoreKey refreshes derived document score events immediately", () => {
    useMusicStore.getState().changeScoreKey("D");

    const { orchestralDocument } = useMusicStore.getState();
    expect(
      orchestralDocument?.scoreEvents.some(
        (event) => event.type === "keySignature" && event.payload.key === "D"
      )
    ).toBe(true);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("undo/redo restores effective score key and derived events for changeScoreKey", () => {
    const initialKey = useMusicStore.getState().globalSettings.key;

    useMusicStore.getState().changeScoreKey("A");
    expect(useMusicStore.getState().globalSettings.key).toBe("A");

    useMusicStore.getState().undoNotation();
    expect(useMusicStore.getState().globalSettings.key).toBe(initialKey);
    expect(
      getEffectiveKeyAt(useMusicStore.getState().scoreEvents, 0).key
    ).toBe(initialKey);
    expect(revisionMatchesStore()).toBe(true);

    useMusicStore.getState().redoNotation();
    expect(useMusicStore.getState().globalSettings.key).toBe("A");
    expect(revisionMatchesStore()).toBe(true);
  });

  it("modulateScoreTo creates a measure-0 key signature event for written score changes", () => {
    useMusicStore.getState().modulateScoreTo("G");

    const { scoreEvents, globalSettings } = useMusicStore.getState();
    expect(getEffectiveKeyAt(scoreEvents, 0).key).toBe("G");
    expect(globalSettings.key).toBe("G");
    expect(
      useMusicStore.getState().orchestralDocument?.scoreEvents.some(
        (event) => event.type === "keySignature" && event.payload.key === "G"
      )
    ).toBe(true);
  });

  it("globalSettings.key cannot silently contradict effective measure-0 key", () => {
    useMusicStore.getState().setGlobalSettings({ key: "F" });
    const { scoreEvents, globalSettings } = useMusicStore.getState();
    expect(globalSettingsMatchMeasureZero(scoreEvents, globalSettings)).toBe(true);
    expect(getEffectiveKeyAt(scoreEvents, 0).key).toBe("F");
  });

  it("setTempoWord writes canonical tempo score event at measure 0", () => {
    useMusicStore.getState().setTempoWord("Andante");

    const { scoreEvents, globalSettings } = useMusicStore.getState();
    expect(globalSettings.tempo).toBeGreaterThan(0);
    expect(globalSettingsMatchMeasureZero(scoreEvents, globalSettings)).toBe(true);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("setGlobalSettings tempo follows canonical score event rule", () => {
    useMusicStore.getState().setGlobalSettings({ tempo: 72 });

    const { scoreEvents, globalSettings } = useMusicStore.getState();
    expect(globalSettings.tempo).toBe(72);
    expect(globalSettingsMatchMeasureZero(scoreEvents, globalSettings)).toBe(true);
    expect(revisionMatchesStore()).toBe(true);
  });

  it("does not create an extra undo history entry from derived synchronization", () => {
    const historyBefore = useMusicStore.getState().historyPast.length;
    useMusicStore.getState().changeScoreKey("E");
    expect(useMusicStore.getState().historyPast.length).toBe(historyBefore + 1);
  });

  it("modulateSelection does not mutate global key without a score event", () => {
    const keyBefore = useMusicStore.getState().globalSettings.key;
    const scoreEventsBefore = useMusicStore.getState().scoreEvents;

    useMusicStore.setState({
      activeTrack: "strings",
      selectedNoteIds: [],
      tracks: {
        ...useMusicStore.getState().tracks,
        strings: [],
      },
    });

    useMusicStore.getState().modulateSelection();

    expect(useMusicStore.getState().globalSettings.key).toBe(keyBefore);
    expect(useMusicStore.getState().scoreEvents).toEqual(scoreEventsBefore);
  });
});
