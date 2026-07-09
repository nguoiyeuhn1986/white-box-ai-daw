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

type OrchestralScoreRendererHostProps = {
  legacyFallback: ReactNode;
};

export function OrchestralScoreRendererHost({
  legacyFallback,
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
    return resolveOrchestralRendererHostState(
      {
        orchestralDocument,
        tracks,
        integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
      },
      { mode: "fullScore", pitchDisplay: "concert" }
    );
  }, [forceLegacy, integrityFlags, orchestralDocument, tracks]);

  if (hostState.mode === "orchestral") {
    return (
      <OrchestralScoreRenderer
        hostState={hostState}
        onRenderFailure={(diagnostic) => {
          if (diagnostic) {
            logOrchestralDiagnostic(
              createOrchestralDiagnostic(
                "FALLBACK_TO_LEGACY",
                `Runtime render failure → legacy (${diagnostic.code})`,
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
