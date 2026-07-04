"use client";



import { useMemo } from "react";

import { buildComposeCockpitSnapshot } from "@/lib/composeCockpit";

import { ACCENT, statusTextColor } from "@/lib/designTokens";

import { useMusicStore } from "@/store/useMusicStore";

import { setWorkspaceView } from "@/lib/workspaceViewStore";

import { WorkspaceSection } from "@/components/ui/WorkspaceSection";

import type { WorkflowStep } from "@/types/music";



export function CompositionPipelineStrip() {

  const step = useMusicStore((s) => s.step);

  const setStep = useMusicStore((s) => s.setStep);

  const tracks = useMusicStore((s) => s.tracks);

  const aiPrompt = useMusicStore((s) => s.aiPrompt);

  const leitmotif = useMusicStore((s) => s.leitmotif);

  const measureChords = useMusicStore((s) => s.measureChords);

  const timeSignature = useMusicStore((s) => s.timeSignature);

  const projectTree = useMusicStore((s) => s.projectTree);

  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);

  const globalSettings = useMusicStore((s) => s.globalSettings);

  const tempoWord = useMusicStore((s) => s.tempoWord);

  const themeLibrary = useMusicStore((s) => s.themeLibrary);

  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);

  const validationIssues = useMusicStore((s) => s.validationIssues);



  const snapshot = useMemo(

    () =>

      buildComposeCockpitSnapshot({

        projectTree,

        selectedProjectNodeId,

        tracks,

        globalSettings,

        measureChords,

        timeSignature,

        tempoWord,

        leitmotif,

        themeLibrary,

        harmonySystemId,

        aiPrompt,

        step,

        validationIssues,

      }),

    [

      projectTree,

      selectedProjectNodeId,

      tracks,

      globalSettings,

      measureChords,

      timeSignature,

      tempoWord,

      leitmotif,

      themeLibrary,

      harmonySystemId,

      aiPrompt,

      step,

      validationIssues,

    ]

  );



  return (

    <WorkspaceSection title="Pipeline" accent="harmony">

      <div className="flex min-w-0 items-start gap-0 overflow-x-auto">

        {snapshot.pipeline.map((stage, index) => (

          <div key={stage.step} className="flex items-start">

            <button

              type="button"

              onClick={() => setStep(stage.step as WorkflowStep)}

              className={`flex min-w-[72px] flex-col items-center rounded-lg border px-3 py-2 transition-colors ${

                stage.isActive

                  ? "border-[#333] bg-[#1a1a1a] text-white"

                  : "border-transparent text-[#aaa] hover:bg-[#1a1a1a] hover:text-white"

              }`}

            >

              <span className="text-[11px] font-semibold">{stage.label}</span>

              <span

                className="mt-1 font-mono text-[11px]"

                style={{

                  color: stage.isComplete

                    ? statusTextColor("complete")

                    : stage.isActive

                      ? statusTextColor("active")

                      : "#555",

                }}

              >

                {stage.statusIcon}

              </span>

            </button>

            {index < snapshot.pipeline.length - 1 && (

              <div className="flex h-8 shrink-0 items-center px-2 text-[#444]">──</div>

            )}

          </div>

        ))}

      </div>

    </WorkspaceSection>

  );

}



export function AiSuggestionsStrip() {

  const step = useMusicStore((s) => s.step);

  const tracks = useMusicStore((s) => s.tracks);

  const aiPrompt = useMusicStore((s) => s.aiPrompt);

  const leitmotif = useMusicStore((s) => s.leitmotif);

  const measureChords = useMusicStore((s) => s.measureChords);

  const timeSignature = useMusicStore((s) => s.timeSignature);

  const projectTree = useMusicStore((s) => s.projectTree);

  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);

  const globalSettings = useMusicStore((s) => s.globalSettings);

  const tempoWord = useMusicStore((s) => s.tempoWord);

  const themeLibrary = useMusicStore((s) => s.themeLibrary);

  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);

  const validationIssues = useMusicStore((s) => s.validationIssues);



  const snapshot = useMemo(

    () =>

      buildComposeCockpitSnapshot({

        projectTree,

        selectedProjectNodeId,

        tracks,

        globalSettings,

        measureChords,

        timeSignature,

        tempoWord,

        leitmotif,

        themeLibrary,

        harmonySystemId,

        aiPrompt,

        step,

        validationIssues,

      }),

    [

      projectTree,

      selectedProjectNodeId,

      tracks,

      globalSettings,

      measureChords,

      timeSignature,

      tempoWord,

      leitmotif,

      themeLibrary,

      harmonySystemId,

      aiPrompt,

      step,

      validationIssues,

    ]

  );



  return (

    <WorkspaceSection title="AI Suggestions" accent="ai">

      <div className="flex flex-wrap gap-4">

        {snapshot.suggestions.map((chip) => (

          <button

            key={chip.id}

            type="button"

            onClick={() => setWorkspaceView("analysis")}

            className={`rounded-full border px-4 py-1.5 text-[11px] font-medium transition-colors ${

              chip.tone === "ok"

                ? "border-[#333] bg-[#1a1a1a] text-[#aaa]"

                : chip.tone === "warn"

                  ? "border-[#333] bg-[#1a1a1a] text-[#aaa]"

                  : "border-[#2a2a2a] bg-[#141414] text-[#888] hover:border-[#444] hover:text-[#ccc]"

            }`}

            style={

              chip.tone === "warn"

                ? { color: ACCENT.warning, borderColor: "#333" }

                : chip.tone === "ok"

                  ? { color: ACCENT.harmony, borderColor: "#333" }

                  : undefined

            }

          >

            <span className="mr-1.5">{chip.icon}</span>

            {chip.label}

          </button>

        ))}

      </div>

    </WorkspaceSection>

  );

}


