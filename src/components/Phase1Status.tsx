"use client";

import { useMusicStore } from "@/store/useMusicStore";
import { WORKFLOW_LABELS, WORKFLOW_STEPS } from "@/lib/workflowProgress";

export function Phase1Status() {
  const {
    tracks,
    globalSettings,
    step,
    setTracks,
    addNote,
    updateDensity,
    nextWorkflowStep,
    getAllNotes,
  } = useMusicStore();

  const totalNotes = getAllNotes().length;

  const handleSeedNote = () => {
    addNote("strings", {
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin",
    });
  };

  const handleReset = () => {
    setTracks({ strings: [], woodwinds: [], brass: [], percussion: [] });
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-zinc-950 p-8 text-zinc-100">
      <header className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">White Box AI DAW</h1>
        <p className="mt-1 text-sm text-zinc-500">Phase 1 — Foundation ✓</p>
      </header>

      <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
        <Card title="Global Settings">
          <Row label="Tempo" value={`${globalSettings.tempo} BPM`} />
          <Row label="Key" value={globalSettings.key} />
          <Row label="Density" value={`${globalSettings.density}%`} />
          <Row label="Year" value={String(globalSettings.year)} />
          <Row label="Style" value={globalSettings.style} />
        </Card>

        <Card title="Workflow">
          <p className="mb-3 text-lg font-semibold text-violet-400">
            {WORKFLOW_LABELS[step]}
          </p>
          <div className="flex flex-wrap gap-1">
            {WORKFLOW_STEPS.map((s) => (
              <span
                key={s}
                className={`rounded px-2 py-0.5 text-[10px] ${
                  s === step
                    ? "bg-violet-600 text-white"
                    : "bg-zinc-800 text-zinc-500"
                }`}
              >
                {WORKFLOW_LABELS[s]}
              </span>
            ))}
          </div>
        </Card>

        <Card title="Tracks">
          <Row label="Strings" value={String(tracks.strings.length)} />
          <Row label="Woodwinds" value={String(tracks.woodwinds.length)} />
          <Row label="Brass" value={String(tracks.brass.length)} />
          <Row label="Percussion" value={String(tracks.percussion.length)} />
          <Row label="Total notes" value={String(totalNotes)} />
        </Card>

        <Card title="Actions">
          <div className="flex flex-col gap-2">
            <button
              onClick={handleSeedNote}
              className="rounded bg-violet-600 px-3 py-1.5 text-xs font-medium hover:bg-violet-500"
            >
              addNote() — thêm nốt C4
            </button>
            <button
              onClick={() => updateDensity(globalSettings.density - 10)}
              className="rounded bg-zinc-800 px-3 py-1.5 text-xs hover:bg-zinc-700"
            >
              updateDensity() — giảm 10
            </button>
            <button
              onClick={nextWorkflowStep}
              className="rounded bg-zinc-800 px-3 py-1.5 text-xs hover:bg-zinc-700"
            >
              nextWorkflowStep()
            </button>
            <button
              onClick={handleReset}
              className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
            >
              setTracks() — reset
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-zinc-500">
        {title}
      </h2>
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-1 text-sm">
      <span className="text-zinc-500">{label}</span>
      <span className="font-mono text-zinc-200">{value}</span>
    </div>
  );
}
