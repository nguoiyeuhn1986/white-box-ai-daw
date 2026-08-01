import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";
import {
  getOrchestralFixture,
  type OrchestralFixtureId,
} from "@/lib/engraving/fixtures/orchestralRendererFixtures";

export const DEV_ORCHESTRAL_RENDERER_QUERY_PARAM = "orchestralRenderer";
export const DEV_ORCHESTRAL_FIXTURE_QUERY_PARAM = "orchestralFixture";

export type DevOrchestralRendererOverrideInput = {
  nodeEnv?: string;
  search?: string;
};

/**
 * Non-persisted, explicit URL activation for visual QA.
 *
 * This reads only the current URL query string. It never writes to the
 * orchestral document, feature flags, store, localStorage, or sessionStorage.
 * This path is only a QA fixture override; production Full Score routing does
 * not depend on it.
 */
export function isDevOrchestralRendererOverrideEnabled(
  input: DevOrchestralRendererOverrideInput = {}
): boolean {
  const nodeEnv =
    input.nodeEnv ??
    (typeof process !== "undefined" ? process.env.NODE_ENV : undefined);
  if (nodeEnv !== "development") return false;

  const search =
    input.search ??
    (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(search);
  return (
    params.get(DEV_ORCHESTRAL_RENDERER_QUERY_PARAM) === "1" &&
    (nodeEnv === "development" || params.has(DEV_ORCHESTRAL_FIXTURE_QUERY_PARAM))
  );
}

const ALLOWED_FIXTURES = new Set<OrchestralFixtureId>([
  "string-orchestra",
  "classical-orchestra",
  "grand-staff",
  "group-topology",
  "large-orchestra",
  "performance-long",
  "performance-dense",
]);

export function resolveDevOrchestralFixtureId(
  input: DevOrchestralRendererOverrideInput = {}
): OrchestralFixtureId | undefined {
  // Fixture selection is intentionally available to browser test builds as a
  // deterministic, non-persisted QA seam. It never changes normal routing.

  const search =
    input.search ??
    (typeof window !== "undefined" ? window.location.search : "");
  const fixture = new URLSearchParams(search).get(
    DEV_ORCHESTRAL_FIXTURE_QUERY_PARAM
  ) as OrchestralFixtureId | null;
  return fixture && ALLOWED_FIXTURES.has(fixture) ? fixture : undefined;
}

/**
 * Produces an ephemeral project view suitable for visual QA of an otherwise
 * empty score. The source project/document are never mutated or persisted.
 *
 * Empty staves are shown only for the active development URL override so a
 * clean, note-less project can still display its orchestral topology.
 */
export function projectForDevOrchestralRendererOverride(
  project: OrchestralRenderProject,
  enabled: boolean,
  fixtureId?: OrchestralFixtureId
): OrchestralRenderProject {
  if (!enabled) return project;
  const renderProject = fixtureId ? getOrchestralFixture(fixtureId) : project;
  if (!renderProject.orchestralDocument) return renderProject;

  const visibleInstrumentIds = new Set(
    renderProject.orchestralDocument.instruments
      .filter((instrument) => instrument.visible)
      .map((instrument) => instrument.id)
  );
  const renderStaffIds = new Set(
    renderProject.orchestralDocument.staves
      .filter(
        (staff) =>
          renderProject.orchestralDocument!.layoutSettings.showAllStaves ||
          (staff.visible && visibleInstrumentIds.has(staff.instrumentId))
      )
      .map((staff) => staff.id)
  );
  const renderGroups = renderProject.orchestralDocument.groups
    .map((group) => ({
      ...group,
      staffIds: group.staffIds.filter((staffId) =>
        renderStaffIds.has(staffId)
      ),
    }))
    .filter((group) => group.staffIds.length >= 2);

  return {
    ...renderProject,
    orchestralDocument: {
      ...renderProject.orchestralDocument,
      groups: renderGroups,
      layoutSettings: {
        ...renderProject.orchestralDocument.layoutSettings,
        hideEmptyStaves: false,
      },
    },
  };
}
