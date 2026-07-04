import { getComposerFocusSnapshot } from "@/lib/composerFocusStore";
import { openWorkstationAiConsole } from "@/lib/workstationStore";
import { getWorkspaceViewSnapshot } from "@/lib/workspaceViewStore";

/** Surface AI results in the bottom AI Console when generation completes. */
export function notifyGenerateComplete(): void {
  const view = getWorkspaceViewSnapshot();
  if (view === "compose" || view === "analysis" || getComposerFocusSnapshot()) {
    openWorkstationAiConsole();
  }
}