import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildClassicalOrchestraFixture,
  buildGrandStaffFixture,
} from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import { computeSystemVerticalLayout } from "@/lib/engraving/pageViewLayout";
import {
  computeStaffLabelAnchors,
  staffCenterFromRenderedStave,
  staffGeometricCenterY,
} from "@/lib/engraving/staffLabelAnchor";
import {
  isSystemInitialColumn,
  resolveSystemStartAttributes,
  shouldSuppressSystemStartKeySignature,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

describe("Phase 2D.2 label alignment, system-start signatures, toolbar", () => {
  it("1b. rendered stave bounds drive label center when available", () => {
    const fakeStave = {
      getYForLine: (line: number) => 100 + line * 10,
    };
    expect(staffCenterFromRenderedStave(fakeStave, 0)).toBeCloseTo(120, 5);
    expect(staffCenterFromRenderedStave(null, 40)).toBeCloseTo(
      staffGeometricCenterY(40),
      5
    );
  });

  it("1. single-staff labels align to staff geometric center", () => {
    const fixture = buildClassicalOrchestraFixture();
    const built = buildOrchestralRenderModel(fixture, ENABLED, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const layout = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: built.model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const vertical = computeSystemVerticalLayout(layout.staves, 0);
    const anchors = computeStaffLabelAnchors(layout.staves, vertical.staffYs);
    const violin = layout.staves.find((s) => s.label === "Violin I");
    expect(violin).toBeTruthy();
    const anchor = anchors.find((a) => a.systemStaffIndex === violin!.systemStaffIndex);
    expect(anchor?.drawLabel).toBe(true);
    expect(anchor?.centerY).toBeCloseTo(
      staffGeometricCenterY(vertical.staffYs[violin!.systemStaffIndex]!),
      5
    );
  });

  it("2. paired-staff labels center across both staves", () => {
    const fixture = buildGrandStaffFixture();
    const built = buildOrchestralRenderModel(fixture, ENABLED, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const layout = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: built.model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const vertical = computeSystemVerticalLayout(layout.staves, 0);
    const anchors = computeStaffLabelAnchors(layout.staves, vertical.staffYs);
    const upper = layout.staves.find((s) => s.isPairedStaff && s.isFirstStaffOfInstrument);
    const lower = layout.staves.find((s) => s.isPairedStaff && s.isLastStaffOfInstrument);
    expect(upper).toBeTruthy();
    expect(lower).toBeTruthy();
    const upperAnchor = anchors.find((a) => a.systemStaffIndex === upper!.systemStaffIndex)!;
    const lowerAnchor = anchors.find((a) => a.systemStaffIndex === lower!.systemStaffIndex)!;
    expect(upperAnchor.drawLabel).toBe(true);
    expect(lowerAnchor.drawLabel).toBe(false);
    const expected =
      (staffGeometricCenterY(vertical.staffYs[upper!.systemStaffIndex]!) +
        staffGeometricCenterY(vertical.staffYs[lower!.systemStaffIndex]!)) /
      2;
    expect(upperAnchor.centerY).toBeCloseTo(expected, 5);
    expect(upper!.label.length).toBeGreaterThan(0);
    expect(lower!.label).toBe("");
  });

  it("3. short labels use the same anchor logic as full labels", () => {
    const fixture = buildClassicalOrchestraFixture();
    const built = buildOrchestralRenderModel(fixture, ENABLED, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const full = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: built.model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const short = buildSystemStaffLayout({
      systemIndex: 1,
      renderStaves: built.model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const fullYs = computeSystemVerticalLayout(full.staves, 10).staffYs;
    const shortYs = computeSystemVerticalLayout(short.staves, 10).staffYs;
    const fullAnchors = computeStaffLabelAnchors(full.staves, fullYs);
    const shortAnchors = computeStaffLabelAnchors(short.staves, shortYs);
    expect(short.staves.some((s) => s.labelKind === "short" && s.label)).toBe(true);
    for (let i = 0; i < fullAnchors.length; i++) {
      expect(shortAnchors[i]!.centerY).toBeCloseTo(fullAnchors[i]!.centerY, 5);
      expect(shortAnchors[i]!.drawLabel).toBe(fullAnchors[i]!.drawLabel);
    }
  });

  it("4-7. system-start restates clef/key/time; percussion suppresses key only", () => {
    const first = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      { systemStart: true, lineStart: false, defaultClef: "treble", staffClef: "treble" }
    );
    expect(first.restate).toBe(true);
    expect(first.clef).toBe("treble");
    expect(first.keySignature).toBe("G");
    expect(first.timeSignature).toBe("4/4");
    expect(first.missing).toEqual([]);
    expect(first.suppressed).toEqual([]);
    expect(first.keySignatureApplied).toBe(true);

    const later = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      { systemStart: false, lineStart: true, defaultClef: "bass", staffClef: "bass" }
    );
    expect(later.restate).toBe(true);
    expect(later.clef).toBe("bass");
    expect(later.keySignature).toBe("G");
    expect(later.timeSignature).toBe("4/4");
    expect(later.keySignatureApplied).toBe(true);

    const fluteLike = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      {
        systemStart: false,
        lineStart: true,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "woodwinds",
        staffRole: "main",
      }
    );
    expect(fluteLike.keySignatureApplied).toBe(true);
    expect(fluteLike.suppressed).toEqual([]);

    const pianoLike = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      {
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffRole: "upper",
        staffFamily: "keyboards",
      }
    );
    expect(pianoLike.keySignatureApplied).toBe(true);

    const timpani = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      {
        systemStart: false,
        lineStart: true,
        defaultClef: "percussion",
        staffClef: "percussion",
        staffRole: "percussion",
        staffFamily: "percussion",
        instrumentId: "timpani",
      }
    );
    expect(timpani.restate).toBe(true);
    expect(timpani.clef).toBe("percussion");
    expect(timpani.timeSignature).toBe("4/4");
    expect(timpani.keySignature).toBeUndefined();
    expect(timpani.keySignatureApplied).toBe(false);
    expect(timpani.suppressed).toEqual(["keySignature"]);
    expect(timpani.missing).toEqual([]);

    const unpitched = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      {
        systemStart: true,
        lineStart: false,
        defaultClef: "percussion",
        staffClef: "percussion",
        staffRole: "percussion",
        staffFamily: "percussion",
        instrumentId: "cymbal",
      }
    );
    expect(unpitched.keySignatureApplied).toBe(false);
    expect(unpitched.suppressed).toContain("keySignature");
    expect(unpitched.missing).not.toContain("keySignature");

    expect(
      shouldSuppressSystemStartKeySignature({
        clef: "percussion",
        role: "percussion",
        family: "percussion",
      })
    ).toBe(true);
    expect(
      shouldSuppressSystemStartKeySignature({
        clef: "treble",
        role: "main",
        family: "strings",
      })
    ).toBe(false);

    const withFallback = resolveSystemStartAttributes(
      {},
      {
        systemStart: false,
        lineStart: true,
        defaultClef: "alto",
        staffClef: "alto",
        fallbackKeySignature: "C",
        fallbackTimeSignature: "4/4",
      }
    );
    expect(withFallback.timeSignature).toBe("4/4");
    expect(withFallback.keySignature).toBe("C");
    expect(withFallback.missing).toEqual([]);

    const midMeasure = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      { systemStart: false, lineStart: false, defaultClef: "treble" }
    );
    expect(midMeasure.restate).toBe(false);
  });

  it("8. Continuous and Page share system-start attribute logic; format before draw", () => {
    expect(isSystemInitialColumn({ systemStart: true, lineStart: false })).toBe(true);
    expect(isSystemInitialColumn({ systemStart: false, lineStart: true })).toBe(true);
    expect(isSystemInitialColumn({ systemStart: false, lineStart: false })).toBe(false);

    const systemSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowSystemRenderer.ts"),
      "utf8"
    );
    const pageSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowPageRenderer.ts"),
      "utf8"
    );
    const continuousSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowContinuousSystemRenderer.ts"),
      "utf8"
    );
    const scoreEventSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowScoreEventRenderer.ts"),
      "utf8"
    );
    expect(pageSource).toContain("renderOrchestralSystem");
    expect(continuousSource).toContain("renderOrchestralSystem");
    expect(systemSource).toContain("fallbackTimeSignature");
    expect(systemSource).toContain("lineStart: isSystemInitial && !input.plan.isFirstSystemInScore");
    expect(systemSource).toContain("Stave.formatBegModifiers");
    expect(systemSource).toContain("refineLabelAnchorsFromStaves");
    expect(systemSource).toContain("SYSTEM_START_KEY_SIGNATURE_SUPPRESSED");
    expect(systemSource).toContain("reason=policy_suppress");
    expect(scoreEventSource).toContain("shouldSuppressSystemStartKeySignature");
    // formatBegModifiers must appear before stave.draw() in source order.
    const formatAt = systemSource.indexOf("Stave.formatBegModifiers");
    const drawAt = systemSource.indexOf("stave.setContext(input.ctx).draw()");
    expect(formatAt).toBeGreaterThan(0);
    expect(drawAt).toBeGreaterThan(formatAt);
  });

  it("9-10. toolbar text sizing and hit targets (structural)", () => {
    const header = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEditorHeader.tsx"),
      "utf8"
    );
    const toolbar = readFileSync(
      join(process.cwd(), "src/components/notation/NotationToolbar.tsx"),
      "utf8"
    );
    const events = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEventActions.tsx"),
      "utf8"
    );
    expect(header).toContain('dataToolbarGroup="view-mode"');
    expect(header).toContain('dataToolbarGroup="pitch-mode"');
    expect(header).toContain("text-[12px]");
    expect(header).toContain("min-h-[34px]");
    expect(toolbar).toContain('data-toolbar-group="zoom"');
    expect(toolbar).toContain("min-h-[34px]");
    expect(toolbar).toContain("text-[13px]");
    expect(events).toContain("text-[12px]");
    expect(events).toContain("min-h-[34px]");
    expect(events).toContain('data-toolbar-group="score-events"');
  });

  it("11. renderer remains read-only; flag default false", () => {
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(false);
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain("read-only");
    expect(source.includes("addNote")).toBe(false);
  });
});
