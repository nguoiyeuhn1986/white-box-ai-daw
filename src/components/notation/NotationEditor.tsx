"use client";

import { NotationToolbar } from "./NotationToolbar";
import { ScoreEditorRendererBoundary } from "./ScoreEditorRendererBoundary";
import { ScoreEditorHeader } from "./ScoreEditorHeader";
import { ScoreHarmonySuggestions } from "./ScoreHarmonySuggestions";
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
      className="flex min-h-0 flex-1 flex-col overflow-hidden border-b border-[#333]"
    >
      <ScoreEditorHeader />
      <NotationToolbar />
      {showAiSuggestions && <ScoreHarmonySuggestions />}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ScoreEditorRendererBoundary focusScore={focusScore} />
      </div>
    </div>
  );
}
