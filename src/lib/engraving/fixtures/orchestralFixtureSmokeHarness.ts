/**
 * Dev-only smoke harness for Phase 2C.1 orchestral renderer fixtures.
 * Does not change default renderer behavior or feature flags.
 */
import type { OrchestralFixtureId, OrchestralFixtureProject } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import {
  buildAllOrchestralFixtures,
  getOrchestralFixture,
} from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import {
  buildRenderedOrchestralPageModel,
  validateRenderedOrchestralPageModel,
  type OrchestralSmokeValidationResult,
  type RenderedOrchestralPageModel,
} from "@/lib/engraving/vexflow/orchestralRenderSmoke";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";

export type OrchestralFixtureSmokeReport = {
  fixtureId: OrchestralFixtureId;
  title: string;
  featureFlagDefault: boolean;
  modelOk: boolean;
  staffCount: number;
  familyOrder: string[];
  clefsByTemplateKey: Record<string, string[]>;
  pageModel: RenderedOrchestralPageModel | null;
  validation: OrchestralSmokeValidationResult | null;
};

const ENABLED_FLAGS = { useOrchestralScoreRenderer: true } as const;

function clefsByTemplateKey(
  fixture: OrchestralFixtureProject,
  staves: { instrumentId: string; clef: string }[]
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const staff of staves) {
    const instrument = fixture.orchestralDocument.instruments.find(
      (entry) => entry.id === staff.instrumentId
    );
    if (!instrument) continue;
    const bucket = result[instrument.templateKey] ?? [];
    bucket.push(staff.clef);
    result[instrument.templateKey] = bucket;
  }
  return result;
}

export function runOrchestralFixtureSmoke(
  fixtureId: OrchestralFixtureId
): OrchestralFixtureSmokeReport {
  const fixture = getOrchestralFixture(fixtureId);
  const built = buildOrchestralRenderModel(fixture, ENABLED_FLAGS, {
    mode: "fullScore",
    pitchDisplay: "concert",
  });

  if (!built.ok) {
    return {
      fixtureId,
      title: fixture.title,
      featureFlagDefault: ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer,
      modelOk: false,
      staffCount: 0,
      familyOrder: [],
      clefsByTemplateKey: {},
      pageModel: null,
      validation: null,
    };
  }

  const notesByStaff = resolveNotesForRender(
    {
      orchestralDocument: fixture.orchestralDocument,
      tracks: fixture.tracks,
    },
    built.model.staves
  );
  const pageModel = buildRenderedOrchestralPageModel({
    model: built.model,
    document: fixture.orchestralDocument,
    notesByStaff,
  });
  const validation = validateRenderedOrchestralPageModel(
    pageModel,
    fixture.orchestralDocument
  );

  return {
    fixtureId,
    title: fixture.title,
    featureFlagDefault: ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer,
    modelOk: true,
    staffCount: built.model.staves.length,
    familyOrder: built.model.staves.map((staff) => staff.family),
    clefsByTemplateKey: clefsByTemplateKey(fixture, built.model.staves),
    pageModel,
    validation,
  };
}

export function runAllOrchestralFixtureSmokes(): OrchestralFixtureSmokeReport[] {
  return buildAllOrchestralFixtures().map((fixture) =>
    runOrchestralFixtureSmoke(fixture.fixtureId)
  );
}

/** Snapshot-friendly metadata for visual QA / golden comparisons. */
export function snapshotOrchestralFixtureMetadata(fixtureId: OrchestralFixtureId) {
  const report = runOrchestralFixtureSmoke(fixtureId);
  return {
    fixtureId: report.fixtureId,
    title: report.title,
    featureFlagDefault: report.featureFlagDefault,
    staffCount: report.staffCount,
    familyOrder: report.familyOrder,
    clefsByTemplateKey: report.clefsByTemplateKey,
    pageCount: report.validation?.snapshot.pageCount ?? 0,
    braceCount: report.validation?.snapshot.braceCount ?? 0,
    bracketCount: report.validation?.snapshot.bracketCount ?? 0,
    barlineSpanCount: report.validation?.snapshot.barlineSpanCount ?? 0,
    totalSourceNotes: report.validation?.snapshot.totalSourceNotes ?? 0,
    totalRenderedNotes: report.validation?.snapshot.totalRenderedNotes ?? 0,
    firstSystemNameKind: report.validation?.snapshot.firstSystemNameKind,
    laterSystemNameKinds: report.validation?.snapshot.laterSystemNameKinds ?? [],
    ok: report.validation?.ok ?? false,
    issues: report.validation?.issues.map((issue) => issue.code) ?? [],
  };
}
