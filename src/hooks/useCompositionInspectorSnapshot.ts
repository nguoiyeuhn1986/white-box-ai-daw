import { useMemo } from "react";
import {
  buildCompositionInspector,
  buildInspectorActionCapabilities,
} from "@/lib/compositionInspector";
import { useMusicStore } from "@/store/useMusicStore";
import type { CompositionInspectorInput } from "@/types/compositionInspector";

function useInspectorInput(): CompositionInspectorInput {
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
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

  return useMemo(
    () => ({
      projectTree,
      selectedProjectNodeId,
      selectedNoteIds,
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
    }),
    [
      projectTree,
      selectedProjectNodeId,
      selectedNoteIds,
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
      }),
    [snapshot.contextKind, snapshot.fields, historyPastLength]
  );

  return { snapshot, actions };
}
