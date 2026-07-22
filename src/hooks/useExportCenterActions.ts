"use client";

import { useCallback } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import {
  bindExportCenterContext,
  buildExportDocumentInput,
  startExportFromCenter,
} from "@/lib/exportCenter";
import { getDefaultExportJobExecutor } from "@/lib/export/jobs";
import type { ExportJobId } from "@/lib/export/jobs";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";

function resolveActivePartDefinitionId(
  document: import("@/types/orchestralScore").OrchestralScoreDocument | null
): PartDefinitionId | null {
  const parts = document?.partDefinitions;
  if (!parts?.length) return null;
  return parts[0]!.id;
}

export function useExportCenterActions() {
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const tracks = useMusicStore((s) => s.tracks);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const globalTempo = useMusicStore((s) => s.globalSettings.tempo);
  const globalKey = useMusicStore((s) => s.globalSettings.key);
  const historyPastLength = useMusicStore((s) => s.historyPast.length);
  const scoreRevision = historyPastLength + 1;

  const syncContext = useCallback(() => {
    bindExportCenterContext({
      sourceRevision: scoreRevision,
      activePartDefinitionId: resolveActivePartDefinitionId(orchestralDocument),
    });
  }, [scoreRevision, orchestralDocument]);

  const buildSource = useCallback(() => {
    if (!orchestralDocument) return null;
    return {
      document: orchestralDocument,
      tracks,
      scoreEvents,
      scoreRevision,
      timeSignature,
      globalTempo,
      globalKey,
    };
  }, [
    orchestralDocument,
    tracks,
    scoreEvents,
    scoreRevision,
    timeSignature,
    globalTempo,
    globalKey,
  ]);

  const startExport = useCallback(async (): Promise<ExportJobId | null> => {
    syncContext();
    const source = buildSource();
    if (!source) return null;
    return startExportFromCenter({ source });
  }, [buildSource, syncContext]);

  const cancelActiveJob = useCallback(async (jobId: ExportJobId) => {
    await getDefaultExportJobExecutor().cancel(jobId);
  }, []);

  const retryJob = useCallback(
    async (jobId: ExportJobId): Promise<ExportJobId | null> => {
      syncContext();
      const source = buildSource();
      if (!source) return null;
      const snapshot = getDefaultExportJobExecutor().getSnapshot(jobId);
      if (!snapshot) return null;
      return getDefaultExportJobExecutor().retry(jobId, {
        request: snapshot.request,
        source: buildExportDocumentInput(source),
        tracks: source.tracks,
      });
    },
    [buildSource, syncContext]
  );

  const surfaceMode =
    getScoreEditorViewSnapshot().layoutMode === "part" ? "currentPart" : "fullScore";

  return {
    syncContext,
    startExport,
    cancelActiveJob,
    retryJob,
    surfaceMode,
  };
}
