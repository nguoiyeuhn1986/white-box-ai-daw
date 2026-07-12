import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Stave } from "vexflow";
import { useMusicStore } from "@/store/useMusicStore";
import {
  METER_PRESETS,
  METER_WHOLE_NOTE_DURATIONS,
  formatEffectiveTimeSignature,
  syncTimelineMetersFromScoreEvents,
  timelineMeterHash,
} from "@/lib/engraving/canonicalMeter";
import {
  resolveMeasureStartModifiers,
  resolveMeasureColumnChangeFlags,
} from "@/lib/engraving/measureStartModifiers";
import {
  TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON,
  resolveOrchestralToolbarCommandPolicy,
} from "@/lib/engraving/orchestralToolbarCommandPolicy";
import { buildOrchestralRenderRevision } from "@/lib/engraving/renderRevision";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import {
  applyEffectiveScoreEventsToStave,
  resolveSystemStartAttributes,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import { measureDurationFromTimeSignature } from "@/lib/orchestralScore/position/measureDuration";
import { formatTimeSignatureParts } from "@/lib/scoreEvents";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import {
  effectiveScoreLevelFromDocument,
  effectiveScoreLevelFromLegacyEvents,
} from "@/lib/engraving/orchestralEffectiveScoreState";
import { buildEngravedSystemPlans } from "@/lib/engraving/engravedSystemPlan";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";
import type { Note } from "@/types/music";

function projectFromStore() {
  const state = useMusicStore.getState();
  return {
    orchestralDocument: state.orchestralDocument,
    tracks: state.tracks,
    integrityFlags: state.integrityFlags ?? emptyIntegrityFlags(),
  };
}

function snapshotNoteIds(): string[] {
  const tracks = useMusicStore.getState().tracks;
  return Object.values(tracks)
    .flatMap((notes) => notes.map((n: Note) => n.id))
    .sort();
}

describe("Phase 2D.4 — canonical meter wiring / timeline / modifiers", () => {
  const presets = [
    { label: "4/4", numerator: 4, denominator: 4 },
    { label: "3/4", numerator: 3, denominator: 4 },
    { label: "2/4", numerator: 2, denominator: 4 },
    { label: "6/8", numerator: 6, denominator: 8 },
    { label: "2/2", numerator: 2, denominator: 2 },
  ] as const;

  it.each(presets)(
    "canonical meter: clicking $label produces canonical $label",
    ({ label, numerator, denominator }) => {
      useMusicStore.getState().setTimeSignature("4/4");
      useMusicStore
        .getState()
        .setTimeSignature(formatTimeSignatureParts(numerator, denominator));

      const state = useMusicStore.getState();
      expect(state.timeSignature).toBe(label);
      expect(effectiveScoreLevelFromLegacyEvents(state.scoreEvents).timeSignature).toBe(
        label
      );
      expect(
        effectiveScoreLevelFromDocument(state.orchestralDocument)?.timeSignature
      ).toBe(label);

      const m0 = state.scoreEvents.timeSignatureEvents.filter(
        (e) => e.position.measureId === "m0"
      );
      expect(m0).toHaveLength(1);
      expect(m0[0]!.numerator).toBe(numerator);
      expect(m0[0]!.denominator).toBe(denominator);

      const timelineTs = state.orchestralDocument?.timeline.measures[0]?.timeSignature;
      expect(timelineTs).toEqual({ numerator, denominator });
    }
  );

  it("6. toolbar active meter follows canonical (presets list + effective)", () => {
    expect(METER_PRESETS).toHaveLength(5);
    useMusicStore.getState().setTimeSignature("6/8");
    const effective = effectiveScoreLevelFromLegacyEvents(
      useMusicStore.getState().scoreEvents
    ).timeSignature;
    expect(effective).toBe("6/8");
    const activeLabels = METER_PRESETS.map((p) =>
      formatTimeSignatureParts(p.numerator, p.denominator)
    ).filter((label) => label === effective);
    expect(activeLabels).toEqual(["6/8"]);

    const eventsUi = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEventActions.tsx"),
      "utf8"
    );
    expect(eventsUi).toContain("data-meter-active");
    expect(eventsUi).toContain("Changes the time signature from measure 1");
    expect(eventsUi).toContain("METER_PRESETS");
  });

  it("7. no duplicate conflicting measure-0 meter events remain", () => {
    const store = useMusicStore.getState();
    store.setTimeSignature("4/4");
    store.setTimeSignature("3/4");
    store.setTimeSignature("2/4");
    const m0 = useMusicStore
      .getState()
      .scoreEvents.timeSignatureEvents.filter((e) => e.position.measureId === "m0");
    expect(m0).toHaveLength(1);
    expect(`${m0[0]!.numerator}/${m0[0]!.denominator}`).toBe("2/4");
  });

  it.each([
    ["4/4", { numerator: 1, denominator: 1 }],
    ["3/4", { numerator: 3, denominator: 4 }],
    ["2/4", { numerator: 1, denominator: 2 }],
    ["6/8", { numerator: 3, denominator: 4 }],
    ["2/2", { numerator: 1, denominator: 1 }],
  ] as const)("exact duration: %s = %j whole", (label, expected) => {
    expect(METER_WHOLE_NOTE_DURATIONS[label]).toEqual(expected);
    const [num, den] = label.split("/").map(Number) as [number, number];
    expect(measureDurationFromTimeSignature({ numerator: num, denominator: den })).toEqual(
      expected
    );
  });

  it("13-16. meter change updates timeline, revisions, and system plans", () => {
    useMusicStore.getState().setTimeSignature("4/4");
    const before = useMusicStore.getState();
    const docBefore = before.orchestralDocument!;
    const measureIdsBefore = docBefore.timeline.measures.map((m) => m.id);
    const notesBefore = snapshotNoteIds();
    const revBefore = before.orchestralDocument!.scoreEventsRevision;
    const renderBefore = buildOrchestralRenderRevision(projectFromStore());
    const meterHashBefore = timelineMeterHash(docBefore.timeline);
    const plansBefore = buildEngravedSystemPlans({
      measureCount: docBefore.timeline.measures.length,
      measures: docBefore.timeline.measures,
      allNotes: Object.values(before.tracks).flatMap((notes) => notes),
      measureBeats: 4,
      renderStaves: [],
      groups: docBefore.groups,
    });

    useMusicStore.getState().setTimeSignature("3/4");

    const after = useMusicStore.getState();
    const docAfter = after.orchestralDocument!;
    expect(docAfter.scoreEventsRevision).not.toBe(revBefore);
    expect(timelineMeterHash(docAfter.timeline)).not.toBe(meterHashBefore);
    expect(buildOrchestralRenderRevision(projectFromStore())).not.toBe(renderBefore);

    for (const measure of docAfter.timeline.measures) {
      expect(measure.timeSignature).toEqual({ numerator: 3, denominator: 4 });
    }

    const plansAfter = buildEngravedSystemPlans({
      measureCount: docAfter.timeline.measures.length,
      measures: docAfter.timeline.measures,
      allNotes: Object.values(after.tracks).flatMap((notes) => notes),
      measureBeats: 3,
      renderStaves: [],
      groups: docAfter.groups,
    });
    // Plans rebuild (new array / possibly different density boundaries).
    expect(plansAfter.length).toBeGreaterThan(0);
    expect(plansBefore.length).toBeGreaterThan(0);

    expect(docAfter.timeline.measures.map((m) => m.id)).toEqual(measureIdsBefore);
    expect(snapshotNoteIds()).toEqual(notesBefore);
  });

  it("17. Page and Continuous resolve the same meter (shared effective + policy)", () => {
    useMusicStore.getState().setTimeSignature("6/8");
    const state = useMusicStore.getState();
    const fromLegacy = effectiveScoreLevelFromLegacyEvents(state.scoreEvents);
    const fromDoc = effectiveScoreLevelFromDocument(state.orchestralDocument);
    expect(fromLegacy.timeSignature).toBe("6/8");
    expect(fromDoc?.timeSignature).toBe("6/8");

    const page = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowPageRenderer.ts"),
      "utf8"
    );
    const continuous = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowContinuousSystemRenderer.ts"),
      "utf8"
    );
    const artifact = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowSystemArtifactRenderer.ts"),
      "utf8"
    );
    expect(page).toContain("renderOrchestralSystem");
    expect(continuous).toContain("renderOrchestralSystemArtifact");
    expect(artifact).toContain("renderOrchestralSystem");
  });

  it("18-19. measure IDs stable; notes not mutated on meter change", () => {
    useMusicStore.getState().setTimeSignature("4/4");
    const ids = useMusicStore
      .getState()
      .orchestralDocument!.timeline.measures.map((m) => m.id);
    const notes = snapshotNoteIds();
    useMusicStore.getState().setTimeSignature("2/2");
    expect(
      useMusicStore.getState().orchestralDocument!.timeline.measures.map((m) => m.id)
    ).toEqual(ids);
    expect(snapshotNoteIds()).toEqual(notes);
  });

  it("20-23. first column shows clef/key/time; later column does not repeat", () => {
    const first = resolveMeasureStartModifiers({
      isFirstColumnOfSystem: true,
      clefChanged: false,
      keyChanged: false,
      timeChanged: false,
      keySignaturePolicy: "inherit",
    });
    expect(first).toEqual({
      showClef: true,
      showKeySignature: true,
      showTimeSignature: true,
    });

    const later = resolveMeasureStartModifiers({
      isFirstColumnOfSystem: false,
      clefChanged: false,
      keyChanged: false,
      timeChanged: false,
      keySignaturePolicy: "inherit",
    });
    expect(later).toEqual({
      showClef: false,
      showKeySignature: false,
      showTimeSignature: false,
    });

    const staveFirst = new Stave(10, 10, 200);
    const attrsFirst = applyEffectiveScoreEventsToStave(
      staveFirst,
      { keySignature: "G", timeSignature: "3/4", clef: "treble" },
      {
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        clefChanged: false,
        keyChanged: false,
        timeChanged: false,
      }
    );
    expect(attrsFirst.timeSignature).toBe("3/4");
    expect(attrsFirst.keySignature).toBe("G");

    const staveLater = new Stave(210, 10, 200);
    const attrsLater = applyEffectiveScoreEventsToStave(
      staveLater,
      { keySignature: "G", timeSignature: "3/4", clef: "treble" },
      {
        systemStart: false,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        clefChanged: false,
        keyChanged: false,
        timeChanged: false,
      }
    );
    expect(attrsLater.timeSignature).toBeUndefined();
    expect(attrsLater.keySignature).toBeUndefined();
  });

  it("24-26. explicit change events render modifiers in later columns", () => {
    const withClef = resolveMeasureStartModifiers({
      isFirstColumnOfSystem: false,
      clefChanged: true,
      keyChanged: false,
      timeChanged: false,
    });
    expect(withClef.showClef).toBe(true);
    expect(withClef.showKeySignature).toBe(false);
    expect(withClef.showTimeSignature).toBe(false);

    const withKey = resolveMeasureStartModifiers({
      isFirstColumnOfSystem: false,
      clefChanged: false,
      keyChanged: true,
      timeChanged: false,
      keySignaturePolicy: "inherit",
    });
    expect(withKey.showKeySignature).toBe(true);

    const withMeter = resolveMeasureStartModifiers({
      isFirstColumnOfSystem: false,
      clefChanged: false,
      keyChanged: false,
      timeChanged: true,
    });
    expect(withMeter.showTimeSignature).toBe(true);

    const flags = resolveMeasureColumnChangeFlags({
      measureOrderIndex: 2,
      documentMeasures: [
        { id: "m0" as never, order: 0 },
        { id: "m1" as never, order: 1 },
        { id: "m2" as never, order: 2 },
      ],
      renderEvents: [
        {
          effectiveAtMeasureId: "m2" as never,
          event: { type: "clef", staffId: "staff-1" as never },
        },
        {
          effectiveAtMeasureId: "m2" as never,
          event: { type: "keySignature" },
        },
        {
          effectiveAtMeasureId: "m2" as never,
          event: { type: "timeSignature" },
        },
      ],
      staffId: "staff-1" as never,
    });
    expect(flags).toEqual({
      clefChanged: true,
      keyChanged: true,
      timeChanged: true,
    });
  });

  it("27. Page and Continuous share modifier policy module", () => {
    const system = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowSystemRenderer.ts"),
      "utf8"
    );
    expect(system).toContain("resolveMeasureColumnChangeFlags");
    expect(system).toContain("clefChanged");
    const policySrc = readFileSync(
      join(process.cwd(), "src/lib/engraving/measureStartModifiers.ts"),
      "utf8"
    );
    expect(policySrc).toContain("resolveMeasureStartModifiers");
  });

  it("28-29. timpani/unpitched suppress key; pitched retain key policy", () => {
    const suppressed = resolveMeasureStartModifiers({
      isFirstColumnOfSystem: true,
      clefChanged: false,
      keyChanged: false,
      timeChanged: false,
      keySignaturePolicy: "none",
    });
    expect(suppressed.showKeySignature).toBe(false);
    expect(suppressed.showClef).toBe(true);
    expect(suppressed.showTimeSignature).toBe(true);

    const pitched = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      {
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "woodwinds",
        instrumentId: "flute",
      }
    );
    expect(pitched.keySignatureApplied).toBe(true);

    const timpani = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      {
        systemStart: true,
        lineStart: false,
        defaultClef: "percussion",
        staffClef: "percussion",
        staffRole: "percussion",
        staffFamily: "percussion",
        instrumentId: "timpani",
      }
    );
    expect(timpani.keySignatureApplied).toBe(false);
  });

  it("30-31. orchestral renderer read-only; Transposed Full Score disabled", () => {
    const live = resolveOrchestralToolbarCommandPolicy({
      orchestralFullScoreActive: true,
      renderSource: "live-score",
    });
    expect(live.policy.noteEntry).toBe("disabled");
    expect(live.policy.transposedPitch).toBe("disabled");
    expect(live.reasons.transposedPitch).toBe(
      TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON
    );

    const header = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEditorHeader.tsx"),
      "utf8"
    );
    expect(header).toContain("surface.reasons.transposedPitch");
    expect(header).toContain('dataCommandName: "transposedPitch"');
    expect(TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON).toBe(
      "Transposed Full Score is not supported yet"
    );
  });

  it("syncTimelineMetersFromScoreEvents is idempotent when already synced", () => {
    const fixture = getOrchestralFixture("string-orchestra");
    const scoreEvents = useMusicStore.getState().scoreEvents;
    const once = syncTimelineMetersFromScoreEvents(
      structuredClone(fixture.orchestralDocument),
      scoreEvents,
      "4/4"
    );
    const twice = syncTimelineMetersFromScoreEvents(once, scoreEvents, "4/4");
    expect(twice).toBe(once);
  });

  it("refreshDerived syncs timeline meters with score events", () => {
    const fixture = getOrchestralFixture("string-orchestra");
    useMusicStore.getState().setTimeSignature("6/8");
    const scoreEvents = useMusicStore.getState().scoreEvents;
    const refreshed = refreshDerivedOrchestralScoreEvents({
      orchestralDocument: structuredClone(fixture.orchestralDocument),
      scoreEvents,
    });
    expect(
      refreshed.orchestralDocument?.timeline.measures.every(
        (m) =>
          m.timeSignature?.numerator === 6 && m.timeSignature?.denominator === 8
      )
    ).toBe(true);
  });

  it("vexflowDurationFromBeats maps full-measure rests for common meters", async () => {
    const { vexflowDurationFromBeats } = await import(
      "@/lib/engraving/vexflow/vexflowMeasureRenderer"
    );
    expect(vexflowDurationFromBeats(4, true)).toBe("wr");
    expect(vexflowDurationFromBeats(3, true)).toBe("hdr");
    expect(vexflowDurationFromBeats(2, true)).toBe("hr");
    expect(vexflowDurationFromBeats(1, true)).toBe("qr");
  });
});
