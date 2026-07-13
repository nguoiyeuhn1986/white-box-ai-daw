"use client";

import { useEffect, useMemo, useState } from "react";
import {
  listScoreVoiceCommands,
  resolveVoiceAssignmentCommands,
} from "@/lib/notation/voices";
import {
  listCrossStaffPlacementCommands,
  resolveCrossStaffPlacementCommands,
} from "@/lib/notation/crossStaffPlacementCommandPolicy";
import {
  listCrossStaffBeamCommands,
  resolveCrossStaffBeamCommands,
} from "@/lib/notation/crossStaffBeamCommandPolicy";
import {
  listTieCommands,
  listTiePlacementCommands,
  resolveTieCommands,
} from "@/lib/notation/tieCommandPolicy";
import {
  listSlurCommands,
  listSlurPlacementCommands,
  resolveSlurCommands,
} from "@/lib/notation/slurCommandPolicy";
import {
  listTupletBracketCommands,
  listTupletCommands,
  listTupletNumberDisplayCommands,
  listTupletRatioCommands,
  resolveTupletCommands,
} from "@/lib/notation/tupletCommandPolicy";
import {
  listBeamOverrideCommands,
  resolveBeamOverrideCommands,
} from "@/lib/notation/beamOverrideCommandPolicy";
import {
  listArticulationAddCommands,
  listArticulationPlacementCommands,
  resolveArticulationCommands,
} from "@/lib/notation/expressive/articulationCommandPolicy";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useMusicStore } from "@/store/useMusicStore";

type MenuState = { x: number; y: number } | null;

/**
 * Compact score context menu: cross-staff display, beams, and Voice actions.
 * Mounted on the notation editor root — not a permanent toolbar block.
 */
