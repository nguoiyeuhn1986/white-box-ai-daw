"use client";



import { useMemo, useState } from "react";

import { buildSymphonyDashboard } from "@/lib/symphonyDashboard";

import {

  ACCENT,

  scoreColor,

  statusBarColor,

  statusBgClass,

  statusTextColor,

} from "@/lib/designTokens";

import { useMusicStore } from "@/store/useMusicStore";

import { WorkspaceCard, WorkspaceSection } from "@/components/ui/WorkspaceSection";

import type {

  CompositionStageStatus,

  QualityMetricView,

} from "@/types/symphonyDashboard";

import type { QualityMetricId } from "@/types/symphonyDashboard";



function StatCell({

  label,

  value,

  sub,

}: {

  label: string;

  value: string | number;

  sub?: string;

}) {

  return (

    <WorkspaceCard className="min-w-[72px] !p-4">

      <div className="text-[8px] font-medium uppercase tracking-wider text-[#666]">

        {label}

      </div>

      <div className="mt-1 text-sm font-semibold tabular-nums text-[#eee]">

        {value}

      </div>

      {sub && (

        <div className="mt-1 truncate text-[9px] text-[#888]" title={sub}>

          {sub}

        </div>

      )}

    </WorkspaceCard>

  );

}



function StageStatusCell({

  label,

  status,

  progress,

  detail,

}: {

  label: string;

  status: CompositionStageStatus;

  progress: number;

  detail: string;

}) {

  const kind =

    status === "complete"

      ? "complete"

      : status === "in_progress"

        ? "active"

        : "pending";



  const statusText =

    status === "complete"

      ? "Complete"

      : status === "in_progress"

        ? "In progress"

        : "Pending";



  return (
    <WorkspaceCard className={`min-w-[100px] flex-1 !p-4 ${statusBgClass(kind)}`}>

      <div className="flex items-center justify-between gap-1">

        <span className="text-[8px] font-medium uppercase tracking-wider text-[#888]">

          {label}

        </span>

        <span

          className="text-[9px] font-semibold"

          style={{ color: statusTextColor(kind) }}

        >

          {statusText}

        </span>

      </div>

      <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#333]">

        <div

          className="h-full rounded-full transition-all duration-300"

          style={{

            width: `${progress}%`,

            backgroundColor: statusBarColor(kind),

          }}

        />

      </div>

      <p className="mt-1 truncate text-[9px] text-[#777]">{detail}</p>

    </WorkspaceCard>

  );

}



