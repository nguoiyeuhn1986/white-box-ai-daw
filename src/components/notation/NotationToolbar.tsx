"use client";

import { useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import type { NotationDuration } from "@/types/music";
import { ScoreEventActions } from "./ScoreEventActions";
import { useOrchestralToolbarSurface } from "@/hooks/useOrchestralToolbarSurface";
import { logToolbarStateDiagnostic } from "@/lib/engraving/toolbarStateDiagnostics";
import type { OrchestralToolbarCommandName } from "@/lib/engraving/orchestralToolbarCommandPolicy";
import { resolveOrchestralEditingCapability } from "@/lib/engraving/orchestralEditingCapability";

const DURATIONS: { id: NotationDuration; label: string; icon: string }[] = [
  { id: "w", label: "Whole", icon: "𝅝" },
  { id: "h", label: "Half", icon: "𝅗𝅥" },
  { id: "q", label: "Quarter", icon: "♩" },
  { id: "8", label: "Eighth", icon: "♪" },
];

const DYNAMICS = ["pp", "p", "mp", "mf", "f", "ff"] as const;

function ToolbarSep() {
  return <div className="mx-1.5 h-6 w-px shrink-0 bg-[#333]" aria-hidden />;
}

function IconBtn({
  active,
  onClick,
  title,
  children,
  disabled,
  commandName,
  policy,
}: {
  active?: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
  disabled?: boolean;
  commandName?: OrchestralToolbarCommandName;
  policy?: "enabled" | "disabled";
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      data-command-name={commandName}
      data-command-policy={policy}
      onClick={() => {
        if (disabled) return;
        onClick();
      }}
      className={`flex h-[34px] min-h-[34px] min-w-[34px] items-center justify-center rounded px-1.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "bg-[#444] text-white"
          : "text-[#ddd] hover:bg-[#252525] hover:text-white"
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
  disabled,
  title,
}: {
  value: string;
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      data-command-name="dynamics"
      data-command-policy={disabled ? "disabled" : "enabled"}
      onClick={() => {
        if (disabled) return;
        onClick();
      }}
      className={`h-[34px] min-h-[34px] rounded px-1.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? "bg-[#444] text-white" : "text-[#bbb] hover:bg-[#252525] hover:text-[#eee]"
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
  const surface = useOrchestralToolbarSurface();
  const [tenuto, setTenuto] = useState(false);
  const [marcato, setMarcato] = useState(false);
  const [crescendo, setCrescendo] = useState(false);
  const [diminuendo, setDiminuendo] = useState(false);

  const { policy, reasons, renderSource } = surface;
  const noteDisabled = policy.noteEntry === "disabled";
  const durationDisabled = policy.durationPalette === "disabled";
  const articDisabled = policy.articulations === "disabled";
  const dynDisabled = policy.dynamics === "disabled";
  const capability = resolveOrchestralEditingCapability({
    rendererActive: surface.orchestralFullScoreActive,
    scoreEditMode: s.scoreEditMode,
    noteInputEnabled: !noteDisabled,
    editEnabled: policy.editCommands === "enabled",
  });

  const blockOrRun = (
    command: OrchestralToolbarCommandName,
    enabled: boolean,
    run: () => void
  ) => {
    if (!enabled) {
      logToolbarStateDiagnostic(
        "UNSUPPORTED_COMMAND_IN_READONLY_MODE",
        `Blocked toolbar command ${command}`,
        {
          commandName: command,
          commandPolicy: "disabled",
          rendererSource: renderSource,
        }
      );
      return;
    }
    run();
  };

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
      data-render-source={renderSource}
      data-orchestral-capability={
        capability
      }
    >
      <div className="flex h-10 min-h-[40px] items-center overflow-x-auto px-2.5">
        {/* Tools */}
        <div
          className="flex shrink-0 items-center gap-0.5"
          role="group"
          aria-label="Tools"
          data-toolbar-group="note-entry"
        >
          <IconBtn
            active={s.scoreEditMode === "select" && s.notationTool !== "eraser"}
            title={
              noteDisabled
                ? reasons.noteEntry
                : "Select"
            }
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () =>
                s.setScoreEditMode("select")
              )
            }
          >
            ↖
          </IconBtn>
          <IconBtn
            active={s.scoreEditMode === "noteInput" && s.notationTool === "pen"}
            title={
              noteDisabled ? reasons.noteEntry : "Note Input (N)"
            }
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () =>
                s.setScoreEditMode("noteInput")
              )
            }
          >
            ✎
          </IconBtn>
          <IconBtn
            active={s.notationTool === "eraser"}
            title={noteDisabled ? reasons.noteEntry : "Eraser"}
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () =>
                s.setNotationTool("eraser")
              )
            }
          >
            ⌫
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Duration */}
        <div
          className="flex shrink-0 items-center gap-0.5"
          role="group"
          aria-label="Duration"
          data-toolbar-group="duration-palette"
        >
          {DURATIONS.map((d) => (
            <IconBtn
              key={d.id}
              active={s.notationDuration === d.id}
              title={durationDisabled ? reasons.durationPalette : d.label}
              disabled={durationDisabled}
              commandName="durationPalette"
              policy={policy.durationPalette}
              onClick={() =>
                blockOrRun("durationPalette", !durationDisabled, () =>
                  s.setNotationDuration(d.id)
                )
              }
            >
              {d.icon}
            </IconBtn>
          ))}
          <IconBtn
            active={s.scoreEditMode === "noteInput" && s.notationTool === "rest"}
            title={
              durationDisabled
                ? reasons.durationPalette
                : "Rest (R in Note Input)"
            }
            disabled={durationDisabled}
            commandName="durationPalette"
            policy={policy.durationPalette}
            onClick={() =>
              blockOrRun("durationPalette", !durationDisabled, () =>
                s.setNotationTool("rest")
              )
            }
          >
            𝄽
          </IconBtn>
          <IconBtn
            active={s.notationDotted}
            title={durationDisabled ? reasons.durationPalette : "Dot"}
            disabled={durationDisabled}
            commandName="durationPalette"
            policy={policy.durationPalette}
            onClick={() =>
              blockOrRun("durationPalette", !durationDisabled, () =>
                s.setNotationDotted(!s.notationDotted)
              )
            }
          >
            ·
          </IconBtn>
          <IconBtn
            active={s.tieEnabled}
            title={durationDisabled ? reasons.durationPalette : "Tie"}
            disabled={durationDisabled}
            commandName="durationPalette"
            policy={policy.durationPalette}
            onClick={() =>
              blockOrRun("durationPalette", !durationDisabled, () =>
                s.setTieEnabled(!s.tieEnabled)
              )
            }
          >
            ⌒
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Pitch */}
        <div
          className="flex shrink-0 items-center gap-0.5"
          role="group"
          aria-label="Pitch"
          data-toolbar-group="pitch-entry"
        >
          <IconBtn
            active={s.notationAccidental === "#"}
            title={noteDisabled ? reasons.noteEntry : "Sharp"}
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () =>
                s.setNotationAccidental(
                  s.notationAccidental === "#" ? null : "#"
                )
              )
            }
          >
            ♯
          </IconBtn>
          <IconBtn
            active={s.notationAccidental === "b"}
            title={noteDisabled ? reasons.noteEntry : "Flat"}
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () =>
                s.setNotationAccidental(
                  s.notationAccidental === "b" ? null : "b"
                )
              )
            }
          >
            ♭
          </IconBtn>
          <IconBtn
            active={s.notationAccidental === "n"}
            title={noteDisabled ? reasons.noteEntry : "Natural"}
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () =>
                s.setNotationAccidental(
                  s.notationAccidental === "n" ? null : "n"
                )
              )
            }
          >
            ♮
          </IconBtn>
          <IconBtn
            title={
              noteDisabled ? reasons.noteEntry : "Enharmonic respell"
            }
            disabled={noteDisabled}
            commandName="noteEntry"
            policy={policy.noteEntry}
            onClick={() =>
              blockOrRun("noteEntry", !noteDisabled, () => {
                const cycle: Array<"#" | "b" | "n" | null> = [
                  null,
                  "#",
                  "b",
                  "n",
                ];
                const idx = cycle.indexOf(s.notationAccidental);
                s.setNotationAccidental(cycle[(idx + 1) % cycle.length] ?? null);
              })
            }
          >
            ♻
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Articulation */}
        <div
          className="flex shrink-0 items-center gap-0.5"
          role="group"
          aria-label="Articulation"
          data-toolbar-group="articulations"
        >
          <IconBtn
            active={s.articulationStaccato}
            title={articDisabled ? reasons.articulations : "Staccato"}
            disabled={articDisabled}
            commandName="articulations"
            policy={policy.articulations}
            onClick={() =>
              blockOrRun("articulations", !articDisabled, () =>
                s.setArticulationStaccato(!s.articulationStaccato)
              )
            }
          >
            ·
          </IconBtn>
          <IconBtn
            active={tenuto}
            title={articDisabled ? reasons.articulations : "Tenuto"}
            disabled={articDisabled}
            commandName="articulations"
            policy={policy.articulations}
            onClick={() =>
              blockOrRun("articulations", !articDisabled, () =>
                setTenuto(!tenuto)
              )
            }
          >
            ‒
          </IconBtn>
          <IconBtn
            active={s.articulationAccent}
            title={articDisabled ? reasons.articulations : "Accent"}
            disabled={articDisabled}
            commandName="articulations"
            policy={policy.articulations}
            onClick={() =>
              blockOrRun("articulations", !articDisabled, () =>
                s.setArticulationAccent(!s.articulationAccent)
              )
            }
          >
            &gt;
          </IconBtn>
          <IconBtn
            active={marcato}
            title={articDisabled ? reasons.articulations : "Marcato"}
            disabled={articDisabled}
            commandName="articulations"
            policy={policy.articulations}
            onClick={() =>
              blockOrRun("articulations", !articDisabled, () =>
                setMarcato(!marcato)
              )
            }
          >
            ∧
          </IconBtn>
          <IconBtn
            active={s.tieEnabled}
            title={articDisabled ? reasons.articulations : "Slur"}
            disabled={articDisabled}
            commandName="articulations"
            policy={policy.articulations}
            onClick={() =>
              blockOrRun("articulations", !articDisabled, () =>
                s.setTieEnabled(!s.tieEnabled)
              )
            }
          >
            ⌒
          </IconBtn>
        </div>

        <ToolbarSep />

        {/* Dynamics */}
        <div
          className="flex shrink-0 items-center gap-0.5"
          role="group"
          aria-label="Dynamics"
          data-toolbar-group="dynamics"
        >
          {DYNAMICS.map((d) => (
            <DynBtn
              key={d}
              value={d}
              active={s.dynamicMarking === d}
              disabled={dynDisabled}
              title={dynDisabled ? reasons.dynamics : d}
              onClick={() =>
                blockOrRun("dynamics", !dynDisabled, () =>
                  s.setDynamicMarking(s.dynamicMarking === d ? null : d)
                )
              }
            />
          ))}
          <IconBtn
            active={crescendo}
            title={dynDisabled ? reasons.dynamics : "Crescendo"}
            disabled={dynDisabled}
            commandName="dynamics"
            policy={policy.dynamics}
            onClick={() =>
              blockOrRun("dynamics", !dynDisabled, () => {
                setCrescendo(!crescendo);
                setDiminuendo(false);
              })
            }
          >
            &lt;
          </IconBtn>
          <IconBtn
            active={diminuendo}
            title={dynDisabled ? reasons.dynamics : "Diminuendo"}
            disabled={dynDisabled}
            commandName="dynamics"
            policy={policy.dynamics}
            onClick={() =>
              blockOrRun("dynamics", !dynDisabled, () => {
                setDiminuendo(!diminuendo);
                setCrescendo(false);
              })
            }
          >
            &gt;
          </IconBtn>
        </div>

        <ToolbarSep />

        <ScoreEventActions />

        <ToolbarSep />

        {/* Zoom — always supported */}
        <div
          className="flex shrink-0 items-center gap-1 rounded border border-[#2f2f2f] bg-[#101010] px-1.5 py-0.5"
          role="group"
          aria-label="Zoom"
          data-toolbar-group="zoom"
          data-command-name="zoom"
          data-command-policy={policy.zoom}
        >
          <button
            type="button"
            title="Zoom out"
            data-command-name="zoom"
            data-command-policy="enabled"
            onClick={() => s.setNotationZoom(s.notationZoom - 0.1)}
            className="flex h-[34px] min-h-[34px] w-8 items-center justify-center rounded text-[13px] text-[#ddd] hover:bg-[#252525]"
          >
            −
          </button>
          <input
            type="range"
            min={50}
            max={200}
            value={Math.round(s.notationZoom * 100)}
            onChange={(e) => s.setNotationZoom(Number(e.target.value) / 100)}
            className="w-16"
            title="Zoom"
            aria-label="Notation zoom"
            data-command-name="zoom"
            data-command-policy="enabled"
          />
          <button
            type="button"
            title="Zoom in"
            data-command-name="zoom"
            data-command-policy="enabled"
            onClick={() => s.setNotationZoom(s.notationZoom + 0.1)}
            className="flex h-[34px] min-h-[34px] w-8 items-center justify-center rounded text-[13px] text-[#ddd] hover:bg-[#252525]"
          >
            +
          </button>
          <span
            className="min-w-[2.5rem] text-right font-mono text-[12px] font-semibold text-[#8ab4f8]"
            data-notation-zoom-percent={Math.round(s.notationZoom * 100)}
          >
            {Math.round(s.notationZoom * 100)}%
          </span>
        </div>

        <ToolbarSep />

        <div
          className="flex shrink-0 items-center gap-1"
          role="group"
          aria-label="Snap grid"
          data-toolbar-group="navigation"
          data-command-name="editCommands"
          data-command-policy={policy.editCommands}
        >
          {grids.map((g) => (
            <button
              key={g.label}
              type="button"
              disabled={policy.editCommands === "disabled"}
              data-command-name="editCommands"
              data-command-policy={policy.editCommands}
              title={
                policy.editCommands === "disabled"
                  ? reasons.editCommands
                  : `Snap ${g.label}`
              }
              onClick={() =>
                blockOrRun("editCommands", policy.editCommands === "enabled", () =>
                  s.setNotationSnapGrid(g.value)
                )
              }
              className={`h-[34px] min-h-[34px] rounded px-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                s.notationSnapGrid === g.value
                  ? "bg-[#444] text-white"
                  : "text-[#aaa] hover:bg-[#252525] hover:text-[#ddd]"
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
