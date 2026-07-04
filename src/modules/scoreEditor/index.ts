export type ScoreEditorModuleProps = import("@/modules/core").ModulePanelProps & {
  composerFocus?: boolean;
};
export { NotationEditor as ScoreEditorModule } from "@/components/notation/NotationEditor";
export { useCachedScoreLayout } from "@/modules/performance";
