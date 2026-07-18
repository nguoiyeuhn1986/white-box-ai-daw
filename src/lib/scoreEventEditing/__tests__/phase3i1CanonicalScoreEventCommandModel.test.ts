/**
 * Phase 3I.1 — Canonical score-event command model.
 *
 * Contracts / validation / pure resolution only.
 * No mutation handlers. No React UI. No Phase 3I.2.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createSequentialEditingIdFactory } from "@/lib/editing/commandBus";
import {
  asCanonicalInstrumentId,
  asInstrumentChangeEventId,
  type InstrumentChangeEvent,
} from "@/lib/instrumentTopology";
import {
  ADD_CLEF_CHANGE_V1,
  ADD_NAVIGATION_MARK_V1,
  ADD_REHEARSAL_MARK_V1,
  ADD_SCORE_ANNOTATION_V1,
  CREATE_TEMPO_TRANSITION_V1,
  SCORE_EVENT_COMMAND_TYPES,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  SET_KEY_SIGNATURE_V1,
  SET_TEMPO_MARK_V1,
  SET_TIME_SIGNATURE_V1,
  compareScoreEventAnchors,
  createEmptyScoreEventChangeSet,
  createScoreEventIdFactory,
  normalizeRedundantContextEvents,
  normalizeScoreEventChangeSet,
  resolveActiveInstrumentAt,
  resolveEffectiveClefAt,
  resolveEffectiveKeyAt,
  resolveEffectiveMeterAt,
  resolveEffectiveTempoAt,
  resolveEffectiveTonalityAt,
  sortScoreEventsDeterministically,
  validateEventScope,
  validateScoreEventAnchor,
  validateScoreEventIdsUnique,
  type ScoreEventCommandContractV1,
} from "@/lib/scoreEventEditing";
import {
  asInstrumentId,
  asMeasureId,
  asScoreEventId,
  asStaffId,
  type InstrumentDefinition,
} from "@/types/orchestralScore";
import type { ScoreEvent } from "@/types/scoreEventsScoped";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const M2 = asMeasureId("m-2");
const STAFF = asStaffId("staff-vln");
const INST = asInstrumentId("inst-vln");

function measureOrder(): Map<string, number> {
  return new Map([
    [String(M0), 0],
    [String(M1), 1],
    [String(M2), 2],
  ]);
}

function baseEvent(
  // Call-site payloads omit timestamps; cast after freeze.
  partial: Record<string, unknown>
): ScoreEvent {
  return freezeDeep({
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  }) as ScoreEvent;
}

function sampleEvents(): ScoreEvent[] {
  return [
    baseEvent({
      id: asScoreEventId("meter-init"),
      type: "timeSignature",
      scope: "global",
      position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
      payload: { numerator: 4, denominator: 4 },
    }),
    baseEvent({
      id: asScoreEventId("key-init"),
      type: "keySignature",
      scope: "global",
      position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
      payload: { key: "C", fifths: 0, mode: "major" },
    }),
    baseEvent({
      id: asScoreEventId("tempo-init"),
      type: "tempo",
      scope: "global",
      position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
      payload: { bpm: 120 },
    }),
    baseEvent({
      id: asScoreEventId("clef-init"),
      type: "clef",
      scope: "staff",
      staffId: STAFF,
      position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
      payload: { clef: "treble" },
    }),
    baseEvent({
      id: asScoreEventId("meter-m1"),
      type: "timeSignature",
      scope: "global",
      position: { measureId: M1, offset: { numerator: 0, denominator: 1 } },
      payload: { numerator: 3, denominator: 4 },
    }),
    baseEvent({
      id: asScoreEventId("key-m1"),
      type: "keySignature",
      scope: "global",
      position: { measureId: M1, offset: { numerator: 0, denominator: 1 } },
      payload: { key: "G", fifths: 1, mode: "major" },
    }),
    baseEvent({
      id: asScoreEventId("tempo-m1"),
      type: "tempo",
      scope: "global",
      position: { measureId: M1, offset: { numerator: 0, denominator: 1 } },
      payload: { bpm: 90, text: "Moderato" },
    }),
    baseEvent({
      id: asScoreEventId("clef-m2"),
      type: "clef",
      scope: "staff",
      staffId: STAFF,
      position: { measureId: M2, offset: { numerator: 0, denominator: 1 } },
      payload: { clef: "alto" },
    }),
  ];
}

function fluteInstrument(): InstrumentDefinition {
  return freezeDeep({
    id: INST,
    templateKey: "flute",
    displayName: "Flute",
    shortName: "Fl.",
    family: "woodwinds",
    scoreOrder: 0,
    staffTemplates: [],
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
  });
}

describe("Phase 3I.1 canonical score-event command model", () => {
  it("1. Stable event identity independent from array index", () => {
    const events = sampleEvents();
    const shuffled = [
      events[4]!,
      events[0]!,
      events[7]!,
      events[1]!,
      events[2]!,
      events[3]!,
      events[5]!,
      events[6]!,
    ];
    expect(String(shuffled[0]!.id)).toBe("meter-m1");
    expect(String(shuffled[0]!.id)).not.toBe("0");
    expect(String(shuffled.find((e) => e.type === "tempo" && e.payload.bpm === 120)!.id)).toBe(
      "tempo-init"
    );
  });

  it("2. Deterministic event ordering", () => {
    const order = measureOrder();
    const a = sortScoreEventsDeterministically(sampleEvents(), order).map((e) =>
      String(e.id)
    );
    const b = sortScoreEventsDeterministically(
      [...sampleEvents()].reverse(),
      order
    ).map((e) => String(e.id));
    expect(a).toEqual(b);
    expect(a.indexOf("meter-init")).toBeLessThan(a.indexOf("meter-m1"));
    expect(a.indexOf("clef-init")).toBeLessThan(a.indexOf("clef-m2"));
    // Co-located: family precedence then id
    const colocated = sortScoreEventsDeterministically(
      [
        baseEvent({
          id: asScoreEventId("z-tempo"),
          type: "tempo",
          scope: "global",
          position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
          payload: { bpm: 100 },
        }),
        baseEvent({
          id: asScoreEventId("a-meter"),
          type: "timeSignature",
          scope: "global",
          position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
          payload: { numerator: 4, denominator: 4 },
        }),
      ],
      order
    );
    expect(colocated.map((e) => e.type)).toEqual(["timeSignature", "tempo"]);
  });

  it("3. Valid global event scope", () => {
    const result = validateEventScope({
      scope: { type: "global" },
      family: "tempo",
    });
    expect(result.ok).toBe(true);
    expect(
      validateEventScope({ scope: { type: "global" }, family: "keySignature" })
        .ok
    ).toBe(true);
    expect(
      validateEventScope({
        scope: { type: "global" },
        family: "rehearsalMark",
      }).ok
    ).toBe(true);
  });

  it("4. Valid staff event scope", () => {
    const result = validateEventScope({
      scope: { type: "staff", instrumentId: INST, staffId: STAFF },
      family: "clef",
      availableInstrumentIds: [INST],
      availableStaffIds: [STAFF],
      staffOwnership: new Map([[String(STAFF), String(INST)]]),
    });
    expect(result.ok).toBe(true);
  });

  it("5. Invalid staff ownership rejection", () => {
    const result = validateEventScope({
      scope: {
        type: "staff",
        instrumentId: INST,
        staffId: asStaffId("staff-other"),
      },
      family: "clef",
      availableInstrumentIds: [INST],
      availableStaffIds: [asStaffId("staff-other")],
      staffOwnership: new Map([
        [String(asStaffId("staff-other")), String(asInstrumentId("inst-other"))],
      ]),
    });
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID
      )
    ).toBe(true);
  });

  it("6. Missing measure rejection", () => {
    const result = validateScoreEventAnchor({
      measureId: asMeasureId("m-missing"),
      position: { numerator: 0, denominator: 1 },
      availableMeasureIds: [M0, M1, M2],
    });
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND
      )
    ).toBe(true);
  });

  it("7. Invalid Rational position rejection", () => {
    const negative = validateScoreEventAnchor({
      measureId: M0,
      position: { numerator: -1, denominator: 4 },
      availableMeasureIds: [M0],
    });
    expect(negative.ok).toBe(false);
    expect(
      negative.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID
      )
    ).toBe(true);

    const pastEnd = validateScoreEventAnchor({
      measureId: M0,
      position: { numerator: 1, denominator: 1 },
      availableMeasureIds: [M0],
      measureDuration: { numerator: 1, denominator: 1 },
    });
    expect(pastEnd.ok).toBe(false);
  });

  it("8. Effective meter resolution", () => {
    const events = sampleEvents();
    const atM0 = resolveEffectiveMeterAt({
      events,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM0.ok).toBe(true);
    expect(atM0.value?.numerator).toBe(4);
    expect(String(atM0.value?.eventId)).toBe("meter-init");

    const atM1 = resolveEffectiveMeterAt({
      events,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM1.value?.numerator).toBe(3);
    expect(String(atM1.value?.eventId)).toBe("meter-m1");
  });

  it("9. Effective key resolution", () => {
    const events = sampleEvents();
    const atM0 = resolveEffectiveKeyAt({
      events,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM0.value?.key).toBe("C");
    const atM1 = resolveEffectiveKeyAt({
      events,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM1.value?.key).toBe("G");
    expect(atM1.value?.fifths).toBe(1);
  });

  it("10. Effective tempo resolution", () => {
    const events = sampleEvents();
    const atM0 = resolveEffectiveTempoAt({
      events,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM0.value?.bpm).toBe(120);
    const atM1 = resolveEffectiveTempoAt({
      events,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM1.value?.bpm).toBe(90);
    expect(atM1.value?.text).toBe("Moderato");
  });

  it("11. Effective clef resolution", () => {
    const events = sampleEvents();
    const atM0 = resolveEffectiveClefAt({
      events,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
      staffId: STAFF,
    });
    expect(atM0.value?.clef).toBe("treble");
    const atM2 = resolveEffectiveClefAt({
      events,
      measureId: M2,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
      staffId: STAFF,
    });
    expect(atM2.value?.clef).toBe("alto");
  });

  it("12. Instrument-change context resolution", () => {
    const changes: InstrumentChangeEvent[] = [
      {
        id: asInstrumentChangeEventId("chg-1"),
        projectInstrumentId: INST,
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayText: "to Picc.",
      },
    ];
    const before = resolveActiveInstrumentAt({
      instrument: fluteInstrument(),
      changes,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(before.value?.source).toBe("primary");
    expect(before.value?.registryInstrumentId).toBe("flute");

    const after = resolveActiveInstrumentAt({
      instrument: fluteInstrument(),
      changes,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(after.value?.source).toBe("change");
    expect(after.value?.registryInstrumentId).toBe("piccolo");
  });

  it("13. Redundant event normalization", () => {
    const events: ScoreEvent[] = [
      ...sampleEvents().filter((e) => e.type === "timeSignature").slice(0, 1),
      baseEvent({
        id: asScoreEventId("meter-redundant"),
        type: "timeSignature",
        scope: "global",
        position: { measureId: M1, offset: { numerator: 0, denominator: 1 } },
        payload: { numerator: 4, denominator: 4 },
      }),
    ];
    const result = normalizeRedundantContextEvents(events, measureOrder());
    expect(result.removedEventIds).toContain("meter-redundant");
    expect(result.events).toHaveLength(1);
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REDUNDANT
      )
    ).toBe(true);
  });

  it("14. Duplicate ID rejection", () => {
    const events = [
      ...sampleEvents().slice(0, 1),
      baseEvent({
        id: asScoreEventId("meter-init"),
        type: "timeSignature",
        scope: "global",
        position: { measureId: M2, offset: { numerator: 0, denominator: 1 } },
        payload: { numerator: 2, denominator: 4 },
      }),
    ];
    const result = validateScoreEventIdsUnique(events);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ID_DUPLICATE
      )
    ).toBe(true);
  });

  it("15. Event ChangeSet normalization", () => {
    const empty = createEmptyScoreEventChangeSet();
    expect(empty.createdEventIds).toHaveLength(0);
    expect(empty.effectiveContextChanged).toBe(false);

    const normalized = normalizeScoreEventChangeSet({
      createdEventIds: [
        asScoreEventId("b"),
        asScoreEventId("a"),
        asScoreEventId("a"),
      ],
      affectedMeasureIds: [M1, M0],
      eventFamiliesChanged: ["tempo", "timeSignature", "tempo"],
      effectiveContextChanged: true,
      measureDurationContextChanged: true,
      systemStartSignatureChanged: true,
    });
    expect(normalized.createdEventIds.map(String)).toEqual(["a", "b"]);
    expect(normalized.affectedMeasureIds.map(String)).toEqual(["m-0", "m-1"]);
    expect(normalized.eventFamiliesChanged).toEqual([
      "tempo",
      "timeSignature",
    ]);
    expect(normalized.effectiveContextChanged).toBe(true);
    expect(normalized.measureDurationContextChanged).toBe(true);
  });

  it("16. Serializable command contracts", () => {
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(SET_TIME_SIGNATURE_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(SET_TEMPO_MARK_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(ADD_CLEF_CHANGE_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(ADD_REHEARSAL_MARK_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(ADD_NAVIGATION_MARK_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(ADD_SCORE_ANNOTATION_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toContain(CREATE_TEMPO_TRANSITION_V1);
    expect(SCORE_EVENT_COMMAND_TYPES).toHaveLength(25);

    const command: ScoreEventCommandContractV1 = {
      type: SET_TIME_SIGNATURE_V1,
      version: SCORE_EVENT_COMMAND_VERSION,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        meter: { numerator: 4, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "untilNextEvent",
        scope: { type: "global" },
      },
    };
    const parsed = JSON.parse(
      JSON.stringify(command)
    ) as ScoreEventCommandContractV1;
    expect(parsed.type).toBe(SET_TIME_SIGNATURE_V1);
    expect(parsed.version).toBe(1);
    expect(parsed.payload).toEqual(command.payload);

    const keyCmd: ScoreEventCommandContractV1 = {
      type: SET_KEY_SIGNATURE_V1,
      version: SCORE_EVENT_COMMAND_VERSION,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        key: "D",
        mode: "major",
      },
    };
    expect(JSON.parse(JSON.stringify(keyCmd)).payload.key).toBe("D");
  });

  it("17. No DOM/store/VexFlow dependencies", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
      expect(src).not.toMatch(/getBoundingClientRect|document\.createElement/);
      expect(src).not.toMatch(/from\s+["'][^"']*cache[^"']*["']/i);
    }
  });

  it("18. Input immutability", () => {
    const events = freezeDeep(sampleEvents());
    const before = JSON.stringify(events);
    sortScoreEventsDeterministically(events, measureOrder());
    normalizeRedundantContextEvents(events, measureOrder());
    resolveEffectiveMeterAt({
      events,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    validateScoreEventIdsUnique(events);
    expect(JSON.stringify(events)).toBe(before);
    expect(() => {
      (events as ScoreEvent[]).push(
        baseEvent({
          id: asScoreEventId("x"),
          type: "tempo",
          scope: "global",
          position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
          payload: { bpm: 1 },
        })
      );
    }).toThrow();
  });

  it("19. Deterministic ID factory usage", () => {
    const factoryA = createScoreEventIdFactory(
      createSequentialEditingIdFactory({ start: 1 })
    );
    const factoryB = createScoreEventIdFactory(
      createSequentialEditingIdFactory({ start: 1 })
    );
    expect(String(factoryA.nextScoreEventId())).toBe(
      String(factoryB.nextScoreEventId())
    );
    expect(String(factoryA.nextScoreEventId("tempo"))).toBe(
      String(factoryB.nextScoreEventId("tempo"))
    );
    expect(String(factoryA.nextScoreEventId())).not.toBe(
      String(createScoreEventIdFactory(
        createSequentialEditingIdFactory({ start: 1 })
      ).nextScoreEventId())
    );
  });

  it("20. No parallel event timeline introduced", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/parallelTimeline|secondScoreEvents|legacyScoreEventStore/);
      expect(src).not.toMatch(/createParallel.*Events/);
    }
    // Tonality resolves from key signature — no TonalityContextEvent type in module.
    // Tempo transitions use TempoTransitionEvent (Phase 3I.4) on the same scoreEvents owner.
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bTonalityContextEvent\b/);
    }
    const tonality = resolveEffectiveTonalityAt({
      events: sampleEvents(),
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(tonality.value?.key).toBe("G");
    expect(tonality.value?.mode).toBe("major");

    // Anchor compare uses measure order, not array index.
    expect(
      compareScoreEventAnchors(
        { measureId: M2, position: { numerator: 0, denominator: 1 } },
        { measureId: M0, position: { numerator: 0, denominator: 1 } },
        measureOrder()
      )
    ).toBeGreaterThan(0);
  });
});
