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
import {
  listDynamicInsertCommands,
  listDynamicPlacementCommands,
  resolveDynamicCommands,
} from "@/lib/notation/expressive/dynamicCommandPolicy";
import {
  listHairpinInsertCommands,
  listHairpinPlacementCommands,
  resolveHairpinCommands,
} from "@/lib/notation/expressive/hairpinCommandPolicy";
import {
  listExpressionTextAddCommands,
  listExpressionTextPlacementCommands,
  listExpressionTextStyleCommands,
  resolveExpressionTextCommands,
} from "@/lib/notation/expressive/expressionTextCommandPolicy";
import {
  listPedalInsertCommands,
  listPedalStyleCommands,
  resolvePedalCommands,
} from "@/lib/notation/performance/pedalCommandPolicy";
import {
  listOttavaInsertCommands,
  listOttavaPlacementCommands,
  resolveOttavaCommands,
} from "@/lib/notation/performance/ottavaCommandPolicy";
import {
  listBetweenTremoloCommands,
  listTremoloStrokeCommands,
  resolveTremoloCommands,
} from "@/lib/notation/performance/tremoloCommandPolicy";
import {
  listArpeggioDirectionCommands,
  listArpeggioInsertCommands,
  resolveArpeggioCommands,
} from "@/lib/notation/performance/arpeggioCommandPolicy";
import {
  listGlissandoInsertCommands,
  listGlissandoLineStyleCommands,
  listGlissandoTextCommands,
  resolveGlissandoCommands,
} from "@/lib/notation/performance/glissandoCommandPolicy";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useMusicStore } from "@/store/useMusicStore";
import {
  measureHasCanonicalContent,
  resolveFullScoreStructuralCommands,
} from "@/lib/fullScoreStructural";
import { FullScoreStructuralMenuSection } from "@/components/notation/FullScoreStructuralMenuSection";
import {
  FullScoreTopologyMenuSection,
  resolveFullScoreTopologyCommands,
} from "@/components/notation/FullScoreTopologyMenuSection";
import {
  FullScoreLayoutMenuSection,
  resolveFullScoreLayoutCommands,
} from "@/components/notation/FullScoreLayoutMenuSection";
import {
  FullScoreMarkMenuSection,
  resolveFullScoreMarkMenuAvailability,
} from "@/components/notation/FullScoreMarkMenuSection";
import {
  FullScoreGenerationMenuSection,
  resolveFullScoreGenerationMenuAvailability,
} from "@/components/notation/FullScoreGenerationMenuSection";
import { getFullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction";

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
  const inputCaret = useMusicStore((s) => s.inputCaret);
  const selectedDynamicMarkId = useMusicStore((s) => s.selectedDynamicMarkId);
  const selectedHairpinId = useMusicStore((s) => s.selectedHairpinId);
  const hairpinRangeStart = useMusicStore((s) => s.hairpinRangeStart);
  const selectedPedalId = useMusicStore((s) => s.selectedPedalId);
  const pedalRangeStart = useMusicStore((s) => s.pedalRangeStart);
  const selectedOttavaId = useMusicStore((s) => s.selectedOttavaId);
  const ottavaRangeStart = useMusicStore((s) => s.ottavaRangeStart);
  const selectedTremoloId = useMusicStore((s) => s.selectedTremoloId);
  const selectedArpeggioId = useMusicStore((s) => s.selectedArpeggioId);
  const selectedGlissandoId = useMusicStore((s) => s.selectedGlissandoId);
  const selectedExpressionTextId = useMusicStore(
    (s) => s.selectedExpressionTextId
  );
  const tracks = useMusicStore((s) => s.tracks);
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
  const addDynamicMark = useMusicStore((s) => s.addDynamicMark);
  const replaceDynamicMark = useMusicStore((s) => s.replaceDynamicMark);
  const removeDynamicMark = useMusicStore((s) => s.removeDynamicMark);
  const setDynamicPlacement = useMusicStore((s) => s.setDynamicPlacement);
  const createHairpin = useMusicStore((s) => s.createHairpin);
  const removeHairpin = useMusicStore((s) => s.removeHairpin);
  const setHairpinPlacement = useMusicStore((s) => s.setHairpinPlacement);
  const setHairpinRangeStartFromCaret = useMusicStore(
    (s) => s.setHairpinRangeStartFromCaret
  );
  const createPedal = useMusicStore((s) => s.createPedal);
  const removePedal = useMusicStore((s) => s.removePedal);
  const setPedalStyle = useMusicStore((s) => s.setPedalStyle);
  const addPedalChange = useMusicStore((s) => s.addPedalChange);
  const setPedalRangeStartFromCaret = useMusicStore(
    (s) => s.setPedalRangeStartFromCaret
  );
  const createOttava = useMusicStore((s) => s.createOttava);
  const removeOttava = useMusicStore((s) => s.removeOttava);
  const setOttavaPlacement = useMusicStore((s) => s.setOttavaPlacement);
  const setOttavaRangeStartFromCaret = useMusicStore(
    (s) => s.setOttavaRangeStartFromCaret
  );
  const addSingleTremolo = useMusicStore((s) => s.addSingleTremolo);
  const createBetweenTremolo = useMusicStore((s) => s.createBetweenTremolo);
  const removeTremolo = useMusicStore((s) => s.removeTremolo);
  const setTremoloStrokes = useMusicStore((s) => s.setTremoloStrokes);
  const addArpeggio = useMusicStore((s) => s.addArpeggio);
  const removeArpeggio = useMusicStore((s) => s.removeArpeggio);
  const setArpeggioDirection = useMusicStore((s) => s.setArpeggioDirection);
  const setArpeggioSpansStaves = useMusicStore((s) => s.setArpeggioSpansStaves);
  const createGlissando = useMusicStore((s) => s.createGlissando);
  const removeGlissando = useMusicStore((s) => s.removeGlissando);
  const setGlissandoLineStyle = useMusicStore((s) => s.setGlissandoLineStyle);
  const setGlissandoText = useMusicStore((s) => s.setGlissandoText);
  const addExpressionText = useMusicStore((s) => s.addExpressionText);
  const updateExpressionText = useMusicStore((s) => s.updateExpressionText);
  const removeExpressionText = useMusicStore((s) => s.removeExpressionText);
  const setExpressionTextPlacement = useMusicStore(
    (s) => s.setExpressionTextPlacement
  );
  const setExpressionTextStyle = useMusicStore((s) => s.setExpressionTextStyle);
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

  const dynamics = useMemo(
    () =>
      resolveDynamicCommands({
        layoutMode,
        caret: {
          instrumentId: inputCaret.instrumentId ?? activeInstrument,
          staffId: inputCaret.staffId,
          measureIndex: inputCaret.measure,
          beatInMeasure: inputCaret.beatInMeasure,
        },
        selectedDynamicMarkId,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [
      layoutMode,
      inputCaret,
      selectedDynamicMarkId,
      activeInstrument,
      orchestralDocument,
    ]
  );

  const hairpins = useMemo(
    () =>
      resolveHairpinCommands({
        layoutMode,
        start: hairpinRangeStart,
        end: {
          instrumentId: inputCaret.instrumentId ?? activeInstrument,
          staffId: inputCaret.staffId,
          measureIndex: inputCaret.measure,
          beatInMeasure: inputCaret.beatInMeasure,
        },
        selectedNoteIds,
        tracks,
        selectedHairpinId,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [
      layoutMode,
      hairpinRangeStart,
      inputCaret,
      selectedNoteIds,
      tracks,
      selectedHairpinId,
      activeInstrument,
      orchestralDocument,
    ]
  );

  const pedals = useMemo(
    () =>
      resolvePedalCommands({
        layoutMode,
        start: pedalRangeStart,
        end: {
          instrumentId: inputCaret.instrumentId ?? activeInstrument,
          staffId: inputCaret.staffId,
          measureIndex: inputCaret.measure,
          beatInMeasure: inputCaret.beatInMeasure,
        },
        selectedPedalId,
        scoreEditorFocused: true,
        orchestralDocument,
        activeInstrumentId: activeInstrument,
      }),
    [
      layoutMode,
      pedalRangeStart,
      inputCaret,
      selectedPedalId,
      activeInstrument,
      orchestralDocument,
    ]
  );

  const ottavas = useMemo(
    () =>
      resolveOttavaCommands({
        layoutMode,
        start: ottavaRangeStart,
        end: {
          instrumentId: inputCaret.instrumentId ?? activeInstrument,
          staffId: inputCaret.staffId,
          measureIndex: inputCaret.measure,
          beatInMeasure: inputCaret.beatInMeasure,
        },
        selectedOttavaId,
        scoreEditorFocused: true,
        orchestralDocument,
        activeInstrumentId: activeInstrument,
      }),
    [
      layoutMode,
      ottavaRangeStart,
      inputCaret,
      selectedOttavaId,
      activeInstrument,
      orchestralDocument,
    ]
  );

  const tremolos = useMemo(
    () =>
      resolveTremoloCommands({
        layoutMode,
        selectedNoteIds,
        selectedTremoloId,
        scoreEditorFocused: true,
        orchestralDocument,
        tracks,
        activeInstrument,
      }),
    [
      layoutMode,
      selectedNoteIds,
      selectedTremoloId,
      orchestralDocument,
      tracks,
      activeInstrument,
    ]
  );

  const arpeggios = useMemo(
    () =>
      resolveArpeggioCommands({
        layoutMode,
        selectedNoteIds,
        selectedArpeggioId,
        scoreEditorFocused: true,
        orchestralDocument,
        tracks,
        activeInstrument,
      }),
    [
      layoutMode,
      selectedNoteIds,
      selectedArpeggioId,
      orchestralDocument,
      tracks,
      activeInstrument,
    ]
  );

  const glissandos = useMemo(
    () =>
      resolveGlissandoCommands({
        layoutMode,
        selectedNoteIds,
        selectedGlissandoId,
        scoreEditorFocused: true,
        orchestralDocument,
        tracks,
        activeInstrument,
      }),
    [
      layoutMode,
      selectedNoteIds,
      selectedGlissandoId,
      orchestralDocument,
      tracks,
      activeInstrument,
    ]
  );

  const expressionTexts = useMemo(
    () =>
      resolveExpressionTextCommands({
        layoutMode,
        caret: {
          instrumentId: inputCaret.instrumentId ?? activeInstrument,
          staffId: inputCaret.staffId,
          measureIndex: inputCaret.measure,
          beatInMeasure: inputCaret.beatInMeasure,
        },
        selectedExpressionTextId,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [
      layoutMode,
      inputCaret,
      selectedExpressionTextId,
      activeInstrument,
      orchestralDocument,
    ]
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
        if (layoutMode === "full") {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
          return;
        }
        if (layoutMode !== "part") return;
        if (selectedNoteIds.length === 0 && !inputCaret.staffId) return;
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {children}
      {menu && layoutMode === "full" ? (
        <div
          role="menu"
          aria-label="Full Score notation commands"
          data-full-score-structural-context-menu="true"
          data-full-score-mark-context-menu="true"
          data-full-score-generation-context-menu="true"
          data-score-structural-command-palette="true"
          data-score-mark-command-palette="true"
          data-score-topology-command-palette="true"
          data-score-generation-command-palette="true"
          data-full-score-topology-context-menu="true"
          className="fixed z-[60] min-w-[220px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-xl"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <FullScoreStructuralMenuSection
            availability={(() => {
              const interaction = getFullScoreInteractionSnapshot();
              const activeId = interaction.caret?.measureId
                ? String(interaction.caret.measureId)
                : null;
              const hasContent =
                activeId != null &&
                measureHasCanonicalContent(
                  {
                    getTracks: () => tracks,
                    getScoreEvents: () => useMusicStore.getState().scoreEvents,
                    getDocument: () => orchestralDocument,
                    pushHistory: () => undefined,
                    setScoreState: () => undefined,
                    runValidation: () => undefined,
                  },
                  activeId
                );
              return resolveFullScoreStructuralCommands({
                layoutMode: "full",
                selection: interaction.selection,
                caret: interaction.caret,
                timeline: orchestralDocument?.timeline,
                scoreEditorFocused: true,
                activeMeasureHasContent: hasContent,
                destructiveDeleteConfirmed: true,
              });
            })()}
            onAfterAction={() => setMenu(null)}
          />
          <FullScoreTopologyMenuSection
            availability={(() => {
              const interaction = getFullScoreInteractionSnapshot();
              return resolveFullScoreTopologyCommands({
                layoutMode: "full",
                scoreEditorFocused: true,
                activeInstrumentId: interaction.caret?.instrumentId ?? null,
                activeStaffId: interaction.caret?.staffId ?? null,
                hasProjectInstruments: Boolean(
                  orchestralDocument?.instruments.length
                ),
                canAddAuxiliaryStaff: true,
                canCreateDivisi: true,
                canConfigureDoubling: true,
              });
            })()}
            onAfterAction={() => setMenu(null)}
          />
          <FullScoreLayoutMenuSection
            availability={(() => {
              const interaction = getFullScoreInteractionSnapshot();
              return resolveFullScoreLayoutCommands({
                layoutMode: "full",
                scoreEditorFocused: true,
                activeMeasureId: interaction.caret?.measureId ?? null,
                activeLayoutProfileId:
                  orchestralDocument?.layoutProfiles?.find(
                    (p) => p.kind === "fullScore"
                  )?.id ?? null,
              });
            })()}
            onAfterAction={() => setMenu(null)}
          />
          <FullScoreMarkMenuSection
            availability={resolveFullScoreMarkMenuAvailability({
              tracks,
              orchestralDocument,
              scoreEditorFocused: true,
            })}
            onAfterAction={() => setMenu(null)}
          />
          <FullScoreGenerationMenuSection
            availability={resolveFullScoreGenerationMenuAvailability({
              layoutMode: "full",
              scoreEditorFocused: true,
              hasValidSource: selectedNoteIds.length > 0,
              hasValidDestination: true,
              revisionCurrent: true,
            })}
            onAfterAction={() => setMenu(null)}
          />
        </div>
      ) : null}
      {menu && layoutMode === "part" ? (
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
          data-score-dynamic-menu="true"
          data-score-dynamic-selector="true"
          data-score-hairpin-menu="true"
          data-score-expression-text-menu="true"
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
          {dynamics.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Dynamics
              </div>
              <div
                className="grid grid-cols-4 gap-0.5 px-2 py-1"
                data-score-dynamic-compact-selector="true"
              >
                {listDynamicInsertCommands().map((command) => {
                  const addState = dynamics.add[command.kind];
                  const replaceState = dynamics.replace[command.kind];
                  const enabled = addState.enabled || replaceState.enabled;
                  const useReplace = !addState.enabled && replaceState.enabled;
                  return (
                    <button
                      key={command.kind}
                      type="button"
                      role="menuitem"
                      disabled={!enabled}
                      title={
                        useReplace
                          ? replaceState.tooltip
                          : addState.enabled
                            ? addState.tooltip
                            : addState.disabledReason
                      }
                      data-command-name={`dynamic-${useReplace ? "replace" : "add"}-${command.kind}`}
                      className="rounded px-1 py-1 text-center text-[10px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={() => {
                        if (useReplace) replaceDynamicMark(command.kind);
                        else addDynamicMark(command.kind);
                        setMenu(null);
                      }}
                    >
                      {command.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                role="menuitem"
                disabled={!dynamics.remove.enabled}
                title={
                  dynamics.remove.enabled
                    ? dynamics.remove.tooltip
                    : dynamics.remove.disabledReason
                }
                data-command-name="dynamic-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeDynamicMark();
                  setMenu(null);
                }}
              >
                <span>Remove Dynamic</span>
              </button>
              {listDynamicPlacementCommands().map((command) => {
                const state = dynamics.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`dynamic-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setDynamicPlacement(command.placement);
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
          {hairpins.anyEnabled || inputCaret.staffId ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Hairpins
              </div>
              <button
                type="button"
                role="menuitem"
                title="Mark current caret as hairpin start"
                data-command-name="hairpin-set-start"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a]"
                onClick={() => {
                  setHairpinRangeStartFromCaret();
                  setMenu(null);
                }}
              >
                <span>Set Hairpin Start</span>
              </button>
              {listHairpinInsertCommands().map((command) => {
                const state = hairpins.add[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`hairpin-add-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      createHairpin(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!hairpins.remove.enabled}
                title={
                  hairpins.remove.enabled
                    ? hairpins.remove.tooltip
                    : hairpins.remove.disabledReason
                }
                data-command-name="hairpin-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeHairpin();
                  setMenu(null);
                }}
              >
                <span>Remove Hairpin</span>
              </button>
              {listHairpinPlacementCommands().map((command) => {
                const state = hairpins.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`hairpin-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setHairpinPlacement(command.placement);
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
          {pedals.anyEnabled || inputCaret.staffId ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Pedals
              </div>
              <button
                type="button"
                role="menuitem"
                title="Mark current caret as pedal start"
                data-command-name="pedal-set-start"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a]"
                onClick={() => {
                  setPedalRangeStartFromCaret();
                  setMenu(null);
                }}
              >
                <span>Set Pedal Start</span>
              </button>
              {listPedalInsertCommands().map((command) => {
                const state = pedals.add[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`pedal-add-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      createPedal(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!pedals.addChange.enabled}
                title={
                  pedals.addChange.enabled
                    ? pedals.addChange.tooltip
                    : pedals.addChange.disabledReason
                }
                data-command-name="pedal-add-change"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  addPedalChange();
                  setMenu(null);
                }}
              >
                <span>Add Pedal Change</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!pedals.remove.enabled}
                title={
                  pedals.remove.enabled
                    ? pedals.remove.tooltip
                    : pedals.remove.disabledReason
                }
                data-command-name="pedal-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removePedal();
                  setMenu(null);
                }}
              >
                <span>Remove Pedal</span>
              </button>
              {listPedalStyleCommands().map((command) => {
                const state = pedals.style[command.style];
                return (
                  <button
                    key={command.style}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`pedal-style-${command.style}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setPedalStyle(command.style);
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
          {ottavas.anyEnabled || inputCaret.staffId ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Ottavas
              </div>
              <button
                type="button"
                role="menuitem"
                title="Mark current caret as ottava start"
                data-command-name="ottava-set-start"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a]"
                onClick={() => {
                  setOttavaRangeStartFromCaret();
                  setMenu(null);
                }}
              >
                <span>Set Ottava Start</span>
              </button>
              {listOttavaInsertCommands().map((command) => {
                const state = ottavas.add[command.kind];
                return (
                  <button
                    key={command.kind}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`ottava-add-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      createOttava(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!ottavas.remove.enabled}
                title={
                  ottavas.remove.enabled
                    ? ottavas.remove.tooltip
                    : ottavas.remove.disabledReason
                }
                data-command-name="ottava-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeOttava();
                  setMenu(null);
                }}
              >
                <span>Remove Ottava</span>
              </button>
              {listOttavaPlacementCommands().map((command) => {
                const state = ottavas.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`ottava-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setOttavaPlacement(command.placement);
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
          {tremolos.anyEnabled ? (
            <>
              <div
                className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
                data-score-tremolo-menu="true"
              >
                Tremolos
              </div>
              {listTremoloStrokeCommands().map((command) => {
                const state = tremolos.addSingle[command.strokes];
                return (
                  <button
                    key={`tremolo-add-${command.strokes}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tremolo-add-${command.strokes}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      addSingleTremolo(command.strokes);
                      setMenu(null);
                    }}
                  >
                    <span>Add {command.label}</span>
                  </button>
                );
              })}
              {listBetweenTremoloCommands().map((command) => {
                const state = tremolos.createBetween[command.strokes];
                return (
                  <button
                    key={`tremolo-between-${command.strokes}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tremolo-between-${command.strokes}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      createBetweenTremolo(command.strokes);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!tremolos.remove.enabled}
                title={
                  tremolos.remove.enabled
                    ? tremolos.remove.tooltip
                    : tremolos.remove.disabledReason
                }
                data-command-name="tremolo-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeTremolo();
                  setMenu(null);
                }}
              >
                <span>Remove Tremolo</span>
              </button>
              {listTremoloStrokeCommands().map((command) => {
                const state = tremolos.setStrokes[command.strokes];
                return (
                  <button
                    key={`tremolo-strokes-${command.strokes}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`tremolo-strokes-${command.strokes}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setTremoloStrokes(command.strokes);
                      setMenu(null);
                    }}
                  >
                    <span>Strokes: {command.strokes}</span>
                  </button>
                );
              })}
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {arpeggios.anyEnabled ? (
            <>
              <div
                className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
                data-score-arpeggio-menu="true"
              >
                Arpeggios
              </div>
              {listArpeggioInsertCommands().map((command) => {
                const state =
                  command.style === "normal"
                    ? arpeggios.addNormal
                    : arpeggios.addStraight;
                return (
                  <button
                    key={`arpeggio-add-${command.style}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`arpeggio-add-${command.style}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      addArpeggio(command.style);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              {listArpeggioDirectionCommands().map((command) => {
                const state = arpeggios.direction[command.direction];
                return (
                  <button
                    key={`arpeggio-direction-${command.direction}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`arpeggio-direction-${command.direction}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setArpeggioDirection(command.direction);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!arpeggios.spansStaves.enabled}
                title={
                  arpeggios.spansStaves.enabled
                    ? arpeggios.spansStaves.tooltip
                    : arpeggios.spansStaves.disabledReason
                }
                data-command-name="arpeggio-span-staves"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  setArpeggioSpansStaves(true);
                  setMenu(null);
                }}
              >
                <span>Span Paired Staves</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!arpeggios.remove.enabled}
                title={
                  arpeggios.remove.enabled
                    ? arpeggios.remove.tooltip
                    : arpeggios.remove.disabledReason
                }
                data-command-name="arpeggio-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeArpeggio();
                  setMenu(null);
                }}
              >
                <span>Remove</span>
              </button>
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {glissandos.anyEnabled ? (
            <>
              <div
                className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
                data-score-glissando-menu="true"
              >
                Glissando / Portamento
              </div>
              {listGlissandoInsertCommands().map((command) => {
                const state =
                  command.kind === "glissando"
                    ? glissandos.addGlissando
                    : glissandos.addPortamento;
                return (
                  <button
                    key={`glissando-add-${command.kind}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`glissando-add-${command.kind}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      createGlissando(command.kind);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              {listGlissandoLineStyleCommands().map((command) => {
                const state = glissandos.lineStyle[command.lineStyle];
                return (
                  <button
                    key={`glissando-style-${command.lineStyle}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`glissando-style-${command.lineStyle}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setGlissandoLineStyle(command.lineStyle);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              {listGlissandoTextCommands().map((command) => {
                const textKey =
                  command.text === "none"
                    ? "none"
                    : command.text === "gliss."
                      ? "gliss."
                      : "port.";
                const state = glissandos.text[command.text];
                return (
                  <button
                    key={`glissando-text-${textKey}`}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`glissando-text-${textKey}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setGlissandoText(command.text);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!glissandos.remove.enabled}
                title={
                  glissandos.remove.enabled
                    ? glissandos.remove.tooltip
                    : glissandos.remove.disabledReason
                }
                data-command-name="glissando-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeGlissando();
                  setMenu(null);
                }}
              >
                <span>Remove</span>
              </button>
              <div className="my-1 border-t border-[#2a2a2a]" />
            </>
          ) : null}
          {expressionTexts.anyEnabled ? (
            <>
              <div className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
                Expression / Technique
              </div>
              {listExpressionTextAddCommands().map((command) => {
                const state = expressionTexts.add[command.category];
                return (
                  <button
                    key={command.category}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`expression-text-add-${command.category}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      const entered =
                        typeof window !== "undefined"
                          ? window.prompt(
                              command.category === "technique"
                                ? "Technique text"
                                : "Expression text",
                              command.category === "technique"
                                ? "pizz."
                                : "dolce"
                            )
                          : null;
                      if (entered == null) return;
                      addExpressionText(command.category, entered);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="menuitem"
                disabled={!expressionTexts.update.enabled}
                title={
                  expressionTexts.update.enabled
                    ? expressionTexts.update.tooltip
                    : expressionTexts.update.disabledReason
                }
                data-command-name="expression-text-update"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  const current =
                    orchestralDocument?.expressiveMarks?.expressionTexts?.[
                      String(selectedExpressionTextId)
                    ]?.text ?? "";
                  const entered =
                    typeof window !== "undefined"
                      ? window.prompt("Edit expression text", current)
                      : null;
                  if (entered == null) return;
                  updateExpressionText(entered);
                  setMenu(null);
                }}
              >
                <span>Edit Text…</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!expressionTexts.remove.enabled}
                title={
                  expressionTexts.remove.enabled
                    ? expressionTexts.remove.tooltip
                    : expressionTexts.remove.disabledReason
                }
                data-command-name="expression-text-remove"
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  removeExpressionText();
                  setMenu(null);
                }}
              >
                <span>Remove Text</span>
              </button>
              {listExpressionTextPlacementCommands().map((command) => {
                const state = expressionTexts.placement[command.placement];
                return (
                  <button
                    key={command.placement}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`expression-text-placement-${command.placement}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setExpressionTextPlacement(command.placement);
                      setMenu(null);
                    }}
                  >
                    <span>{command.label}</span>
                  </button>
                );
              })}
              {listExpressionTextStyleCommands().map((command) => {
                const state = expressionTexts.style[command.style];
                return (
                  <button
                    key={command.style}
                    type="button"
                    role="menuitem"
                    disabled={!state.enabled}
                    title={state.enabled ? state.tooltip : state.disabledReason}
                    data-command-name={`expression-text-style-${command.style}`}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      setExpressionTextStyle(command.style);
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
