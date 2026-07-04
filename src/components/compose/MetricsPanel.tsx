"use client";



import { useMemo, useState } from "react";

import { buildSymphonyDashboard } from "@/lib/symphonyDashboard";

import { scoreColor } from "@/lib/designTokens";

import { useMusicStore } from "@/store/useMusicStore";

import { WorkspaceCard, WorkspaceSection } from "@/components/ui/WorkspaceSection";

import type { QualityMetricId, QualityMetricView } from "@/types/symphonyDashboard";



const PRIMARY_METRIC_IDS: QualityMetricId[] = [

  "harmony",

  "counterpoint",

  "orchestration",

];



const ADVANCED_METRIC_IDS: QualityMetricId[] = [

  "composition",

  "voice_leading",

  "originality",

  "balance",

  "form",

];



function MetricValue({

  label,

  score,

  large = false,

  harmonyAccent = false,

}: {

  label: string;

  score: number;

  large?: boolean;

  harmonyAccent?: boolean;

}) {

  const color = harmonyAccent ? scoreColor(score, "harmony") : scoreColor(score, "neutral");



  return (

    <div className={large ? "shrink-0" : "min-w-[72px]"}>

      <div className="text-[9px] uppercase tracking-wider text-[#666]">{label}</div>

      <div

        className={`font-bold tabular-nums ${large ? "text-2xl leading-none" : "text-lg"}`}

        style={{ color }}

      >

        {score}

      </div>

    </div>

  );

}



function useDashboardMetrics() {

  const projectTree = useMusicStore((s) => s.projectTree);

  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);

  const tracks = useMusicStore((s) => s.tracks);

  const globalSettings = useMusicStore((s) => s.globalSettings);

  const measureChords = useMusicStore((s) => s.measureChords);

  const timeSignature = useMusicStore((s) => s.timeSignature);

  const tempoWord = useMusicStore((s) => s.tempoWord);

  const leitmotif = useMusicStore((s) => s.leitmotif);

  const themeLibrary = useMusicStore((s) => s.themeLibrary);

  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);

  const aiPrompt = useMusicStore((s) => s.aiPrompt);

  const step = useMusicStore((s) => s.step);

  const validationIssues = useMusicStore((s) => s.validationIssues);



  return useMemo(

    () =>

      buildSymphonyDashboard({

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

      }).qualityMetrics,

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

}



function metricById(metrics: QualityMetricView[], id: QualityMetricId) {

  return metrics.find((m) => m.id === id)!;

}



export function CompositionMetricsRow() {

  const [advancedOpen, setAdvancedOpen] = useState(false);

  const qualityMetrics = useDashboardMetrics();



  const primary = PRIMARY_METRIC_IDS.map((id) => metricById(qualityMetrics.metrics, id));

  const advanced = ADVANCED_METRIC_IDS.map((id) => metricById(qualityMetrics.metrics, id));



  return (

    <WorkspaceSection title="Metrics" accent="harmony">

      <div className="flex flex-wrap items-end gap-4">

        <MetricValue

          label="Overall"

          score={qualityMetrics.overallScore}

          large

          harmonyAccent

        />

        {primary.map((metric) => (

          <MetricValue

            key={metric.id}

            label={metric.label}

            score={metric.score}

            harmonyAccent={metric.id === "harmony"}

          />

        ))}

      </div>



      <button

        type="button"

        onClick={() => setAdvancedOpen((o) => !o)}

        className="mt-4 flex items-center gap-1 text-[10px] text-[#888] hover:text-[#ccc]"

      >

        <span className="text-[9px]">{advancedOpen ? "▼" : "▶"}</span>

        Advanced Metrics

      </button>



      {advancedOpen && (

        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">

          {advanced.map((metric) => (

            <WorkspaceCard key={metric.id} className="!p-4">

              <div className="text-[8px] uppercase tracking-wider text-[#666]">

                {metric.label}

              </div>

              <div

                className="text-sm font-bold tabular-nums text-[#ccc]"

              >

                {metric.score}

              </div>

            </WorkspaceCard>

          ))}

        </div>

      )}

    </WorkspaceSection>

  );

}