export function ScoreVoiceContextMenuHost({
  children,
}: {
  children: React.ReactNode;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const assignSelectedNotesToVoice = useMusicStore(
    (s) => s.assignSelectedNotesToVoice
  );
  const placeSelectedNotesOnDisplayStaff = useMusicStore(
    (s) => s.placeSelectedNotesOnDisplayStaff
  );
  const applyCrossStaffBeamCommand = useMusicStore(
    (s) => s.applyCrossStaffBeamCommand
  );
  const applyTieCommand = useMusicStore((s) => s.applyTieCommand);
  const setSelectedTiePlacement = useMusicStore(
    (s) => s.setSelectedTiePlacement
  );
  const applySlurCommand = useMusicStore((s) => s.applySlurCommand);
  const setSelectedSlurPlacement = useMusicStore(
    (s) => s.setSelectedSlurPlacement
  );
  const applyTupletCommand = useMusicStore((s) => s.applyTupletCommand);
  const setSelectedTupletBracket = useMusicStore(
    (s) => s.setSelectedTupletBracket
  );
  const setSelectedTupletNumberDisplay = useMusicStore(
    (s) => s.setSelectedTupletNumberDisplay
  );
  const applyBeamOverrideCommand = useMusicStore(
    (s) => s.applyBeamOverrideCommand
  );
  const addArticulation = useMusicStore((s) => s.addArticulation);
  const removeArticulation = useMusicStore((s) => s.removeArticulation);
  const setArticulationPlacement = useMusicStore(
    (s) => s.setArticulationPlacement
  );
  const { layoutMode } = useScoreEditorView();

  const voiceAssign = useMemo(
    () =>
      resolveVoiceAssignmentCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const crossStaff = useMemo(
    () =>
      resolveCrossStaffPlacementCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const crossStaffBeams = useMemo(
    () =>
      resolveCrossStaffBeamCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const ties = useMemo(
    () =>
      resolveTieCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const slurs = useMemo(
    () =>
      resolveSlurCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const tuplets = useMemo(
    () =>
      resolveTupletCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const beamOverrides = useMemo(
    () =>
      resolveBeamOverrideCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const articulations = useMemo(
    () =>
      resolveArticulationCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      onContextMenu={(event) => {
        if (layoutMode !== "part" || selectedNoteIds.length === 0) return;
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {children}
      {menu ? (
        <div
          role="menu"
          aria-label="Score note commands"
          data-score-voice-context-menu="true"
          data-score-voice-command-palette="true"
          data-score-cross-staff-menu="true"
          data-score-cross-staff-beam-menu="true"
          data-score-tie-menu="true"
          data-score-slur-menu="true"
          data-score-tuplet-menu="true"
          data-score-beam-override-menu="true"
          data-score-articulation-menu="true"
          data-score-articulation-selector="true"
          className="fixed z-[60] min-w-[200px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-xl"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {crossStaff.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Staff placement
              </div>
              {listCrossStaffPlacementCommands().map((command) => {
                const state = crossStaff[command.target];
                return (
                  <button
                    key={command.target}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`cross-staff-${command.target}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      placeSelectedNotesOnDisplayStaff(command.target);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                    <span className="text-[9px] text-[#666]">
                      {command.shortcut}
                    </span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {crossStaffBeams.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Cross-staff beam
              </div>
              {listCrossStaffBeamCommands().map((command) => {
                const state = crossStaffBeams[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`cross-staff-beam-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      applyCrossStaffBeamCommand(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                    <span className="text-[9px] text-[#666]">
                      {command.shortcut}
                    </span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {ties.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Tie
              </div>
              {listTieCommands().map((command) => {
                const state = ties[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tie-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      applyTieCommand(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                    <span className="text-[9px] text-[#666]">
                      {command.shortcut}
                    </span>
                  </button>
                );
              })}
              {listTiePlacementCommands().map((command) => {
                const state = ties.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tie-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setSelectedTiePlacement(command.placement);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {slurs.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Slur
              </div>
              {listSlurCommands().map((command) => {
                const state = slurs[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`slur-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      applySlurCommand(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                    <span className="text-[9px] text-[#666]">
                      {command.shortcut}
                    </span>
                  </button>
                );
              })}
              {listSlurPlacementCommands().map((command) => {
                const state = slurs.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`slur-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setSelectedSlurPlacement(command.placement);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {tuplets.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Tuplet
              </div>
              {listTupletCommands().map((command) => {
                const state =
                  command.kind === "createTriplet"
                    ? tuplets.createTriplet
                    : tuplets.remove;
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tuplet-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      applyTupletCommand(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                    <span className="text-[9px] text-[#666]">
                      {command.shortcut}
                    </span>
                  </button>
                );
              })}
              {listTupletRatioCommands().map((command) => {
                const state = tuplets.createRatio;
                return (
                  <button
                    key={`${command.ratio.actualNotes}:${command.ratio.normalNotes}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tuplet-ratio-${command.ratio.actualNotes}-${command.ratio.normalNotes}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      applyTupletCommand("createRatio", command.ratio);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              {listTupletBracketCommands().map((command) => {
                const state = tuplets.bracket[command.bracket];
                return (
                  <button
                    key={command.bracket}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tuplet-bracket-${command.bracket}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setSelectedTupletBracket(command.bracket);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              {listTupletNumberDisplayCommands().map((command) => {
                const state = tuplets.numberDisplay[command.numberDisplay];
                return (
                  <button
                    key={command.numberDisplay}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tuplet-number-${command.numberDisplay}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setSelectedTupletNumberDisplay(command.numberDisplay);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {beamOverrides.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Beam
              </div>
              {listBeamOverrideCommands().map((command) => {
                const state = beamOverrides[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`beam-override-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      applyBeamOverrideCommand(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                    {command.shortcut ? (
                      <span className="text-[9px] text-[#666]">
                        {command.shortcut}
                      </span>
                    ) : null}
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {articulations.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Articulation
              </div>
              {listArticulationAddCommands().map((command) => {
                const state = articulations.add[command.kind];
                return (
                  <button
                    key={`add-${command.kind}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`articulation-add-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      addArticulation(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>Add {command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!articulations.remove.enabled}
                title={
                  articulations.remove.enabled
                    ? articulations.remove.tooltip
                    : articulations.remove.disabledReason
                }
                data-command-name="articulation-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeArticulation();
                  setMenu(null);
                }}
              >
                <span>Remove Articulation</span>
              </button>
              {listArticulationPlacementCommands().map((command) => {
                const state = articulations.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`articulation-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setArticulationPlacement(command.placement);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
            Voice
          </div>
          {listScoreVoiceCommands().map((command) => {
            const state = voiceAssign.byOrdinal[command.ordinal];
            return (
              <button
                key={command.id}
                type="button"
                role="menuitem"
                disabled={!state.enabled}
                title={state.enabled ? state.tooltip : state.disabledReason}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  assignSelectedNotesToVoice(command.ordinal);
                  setMenu(null);
                }}
              >
                <span>{command.label}</span>
                <span className="text-[9px] text-[#666]">{command.shortcutHint}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
