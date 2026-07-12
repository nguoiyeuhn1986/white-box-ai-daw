"use client";

import { NotationToolbar } from "./NotationToolbar";
import { ScoreEditorRendererBoundary } from "./ScoreEditorRendererBoundary";
import { ScoreEditorHeader } from "./ScoreEditorHeader";
import { ScoreHarmonySuggestions } from "./ScoreHarmonySuggestions";
import { ScoreVoiceContextMenuHost } from "./ScoreVoiceContextMenuHost";
import { useScoreSubPanelVisible } from "@/hooks/useWorkspaceMenuPanel";
import { useComposerFocus } from "@/hooks/useComposerFocus";
import { useMixerModeKeyboard } from "@/hooks/useMixerModeKeyboard";
import { useScoreEditorFocus } from "@/hooks/useScoreEditorFocus";
import { useScoreEditorKeyboard } from "@/hooks/useScoreEditorKeyboard";

export function NotationEditor() {
  const { active: focusScore } = useComposerFocus();
  const showAiSuggestions = useScoreSubPanelVisible("aiSuggestions");
  useMixerModeKeyboard();
  useScoreEditorFocus();
  useScoreEditorKeyboard();

  return (
    <div
      id="notation-editor-root"
      className="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden border-b border-[#333]"
    >
      <div className="relative z-20 shrink-0">
        <ScoreEditorHeader />
        <NotationToolbar />
        {showAiSuggestions && <ScoreHarmonySuggestions />}
      </div>
      <ScoreVoiceContextMenuHost>
        <div className="relative z-0 flex min-h-0 flex-1 flex-col overflow-hidden">
          <ScoreEditorRendererBoundary focusScore={focusScore} />
        </div>
      </ScoreVoiceContextMenuHost>
    </div>
  );
}
