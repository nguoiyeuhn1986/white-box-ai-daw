import { useMemo, useSyncExternalStore } from "react";
import {
  buildCompositionInspector,
  buildInspectorActionCapabilities,
} from "@/lib/compositionInspector";
import { useMusicStore } from "@/store/useMusicStore";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import type { CompositionInspectorInput } from "@/types/compositionInspector";
import {
  deriveFullScoreCommandTarget,
  getFullScoreInteractionSnapshot,
  subscribeFullScoreInteraction,
} from "@/lib/fullScoreInteraction";

function useFullScoreSelectionNoteIds(layoutMode: "part" | "full"): string[] {
  const revision = useSyncExternalStore(
    subscribeFullScoreInteraction,
    () => getFullScoreInteractionSnapshot().selection.revision,
    () => 0
  );
  return useMemo(() => {
    if (layoutMode !== "full") return [];
    void revision;
    return deriveFullScoreCommandTarget(
      getFullScoreInteractionSnapshot().selection
    ).noteIds.map(String);
  }, [layoutMode, revision]);
}

function useInspectorInput(): CompositionInspectorInput {
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const partSelectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const selectedNotationRelation = useMusicStore(
    (s) => s.selectedNotationRelation
  );
  const selectedExpressiveMark = useMusicStore((s) => s.selectedExpressiveMark);
  const selectedPerformanceMark = useMusicStore((s) => s.selectedPerformanceMark);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const step = useMusicStore((s) => s.step);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const tempoWord = useMusicStore((s) => s.tempoWord);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const ties = useMusicStore((s) => s.orchestralDocument?.ties ?? null);
  const slurs = useMusicStore((s) => s.orchestralDocument?.slurs ?? null);
  const tuplets = useMusicStore((s) => s.orchestralDocument?.tuplets ?? null);
  const beamOverrides = useMusicStore(
    (s) => s.orchestralDocument?.beamOverrides ?? null
  );
  const expressiveMarks = useMusicStore(
    (s) => s.orchestralDocument?.expressiveMarks ?? null
  );
  const performanceMarks = useMusicStore(
    (s) => s.orchestralDocument?.performanceMarks ?? null
  );
  const { layoutMode } = useScoreEditorView();
  const fullScoreNoteIds = useFullScoreSelectionNoteIds(layoutMode);

  const selectedNoteIds =
    layoutMode === "full" ? fullScoreNoteIds : partSelectedNoteIds;

  return useMemo(
    () => ({
      projectTree,
      selectedProjectNodeId,
      selectedNoteIds,
      selectedNotationRelation:
        layoutMode === "full" ? null : selectedNotationRelation,
      selectedExpressiveMark:
        layoutMode === "full" ? null : selectedExpressiveMark,
      selectedPerformanceMark:
        layoutMode === "full" ? null : selectedPerformanceMark,
      activeTrack,
      activeMeasure,
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      aiPrompt,
      leitmotif,
      step,
      harmonySystemId,
      themeLibrary,
      tempoWord,
      validationIssues,
      scoreEvents,
      ties,
      slurs,
      tuplets,
      beamOverrides,
      expressiveMarks,
      performanceMarks,
      layoutMode,
    }),
    [
      projectTree,
      selectedProjectNodeId,
      selectedNoteIds,
      selectedNotationRelation,
      selectedExpressiveMark,
      selectedPerformanceMark,
      activeTrack,
      activeMeasure,
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      aiPrompt,
      leitmotif,
      step,
      harmonySystemId,
      themeLibrary,
      tempoWord,
      validationIssues,
      scoreEvents,
      ties,
      slurs,
      tuplets,
      beamOverrides,
      expressiveMarks,
      performanceMarks,
      layoutMode,
    ]
  );
}

export function useCompositionInspectorSnapshot() {
  const input = useInspectorInput();
  const historyPastLength = useMusicStore((s) => s.historyPast.length);

  const snapshot = useMemo(() => buildCompositionInspector(input), [input]);

  const actions = useMemo(
    () =>
      buildInspectorActionCapabilities(snapshot.contextKind, {
        historyPastLength,
        editableFieldCount: snapshot.fields.filter((f) => f.editable).length,
        layoutMode: input.layoutMode,
      }),
    [snapshot.contextKind, snapshot.fields, historyPastLength, input.layoutMode]
  );

  return {
    snapshot,
    actions,
    selectedNoteIds: input.selectedNoteIds,
    layoutMode: input.layoutMode,
  };
}
