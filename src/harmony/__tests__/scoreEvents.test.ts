import { describe, expect, it } from "vitest";
import {
  addKeySignatureEvent,
  addTempoEvent,
  addTimeSignatureEvent,
  ensureScoreEventsMigrated,
  findEventsStartingAtMeasure,
  getEffectiveKeyAt,
  getEffectiveScoreValuesAt,
  getEffectiveTempoAt,
  getEffectiveTimeSignatureAt,
  getRehearsalMarkAt,
  measureIndexFromId,
  migrateDefaultsToScoreEvents,
  scorePosition,
} from "@/lib/scoreEvents";

describe("scoreEvents", () => {
  it("migrates project defaults into initial events at measure 0", () => {
    const events = migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Allegro",
    });

    expect(events.tempoEvents).toHaveLength(1);
    expect(events.tempoEvents[0]?.bpm).toBe(120);
    expect(events.tempoEvents[0]?.text).toBe("Allegro");
    expect(measureIndexFromId(events.tempoEvents[0]!.position.measureId)).toBe(0);

    expect(events.keySignatureEvents[0]?.key).toBe("C");
    expect(events.timeSignatureEvents[0]).toMatchObject({
      numerator: 4,
      denominator: 4,
    });
    expect(events.clefEvents[0]?.clef).toBe("treble");
    expect(events.rehearsalMarkEvents).toHaveLength(0);
  });

  it("ensureScoreEventsMigrated preserves existing events", () => {
    const existing = addTempoEvent(
      migrateDefaultsToScoreEvents({ tempo: 120, key: "C", timeSignature: "4/4" }),
      8,
      92
    );
    const migrated = ensureScoreEventsMigrated(existing, {
      tempo: 60,
      key: "G",
      timeSignature: "3/4",
    });
    expect(migrated.tempoEvents.some((event) => event.bpm === 92)).toBe(true);
    expect(migrated.tempoEvents.some((event) => event.bpm === 120)).toBe(true);
    expect(migrated.tempoEvents).toHaveLength(2);
  });

  it("ensureScoreEventsMigrated creates defaults when score events are empty", () => {
    const migrated = ensureScoreEventsMigrated(undefined, {
      tempo: 120,
      key: "Am",
      timeSignature: "6/8",
    });
    expect(getEffectiveTempoAt(migrated, 0).bpm).toBe(120);
    expect(getEffectiveKeyAt(migrated, 0).key).toBe("Am");
    expect(getEffectiveTimeSignatureAt(migrated, 0)).toMatchObject({
      numerator: 6,
      denominator: 8,
    });
  });

  it("places events at requested measures", () => {
    let events = migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    });
    events = addTempoEvent(events, 4, 80);
    events = addKeySignatureEvent(events, 4, "G");
    events = addTimeSignatureEvent(events, 8, 3, 4);

    expect(findEventsStartingAtMeasure(events.tempoEvents, 4)).toHaveLength(1);
    expect(findEventsStartingAtMeasure(events.keySignatureEvents, 4)).toHaveLength(1);
    expect(findEventsStartingAtMeasure(events.timeSignatureEvents, 8)).toHaveLength(1);
    expect(scorePosition(4, 0).measureId).toBe("m4");
  });

  it("resolves effective values at a selected measure", () => {
    let events = migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    });
    events = addTempoEvent(events, 4, 80);
    events = addKeySignatureEvent(events, 4, "G");
    events = addTimeSignatureEvent(events, 8, 3, 4);

    expect(getEffectiveTempoAt(events, 3).bpm).toBe(120);
    expect(getEffectiveTempoAt(events, 4).bpm).toBe(80);
    expect(getEffectiveKeyAt(events, 3).key).toBe("C");
    expect(getEffectiveKeyAt(events, 4).key).toBe("G");
    expect(getEffectiveTimeSignatureAt(events, 7)).toMatchObject({
      numerator: 4,
      denominator: 4,
    });
    expect(getEffectiveTimeSignatureAt(events, 8)).toMatchObject({
      numerator: 3,
      denominator: 4,
    });

    const effective = getEffectiveScoreValuesAt(events, 4, 0, {
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    });
    expect(effective.tempo.bpm).toBe(80);
    expect(effective.keySignature.key).toBe("G");
    expect(effective.clef.clef).toBe("treble");
    expect(getRehearsalMarkAt(events, 4)).toBeNull();
  });
});
