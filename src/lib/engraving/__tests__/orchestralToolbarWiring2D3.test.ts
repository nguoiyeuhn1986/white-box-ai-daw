import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useMusicStore } from "@/store/useMusicStore";
import {
  AVAILABLE_IN_CURRENT_PART_REASON,
  FIXTURE_OVERRIDE_DISABLED_REASON,
  READONLY_FULL_SCORE_REASON,
  TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON,
  resolveOrchestralToolbarCommandPolicy,
} from "@/lib/engraving/orchestralToolbarCommandPolicy";
import {
  effectiveScoreLevelFromDocument,
  effectiveScoreLevelFromLegacyEvents,
  resolveToolbarEffectiveScoreState,
} from "@/lib/engraving/orchestralEffectiveScoreState";
import { buildOrchestralRenderRevision } from "@/lib/engraving/renderRevision";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveScoreEventsForRender } from "@/lib/engraving/renderScoreEventResolver";
import {
  applyEffectiveScoreEventsToStave,
  resolveEffectiveScoreEventsForMeasure,
  resolveSystemStartAttributes,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import { Stave } from "vexflow";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";

describe("Phase 2D.3 — live toolbar wiring / command policy / invalidation", () => {
  it("1. live Full Score: changing Key updates canonical score + renderRevision", () => {
    useMusicStore.getState().setGlobalSettings({ key: "C" });
    const docBefore = useMusicStore.getState().orchestralDocument;
    expect(docBefore).toBeTruthy();
    const projectBefore = {
      orchestralDocument: docBefore,
      tracks: useMusicStore.getState().tracks,
      integrityFlags: useMusicStore.getState().integrityFlags ?? emptyIntegrityFlags(),
    };
    const revBefore = buildOrchestralRenderRevision(projectBefore);

    useMusicStore.getState().setGlobalSettings({ key: "G" });

    const state = useMusicStore.getState();
    expect(state.globalSettings.key).toBe("G");
    expect(effectiveScoreLevelFromLegacyEvents(state.scoreEvents).key).toBe("G");
    // Canonical upsert keeps a single measure-0 key (no stack desync).
    expect(
      state.scoreEvents.keySignatureEvents.filter(
        (e) => e.position.measureId === "m0"
      )
    ).toHaveLength(1);
    const effectiveDoc = effectiveScoreLevelFromDocument(state.orchestralDocument);
    expect(effectiveDoc?.key).toBe("G");

    const revAfter = buildOrchestralRenderRevision({
      orchestralDocument: state.orchestralDocument,
      tracks: state.tracks,
      integrityFlags: state.integrityFlags ?? emptyIntegrityFlags(),
    });
    expect(revAfter).not.toBe(revBefore);
  });

  it("2-4. C/G/F Major resolve correct accidentals on pitched staves", () => {
    const cases: Array<{ key: string; expectApplied: boolean; label: string }> = [
      { key: "C", expectApplied: true, label: "C Major (no sharps/flats)" },
      { key: "G", expectApplied: true, label: "G Major (1 sharp)" },
      { key: "F", expectApplied: true, label: "F Major (1 flat)" },
    ];

    for (const c of cases) {
      const effective = { keySignature: c.key, timeSignature: "4/4" };
      const pitched = resolveSystemStartAttributes(effective, {
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        fallbackKeySignature: c.key,
        instrumentId: "flute",
        pitchDisplayMode: "concert",
      });
      expect(pitched.keySignature, c.label).toBe(c.key);
      expect(pitched.keySignatureApplied, c.label).toBe(c.expectApplied);
    }
  });

  it("5. Timpani / unpitched percussion still suppress key signature", () => {
    const effective = { keySignature: "G", timeSignature: "4/4" };
    const timpani = resolveSystemStartAttributes(effective, {
      systemStart: false,
      lineStart: true,
      defaultClef: "percussion",
      staffClef: "percussion",
      staffRole: "percussion",
      staffFamily: "percussion",
      fallbackKeySignature: "G",
      instrumentId: "timpani",
      pitchDisplayMode: "concert",
    });
    expect(timpani.keySignature).toBeUndefined();
    expect(timpani.keySignatureApplied).toBe(false);
    expect(timpani.suppressed).toContain("keySignature");

    const snare = resolveSystemStartAttributes(effective, {
      systemStart: true,
      lineStart: false,
      defaultClef: "percussion",
      staffClef: "percussion",
      staffRole: "percussion",
      staffFamily: "percussion",
      fallbackKeySignature: "G",
      instrumentId: "snare",
      pitchDisplayMode: "concert",
    });
    expect(snare.keySignatureApplied).toBe(false);
    expect(snare.suppressed).toContain("keySignature");
  });

  it("6-7. Dropdown / toolbar effective key derives from canonical score; no silent diverge", () => {
    useMusicStore.getState().setGlobalSettings({ key: "F" });
    const scoreEvents = useMusicStore.getState().scoreEvents;
    const live = resolveToolbarEffectiveScoreState({
      renderSource: "live-score",
      liveScoreEvents: scoreEvents,
      renderDocument: useMusicStore.getState().orchestralDocument,
    });
    expect(live.key).toBe("F");
    expect(live.key).toBe(
      effectiveScoreLevelFromLegacyEvents(scoreEvents).key
    );

    const fixture = getOrchestralFixture("classical-orchestra");
    const fixtureEffective = resolveToolbarEffectiveScoreState({
      renderSource: "fixture-override",
      liveScoreEvents: scoreEvents, // store may still be F/C
      renderDocument: fixture.orchestralDocument,
    });
    expect(fixtureEffective.key).toBe("G");
    // Must not silently use live store key under fixture.
    expect(fixtureEffective.key).not.toBe(live.key);
  });

  it("8. renderRevision changes when key changes", () => {
    const fixture = getOrchestralFixture("string-orchestra");
    const projectA = {
      orchestralDocument: fixture.orchestralDocument,
      tracks: fixture.tracks,
      integrityFlags: fixture.integrityFlags,
    };
    const revA = buildOrchestralRenderRevision(projectA);

    const scoreEvents = migrateDefaultsToScoreEvents({
      tempo: 96,
      key: "G",
      timeSignature: "4/4",
    });
    const refreshed = refreshDerivedOrchestralScoreEvents({
      orchestralDocument: structuredClone(fixture.orchestralDocument),
      scoreEvents,
    });
    const revB = buildOrchestralRenderRevision({
      orchestralDocument: refreshed.orchestralDocument,
      tracks: fixture.tracks,
      integrityFlags: fixture.integrityFlags,
    });
    expect(revB).not.toBe(revA);
    expect(effectiveScoreLevelFromDocument(refreshed.orchestralDocument)?.key).toBe(
      "G"
    );
  });

  it("9. renderRevision changes when meter changes", () => {
    const fixture = getOrchestralFixture("string-orchestra");
    const projectA = {
      orchestralDocument: fixture.orchestralDocument,
      tracks: fixture.tracks,
      integrityFlags: fixture.integrityFlags,
    };
    const revA = buildOrchestralRenderRevision(projectA);

    const scoreEvents = migrateDefaultsToScoreEvents({
      tempo: 96,
      key: "C",
      timeSignature: "3/4",
    });
    const refreshed = refreshDerivedOrchestralScoreEvents({
      orchestralDocument: structuredClone(fixture.orchestralDocument),
      scoreEvents,
    });
    const revB = buildOrchestralRenderRevision({
      orchestralDocument: refreshed.orchestralDocument,
      tracks: fixture.tracks,
      integrityFlags: fixture.integrityFlags,
    });
    expect(revB).not.toBe(revA);
    expect(
      effectiveScoreLevelFromDocument(refreshed.orchestralDocument)?.timeSignature
    ).toBe("3/4");
  });

  it("10. Fixture override: score-level controls disabled (never mismatched UI)", () => {
    const result = resolveOrchestralToolbarCommandPolicy({
      orchestralFullScoreActive: true,
      renderSource: "fixture-override",
    });
    expect(result.policy.key).toBe("disabled");
    expect(result.policy.tempo).toBe("disabled");
    expect(result.policy.meter).toBe("disabled");
    expect(result.reasons.key).toBe(FIXTURE_OVERRIDE_DISABLED_REASON);
    expect(result.policy.noteEntry).toBe("disabled");

    const fixture = getOrchestralFixture("classical-orchestra");
    const effective = effectiveScoreLevelFromDocument(fixture.orchestralDocument);
    expect(effective?.key).toBe("G");
  });

  it("11-13. Unsupported edit controls disabled; supported remain enabled", () => {
    const live = resolveOrchestralToolbarCommandPolicy({
      orchestralFullScoreActive: true,
      renderSource: "live-score",
    });
    expect(live.policy.key).toBe("enabled");
    expect(live.policy.tempo).toBe("enabled");
    expect(live.policy.meter).toBe("enabled");
    expect(live.policy.pageContinuous).toBe("enabled");
    expect(live.policy.pitchMode).toBe("enabled");
    expect(live.policy.transposedPitch).toBe("disabled");
    expect(live.reasons.transposedPitch).toBe(
      TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON
    );
    expect(live.policy.zoom).toBe("enabled");
    expect(live.policy.noteEntry).toBe("disabled");
    expect(live.policy.durationPalette).toBe("disabled");
    expect(live.policy.articulations).toBe("disabled");
    expect(live.policy.dynamics).toBe("disabled");
    expect(live.policy.clef).toBe("disabled");
    expect(live.policy.rehearsal).toBe("disabled");
    expect(live.reasons.noteEntry).toBe(AVAILABLE_IN_CURRENT_PART_REASON);
    expect(live.reasons.clef).toBe(READONLY_FULL_SCORE_REASON);

    const legacy = resolveOrchestralToolbarCommandPolicy({
      orchestralFullScoreActive: false,
      renderSource: "legacy",
    });
    expect(legacy.policy.noteEntry).toBe("enabled");
    expect(legacy.policy.key).toBe("enabled");
  });

  it("12. Disabled controls expose tooltip / reason strings in UI sources", () => {
    const events = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEventActions.tsx"),
      "utf8"
    );
    const toolbar = readFileSync(
      join(process.cwd(), "src/components/notation/NotationToolbar.tsx"),
      "utf8"
    );
    const policy = readFileSync(
      join(process.cwd(), "src/lib/engraving/orchestralToolbarCommandPolicy.ts"),
      "utf8"
    );
    expect(events).toContain("data-command-policy");
    expect(events).toContain("data-command-name");
    expect(events).toContain("data-render-source");
    expect(policy).toContain(FIXTURE_OVERRIDE_DISABLED_REASON);
    expect(policy).toContain(AVAILABLE_IN_CURRENT_PART_REASON);
    expect(policy).toContain(READONLY_FULL_SCORE_REASON);
    expect(toolbar).toContain("data-command-policy");
    expect(toolbar).toContain("data-orchestral-readonly");
  });

  it("14. Page/Continuous/zoom hooks remain present", () => {
    const header = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEditorHeader.tsx"),
      "utf8"
    );
    const toolbar = readFileSync(
      join(process.cwd(), "src/components/notation/NotationToolbar.tsx"),
      "utf8"
    );
    expect(header).toContain('dataToolbarGroup="view-mode"');
    expect(header).toContain("Fixture Override Active");
    expect(toolbar).toContain('data-toolbar-group="zoom"');
    expect(toolbar).toContain('data-command-name="zoom"');
  });

  it("classical fixture measure-0 key is G and applies to pitched stave draw path", () => {
    const fixture = getOrchestralFixture("classical-orchestra");
    const doc = fixture.orchestralDocument!;
    const renderEvents = resolveScoreEventsForRender(doc);
    const firstOrder = [...doc.timeline.measures].sort((a, b) => a.order - b.order)[0]
      .order;
    const effective = resolveEffectiveScoreEventsForMeasure(
      renderEvents,
      firstOrder,
      doc.timeline.measures
    );
    expect(effective.keySignature).toBe("G");

    const stave = new Stave(10, 10, 200);
    const attrs = applyEffectiveScoreEventsToStave(stave, effective, {
      systemStart: true,
      lineStart: false,
      defaultClef: "treble",
      staffClef: "treble",
      fallbackKeySignature: "G",
      instrumentId: "flute",
      pitchDisplayMode: "concert",
    });
    expect(attrs.keySignature).toBe("G");
    expect(attrs.keySignatureApplied).toBe(true);
  });
});
