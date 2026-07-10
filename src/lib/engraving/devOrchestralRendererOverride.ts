import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";

export const DEV_ORCHESTRAL_RENDERER_QUERY_PARAM = "orchestralRenderer";

export type DevOrchestralRendererOverrideInput = {
  nodeEnv?: string;
  search?: string;
};

/**
 * Development-only, non-persisted renderer activation for visual QA.
 *
 * This reads only the current URL query string. It never writes to the
 * orchestral document, feature flags, store, localStorage, or sessionStorage.
 * Production builds always return false.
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
  return (
    new URLSearchParams(search).get(DEV_ORCHESTRAL_RENDERER_QUERY_PARAM) === "1"
  );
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
  enabled: boolean
): OrchestralRenderProject {
  if (!enabled || !project.orchestralDocument) return project;

  const visibleInstrumentIds = new Set(
    project.orchestralDocument.instruments
      .filter((instrument) => instrument.visible)
      .map((instrument) => instrument.id)
  );
  const renderStaffIds = new Set(
    project.orchestralDocument.staves
      .filter(
        (staff) =>
          project.orchestralDocument!.layoutSettings.showAllStaves ||
          (staff.visible && visibleInstrumentIds.has(staff.instrumentId))
      )
      .map((staff) => staff.id)
  );
  const renderGroups = project.orchestralDocument.groups
    .map((group) => ({
      ...group,
      staffIds: group.staffIds.filter((staffId) =>
        renderStaffIds.has(staffId)
      ),
    }))
    .filter((group) => group.staffIds.length >= 2);

  return {
    ...project,
    orchestralDocument: {
      ...project.orchestralDocument,
      groups: renderGroups,
      layoutSettings: {
        ...project.orchestralDocument.layoutSettings,
        hideEmptyStaves: false,
      },
    },
  };
}