function ProjectStatsPanel({

  projectName,

  movementCount,

  themeCount,

  phraseCount,

  motifCount,

  currentKey,

  currentTempo,

  compact = false,

}: {

  projectName: string;

  movementCount: number;

  themeCount: number;

  phraseCount: number;

  motifCount: number;

  currentKey: string;

  currentTempo: number;

  compact?: boolean;

}) {

  if (compact) {

    return (

      <div className="mb-4">

        <div className="text-[9px] font-bold uppercase tracking-widest text-[#666]">

          Project

        </div>

        <div className="mt-1 text-[11px] font-semibold text-[#ccc]">{projectName}</div>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[10px] text-[#888]">

          <span>

            <strong className="text-[#ddd]">{movementCount}</strong> Movements

          </span>

          <span>

            <strong className="text-[#ddd]">{themeCount}</strong> Themes

          </span>

          <span>

            <strong className="text-[#ddd]">{phraseCount}</strong> Phrases

          </span>

          <span>

            <strong className="text-[#ddd]">{motifCount}</strong> Motifs

          </span>

          <span>

            Key <strong className="font-mono text-[#ccc]">{currentKey}</strong>

          </span>

          <span>

            Tempo <strong className="font-mono text-[#ccc]">{currentTempo}</strong>

          </span>

        </div>

      </div>

    );

  }



  return (

    <WorkspaceSection title="Project">

      <div className="text-sm font-semibold text-[#eee]">{projectName}</div>

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">

        <StatCell label="Movements" value={movementCount} />

        <StatCell label="Themes" value={themeCount} />

        <StatCell label="Phrases" value={phraseCount} />

        <StatCell label="Motifs" value={motifCount} />

        <StatCell label="Key" value={currentKey} />

        <StatCell label="Tempo" value={currentTempo} />

      </div>

    </WorkspaceSection>

  );

}



function QualityMetricCell({

  metric,

  harmonyAccent = false,

}: {

  metric: QualityMetricView;

  harmonyAccent?: boolean;

}) {

  const color = harmonyAccent

    ? scoreColor(metric.score, "harmony")

    : scoreColor(metric.score, "neutral");



  return (

    <WorkspaceCard className="min-w-[88px] flex-1 !p-4" title={metric.hint}>

      <div className="flex items-baseline justify-between gap-1">

        <span className="truncate text-[8px] font-medium uppercase tracking-wider text-[#777]">

          {metric.label}

        </span>

        <span className="shrink-0 text-sm font-bold tabular-nums" style={{ color }}>

          {metric.score}

        </span>

      </div>

      <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#2a2a2a]">

        <div

          className="h-full rounded-full bg-[#444] transition-all duration-500"

          style={{ width: `${metric.score}%` }}

        />

      </div>

      <p className="mt-1 truncate text-[8px] text-[#666]">{metric.hint}</p>

    </WorkspaceCard>

  );

}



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



function QualityMetricsPanel({

  metrics,

  overallScore,

  compact = false,

}: {

  metrics: QualityMetricView[];

  overallScore: number;

  compact?: boolean;

}) {

  const [expanded, setExpanded] = useState(false);

  const overallColor = scoreColor(overallScore, "harmony");

  const weakest = [...metrics].sort((a, b) => a.score - b.score)[0];



  const primary = metrics.filter((m) => PRIMARY_METRIC_IDS.includes(m.id));

  const secondary = metrics.filter((m) => ADVANCED_METRIC_IDS.includes(m.id));



  return (

    <WorkspaceSection title="Quality Metrics" accent="harmony">

      <div className="mb-4 flex items-center justify-between gap-2">

        <div className="min-w-0">

          {weakest && weakest.score < 85 && (

            <p className="truncate text-[10px] text-[#777]">

              Focus: {weakest.label} — {weakest.hint}

            </p>

          )}

        </div>

        <div className="text-right">

          <div className="text-[8px] uppercase tracking-wider text-[#666]">Overall</div>

          <div

            className={`font-bold tabular-nums leading-none ${compact ? "text-base" : "text-lg"}`}

            style={{ color: overallColor }}

          >

            {overallScore}

          </div>

        </div>

      </div>



      <div

        className={`grid gap-4 ${

          compact ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3"

        }`}

      >

        {primary.map((metric) => (

          <QualityMetricCell

            key={metric.id}

            metric={metric}

            harmonyAccent={metric.id === "harmony"}

          />

        ))}

      </div>



      {secondary.length > 0 && (

        <>

          <button

            type="button"

            onClick={() => setExpanded((e) => !e)}

            className="mt-4 flex items-center gap-1 text-[9px] text-[#888] hover:text-[#ccc]"

          >

            <span>{expanded ? "▼" : "▶"}</span>

            Advanced Metrics

          </button>

          {expanded && (

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">

              {secondary.map((metric) => (

                <QualityMetricCell key={metric.id} metric={metric} />

              ))}

            </div>

          )}

        </>

      )}

    </WorkspaceSection>

  );

}



export function SymphonyDashboard({

  compact = false,

  hideProjectName = false,

}: {

  compact?: boolean;

  hideProjectName?: boolean;

}) {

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



  const dashboard = useMemo(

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



  if (compact) {

    return (

      <section className={hideProjectName ? "" : "mt-4"}>

        {!hideProjectName && (

          <ProjectStatsPanel

            projectName={dashboard.projectName}

            movementCount={dashboard.movementCount}

            themeCount={dashboard.themeCount}

            phraseCount={dashboard.phraseCount}

            motifCount={dashboard.motifCount}

            currentKey={dashboard.currentKey}

            currentTempo={dashboard.currentTempo}

            compact

          />

        )}



        <QualityMetricsPanel

          metrics={dashboard.qualityMetrics.metrics}

          overallScore={dashboard.qualityMetrics.overallScore}

          compact

        />



        <div className="mt-4 flex flex-wrap gap-4">

          <StageStatusCell

            label="Harmony"

            status={dashboard.harmonyStatus}

            progress={dashboard.harmonyProgress}

            detail={dashboard.harmonyLabel}

          />

          <StageStatusCell

            label="Counterpoint"

            status={dashboard.counterpointStatus}

            progress={dashboard.counterpointProgress}

            detail={dashboard.counterpointLabel}

          />

          <StageStatusCell

            label="Orchestration"

            status={dashboard.orchestrationStatus}

            progress={dashboard.orchestrationProgress}

            detail={dashboard.orchestrationLabel}

          />

        </div>

      </section>

    );

  }



  return (

    <section className="overflow-y-auto bg-[#161616] py-5">

      <ProjectStatsPanel

        projectName={dashboard.projectName}

        movementCount={dashboard.movementCount}

        themeCount={dashboard.themeCount}

        phraseCount={dashboard.phraseCount}

        motifCount={dashboard.motifCount}

        currentKey={dashboard.currentKey}

        currentTempo={dashboard.currentTempo}

      />



      <div className="ui-section flex items-center gap-3">

        <div className="h-1.5 min-w-[120px] max-w-xs flex-1 overflow-hidden rounded-full bg-[#2a2a2a]">

          <div

            className="h-full rounded-full transition-all duration-500"

            style={{

              width: `${dashboard.overallProgress}%`,

              backgroundColor: ACCENT.harmony,

            }}

          />

        </div>

        <span className="shrink-0 text-[9px] font-mono text-[#aaa]">

          {dashboard.overallProgress}%

        </span>

      </div>



      <QualityMetricsPanel

        metrics={dashboard.qualityMetrics.metrics}

        overallScore={dashboard.qualityMetrics.overallScore}

      />



      <div className="ui-section flex flex-wrap gap-4">

        <StageStatusCell

          label="Harmony"

          status={dashboard.harmonyStatus}

          progress={dashboard.harmonyProgress}

          detail={dashboard.harmonyLabel}

        />

        <StageStatusCell

          label="Counterpoint"

          status={dashboard.counterpointStatus}

          progress={dashboard.counterpointProgress}

          detail={dashboard.counterpointLabel}

        />

        <StageStatusCell

          label="Orchestration"

          status={dashboard.orchestrationStatus}

          progress={dashboard.orchestrationProgress}

          detail={dashboard.orchestrationLabel}

        />

      </div>

    </section>

  );

}


