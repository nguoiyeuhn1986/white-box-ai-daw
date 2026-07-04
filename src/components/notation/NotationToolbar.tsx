"use client";

import { useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import type { NotationDuration } from "@/types/music";
import { KeySignatureSelect, TimeSignatureSelect } from "./KeySignatureSelect";

const DURATIONS: { id: NotationDuration; label: string; icon: string }[] = [
  { id: "w", label: "Whole", icon: "𝅝" },
  { id: "h", label: "Half", icon: "𝅗𝅥" },
  { id: "q", label: "Quarter", icon: "♩" },
  { id: "8", label: "Eighth", icon: "♪" },
];

const DYNAMICS = ["pp", "p", "mp", "mf", "f", "ff"] as const;

function ToolbarSep() {
  return <div className="mx-1 h-5 w-px shrink-0 bg-[#333]" aria-hidden />;
}

function IconBtn({
  active,
  onClick,
  title,
  children,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-6 min-w-[24px] items-center justify-center rounded px-1 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "bg-[#444] text-white"
          : "text-[#bbb] hover:bg-[#252525] hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function DynBtn({
  value,
  active,
  onClick,
}: {
  value: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded px-1 py-0.5 text-[9px] font-semibold transition-colors ${
        active ? "bg-[#444] text-white" : "text-[#999] hover:bg-[#252525] hover:text-[#ddd]"
      }`}
    >
      {value}
    </button>
  );
}

function useToolbarState() {
  const scoreEditMode = useMusicStore((s) => s.scoreEditMode);
  const notationTool = useMusicStore((s) => s.notationTool);
  const notationDuration = useMusicStore((s) => s.notationDuration);
  const notationAccidental = useMusicStore((s) => s.notationAccidental);
  const dynamicMarking = useMusicStore((s) => s.dynamicMarking);
  const notationDotted = useMusicStore((s) => s.notationDotted);
  const tieEnabled = useMusicStore((s) => s.tieEnabled);
  const articulationAccent = useMusicStore((s) => s.articulationAccent);
  const articulationStaccato = useMusicStore((s) => s.articulationStaccato);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const notationZoom = useMusicStore((s) => s.notationZoom);
  const notationSnapGrid = useMusicStore((s) => s.notationSnapGrid);

  const setNotationTool = useMusicStore((s) => s.setNotationTool);
  const setScoreEditMode = useMusicStore((s) => s.setScoreEditMode);
  const setNotationDuration = useMusicStore((s) => s.setNotationDuration);
  const setNotationAccidental = useMusicStore((s) => s.setNotationAccidental);
  const setDynamicMarking = useMusicStore((s) => s.setDynamicMarking);
  const setNotationDotted = useMusicStore((s) => s.setNotationDotted);
  const setTieEnabled = useMusicStore((s) => s.setTieEnabled);
  const setArticulationAccent = useMusicStore((s) => s.setArticulationAccent);
  const setArticulationStaccato = useMusicStore((s) => s.setArticulationStaccato);
  const setTimeSignature = useMusicStore((s) => s.setTimeSignature);
  const setGlobalSettings = useMusicStore((s) => s.setGlobalSettings);
  const setNotationZoom = useMusicStore((s) => s.setNotationZoom);
  const setNotationSnapGrid = useMusicStore((s) => s.setNotationSnapGrid);

  return {
    notationTool,
    scoreEditMode,
    notationDuration,
    notationAccidental,
    dynamicMarking,
    notationDotted,
    tieEnabled,
    articulationAccent,
    articulationStaccato,
    timeSignature,
    globalSettings,
    notationZoom,
    notationSnapGrid,
    setNotationTool,
    setScoreEditMode,
    setNotationDuration,
    setNotationAccidental,
    setDynamicMarking,
    setNotationDotted,
    setTieEnabled,
    setArticulationAccent,
    setArticulationStaccato,
    setTimeSignature,
    setGlobalSettings,
    setNotationZoom,
    setNotationSnapGrid,
  };
}

export function NotationToolbar() {
  const s = useToolbarState();
  const [tenuto, setTenuto] = useState(false);
  const [marcato, setMarcato] = useState(false);
  const [crescendo, setCrescendo] = useState(false);
  const [diminuendo, setDiminuendo] = useState(false);

  const grids = [
    { value: 0.25, label: "1/4" },
    { value: 0.125, label: "1/8" },
    { value: 0.0625, label: "1/16" },
  ] as const;

  return (
    <div
      className="shrink-0 border-b border-[#2a2a2a] bg-[#141414] text-[#ccc]"
      role="toolbar"
      aria-label="Notation tools"
    >
      <div className="flex h-8 items-center overflow-x-auto px-2">
        {/* Tools */}
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Tools">
          <IconBtn
            active={s.scoreEditMode === "select" && s.notationTool !== "eraser"}
            title="Select"
            onClick={() => s.setScoreEditMode("select")}
          >
            ↖
          </IconBtn>
          <IconBtn
            active={s.scoreEditMode === "noteInput" && s.notationTool === "pen"}
            title="Note Input (N)"
            onClick={() => s.setScoreEditMode("noteInput")}
          >
            ✎
          </IconBtn>
          <IconBtn
            active={s.notationTool === "eraser"}
            title="Eraser"
            onClick={() => s.setNotationTool("eraser")}
          >
            ⌫
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Duration */}
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Duration">
          {DURATIONS.map((d) => (
            <IconBtn
              key={d.id}
              active={s.notationDuration === d.id}
              title={d.label}
              onClick={() => s.setNotationDuration(d.id)}
            >
              {d.icon}
            </IconBtn>
          ))}
          <IconBtn
            active={s.scoreEditMode === "noteInput" && s.notationTool === "rest"}
            title="Rest (R in Note Input)"
            onClick={() => s.setNotationTool("rest")}
          >
            𝄽
          </IconBtn>
          <IconBtn
            active={s.notationDotted}
            title="Dot"
            onClick={() => s.setNotationDotted(!s.notationDotted)}
          >
            ·
          </IconBtn>
          <IconBtn
            active={s.tieEnabled}
            title="Tie"
            onClick={() => s.setTieEnabled(!s.tieEnabled)}
          >
            ⌒
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Pitch */}
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Pitch">
          <IconBtn
            active={s.notationAccidental === "#"}
            title="Sharp"
            onClick={() =>
              s.setNotationAccidental(s.notationAccidental === "#" ? null : "#")
            }
          >
            ♯
          </IconBtn>
          <IconBtn
            active={s.notationAccidental === "b"}
            title="Flat"
            onClick={() =>
              s.setNotationAccidental(s.notationAccidental === "b" ? null : "b")
            }
          >
            ♭
          </IconBtn>
          <IconBtn
            active={s.notationAccidental === "n"}
            title="Natural"
            onClick={() =>
              s.setNotationAccidental(s.notationAccidental === "n" ? null : "n")
            }
          >
            ♮
          </IconBtn>
          <IconBtn
            title="Enharmonic respell"
            onClick={() => {
              const cycle: Array<"#" | "b" | "n" | null> = [null, "#", "b", "n"];
              const idx = cycle.indexOf(s.notationAccidental);
              s.setNotationAccidental(cycle[(idx + 1) % cycle.length] ?? null);
            }}
          >
            ♻
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Articulation */}
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Articulation">
          <IconBtn
            active={s.articulationStaccato}
            title="Staccato"
            onClick={() => s.setArticulationStaccato(!s.articulationStaccato)}
          >
            ·
          </IconBtn>
          <IconBtn active={tenuto} title="Tenuto" onClick={() => setTenuto(!tenuto)}>
            ‒
          </IconBtn>
          <IconBtn
            active={s.articulationAccent}
            title="Accent"
            onClick={() => s.setArticulationAccent(!s.articulationAccent)}
          >
            &gt;
          </IconBtn>
          <IconBtn active={marcato} title="Marcato" onClick={() => setMarcato(!marcato)}>
            ∧
          </IconBtn>
          <IconBtn
            active={s.tieEnabled}
            title="Slur"
            onClick={() => s.setTieEnabled(!s.tieEnabled)}
          >
            ⌒
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Dynamics */}
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Dynamics">
          {DYNAMICS.map((d) => (
            <DynBtn
              key={d}
              value={d}
              active={s.dynamicMarking === d}
              onClick={() => s.setDynamicMarking(s.dynamicMarking === d ? null : d)}
            />
          ))}
          <IconBtn
            active={crescendo}
            title="Crescendo"
            onClick={() => {
              setCrescendo(!crescendo);
              setDiminuendo(false);
            }}
          >
            &lt;
          </IconBtn>
          <IconBtn
            active={diminuendo}
            title="Diminuendo"
            onClick={() => {
              setDiminuendo(!diminuendo);
              setCrescendo(false);
            }}
          >
            &gt;
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Score Events */}
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Score events">
          <input
            type="number"
            min={40}
            max={240}
            value={s.globalSettings.tempo}
            onChange={(e) =>
              s.setGlobalSettings({ tempo: Number(e.target.value) || 120 })
            }
            className="h-6 w-12 rounded border border-[#333] bg-[#111] px-1 text-center font-mono text-[9px] text-[#ddd]"
            title="Tempo (BPM)"
          />
          <KeySignatureSelect
            value={s.globalSettings.key}
            onChange={(key) => s.setGlobalSettings({ key })}
            compact
          />
          <TimeSignatureSelect
            value={s.timeSignature}
            onChange={s.setTimeSignature}
            compact
          />
          <IconBtn title="Clef (Phase 2)" onClick={() => undefined}>
            𝄞
          </IconBtn>
          <IconBtn
            title="Rehearsal mark (Phase 2)"
            onClick={() => undefined}
          >
            A
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* View */}
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="View">
          <button
            type="button"
            title="Zoom out"
            onClick={() => s.setNotationZoom(s.notationZoom - 0.1)}
            className="flex h-6 w-5 items-center justify-center rounded text-[10px] text-[#aaa] hover:bg-[#252525]"
          >
            −
          </button>
          <input
            type="range"
            min={50}
            max={200}
            value={Math.round(s.notationZoom * 100)}
            onChange={(e) => s.setNotationZoom(Number(e.target.value) / 100)}
            className="w-14"
            title="Zoom"
          />
          <button
            type="button"
            title="Zoom in"
            onClick={() => s.setNotationZoom(s.notationZoom + 0.1)}
            className="flex h-6 w-5 items-center justify-center rounded text-[10px] text-[#aaa] hover:bg-[#252525]"
          >
            +
          </button>
          {grids.map((g) => (
            <button
              key={g.label}
              type="button"
              onClick={() => s.setNotationSnapGrid(g.value)}
              className={`rounded px-1 py-0.5 text-[8px] font-semibold ${
                s.notationSnapGrid === g.value
                  ? "bg-[#444] text-white"
                  : "text-[#888] hover:bg-[#252525]"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
