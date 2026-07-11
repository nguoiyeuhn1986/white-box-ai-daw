"use client";

import { useWorkspaceView } from "@/hooks/useWorkspaceView";
import { useComposerFocus } from "@/hooks/useComposerFocus";
import { ComposeMainTabs } from "@/components/compose/ComposeMainTabs";
import { ScoreViewer } from "./ScoreViewer";
import { NotationEditor } from "./notation/NotationEditor";

export function Workspace({ composerFocus = false }: { composerFocus?: boolean }) {
  const { layout: workspaceLayout } = useWorkspaceView();
  const { layout: focusLayout, active: focusActive } = useComposerFocus();
  const layout = composerFocus || focusActive ? focusLayout : workspaceLayout;

  const isCompose = layout.showNotation;
  const scoreOnly = layout.showFullScore && !layout.showNotation;

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#161616]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {isCompose && !composerFocus && <ComposeMainTabs />}

        {composerFocus && layout.showNotation && (
          <section
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#161616]"
            aria-label="Score editor"
          >
            <NotationEditor />
          </section>
        )}

        {layout.showFullScore && (
          <section
            className={`flex min-h-0 min-w-0 flex-col overflow-hidden bg-[#f0ebe3] ${
              scoreOnly ? "flex-1" : ""
            }`}
            aria-label="Full orchestra score"
          >
            <ScoreViewer expanded />
          </section>
        )}
      </div>
    </main>
  );
}
