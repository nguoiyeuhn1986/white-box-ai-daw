"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import {
  resolveOrchestralRendererHostState,
  type OrchestralRendererHostState,
} from "@/components/notation/orchestralRendererHostState";
import { OrchestralScoreRenderer } from "@/components/notation/OrchestralScoreRenderer";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";

type OrchestralScoreRendererHostProps = {
  legacyFallback: ReactNode;
  /** Optional debug/diagnostic label identifying the mount site (e.g. "scoreEditorFullScore"). */
  context?: string;
  /** Runtime-only renderer gate; never persisted or written to project state. */
  runtimeOverrideEnabled?: boolean;
  /** Ephemeral render-only project view used by development visual QA. */
  runtimeProjectOverride?: OrchestralRenderProject;
};

export function OrchestralScoreRendererHost({
  legacyFallback,
  context,
  runtimeOverrideEnabled = false,
  runtimeProjectOverride,
}: OrchestralScoreRendererHostProps) {
  const tracks = useMusicStore((state) => state.tracks);
  const orchestralDocument = useMusicStore((state) => state.orchestralDocument);
  const integrityFlags = useMusicStore((state) => state.integrityFlags);
  const [forceLegacy, setForceLegacy] = useState(false);

  const hostState = useMemo<OrchestralRendererHostState>(() => {
    if (forceLegacy) {
      return {
        mode: "legacy",
        eligibility: { eligible: false, reason: "FEATURE_FLAG_DISABLED", details: [] },
        fallbackReason: "VEXFLOW_FORMAT_ERROR",
        diagnostic: createOrchestralDiagnostic(
          "FALLBACK_TO_LEGACY",
          "Runtime VexFlow/render failure forced legacy fallback",
          undefined,
          { eligibilityReason: "VEXFLOW_FORMAT_ERROR", category: "vexflow" }
        ),
      };
    }
    const project =
      runtimeProjectOverride ?? {
        orchestralDocument,
        tracks,
        integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
      };
    return resolveOrchestralRendererHostState(
      project,
      { mode: "fullScore", pitchDisplay: "concert" },
      runtimeOverrideEnabled
    );
  }, [
    forceLegacy,
    integrityFlags,
    orchestralDocument,
    runtimeOverrideEnabled,
    runtimeProjectOverride,
    tracks,
  ]);

  if (hostState.mode === "orchestral") {
    return (
      <OrchestralScoreRenderer
        hostState={hostState}
        onRenderFailure={(diagnostic) => {
          if (diagnostic) {
            logOrchestralDiagnostic(
              createOrchestralDiagnostic(
                "FALLBACK_TO_LEGACY",
                `Runtime render failure → legacy (${diagnostic.code})${context ? ` [${context}]` : ""}`,
                diagnostic.details,
                {
                  eligibilityReason: diagnostic.code,
                  noteId: diagnostic.noteId,
                  staffId: diagnostic.staffId,
                  eventId: diagnostic.eventId,
                  category: diagnostic.category ?? "vexflow",
                }
              )
            );
          }
          setForceLegacy(true);
        }}
      />
    );
  }

  return <>{legacyFallback}</>;
}

export function useOrchestralRendererHostState(): OrchestralRendererHostState {
  const tracks = useMusicStore((state) => state.tracks);
  const orchestralDocument = useMusicStore((state) => state.orchestralDocument);
  const integrityFlags = useMusicStore((state) => state.integrityFlags);

  return useMemo(
    () =>
      resolveOrchestralRendererHostState(
        {
          orchestralDocument,
          tracks,
          integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
        },
        { mode: "fullScore", pitchDisplay: "concert" }
      ),
    [integrityFlags, orchestralDocument, tracks]
  );
}
