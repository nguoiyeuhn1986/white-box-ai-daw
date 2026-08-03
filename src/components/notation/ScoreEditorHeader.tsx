"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useComposerFocus } from "@/hooks/useComposerFocus";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useOrchestralToolbarSurface } from "@/hooks/useOrchestralToolbarSurface";
import { resolveEditScope } from "@/lib/workstation/editScope";
import { resolvePartStaffMoveCommands } from "@/lib/notation/partStaffMoveCommandPolicy";
import {
  listScoreVoiceCommands,
  listValidVoiceOrdinalsForStaff,
  resolvePartVoiceCatalog,
  resolveVoiceAssignmentCommands,
  type VoiceOrdinal,
} from "@/lib/notation/voices";
import {
  resolveFullScoreStaffMoveCommands,
  resolveFullScoreStaffTargetsByDirection,
  resolveFullScoreVoiceAssignCommands,
  resolveFullScoreVoiceTargetsByOrdinal,
} from "@/lib/fullScoreEdit";
import {
  measureHasCanonicalContent,
  resolveFullScoreStructuralCommands,
} from "@/lib/fullScoreStructural";
import {
  FullScoreStructuralMenuSection,
} from "@/components/notation/FullScoreStructuralMenuSection";
import {
  FullScoreTopologyMenuSection,
  resolveFullScoreTopologyCommands,
} from "@/components/notation/FullScoreTopologyMenuSection";
import {
  deriveFullScoreCommandTarget,
  getFullScoreInteractionSnapshot,
  subscribeFullScoreInteraction,
} from "@/lib/fullScoreInteraction";
import { useMusicStore } from "@/store/useMusicStore";
import {
  SCORE_EDIT_MODE_LABELS,
  type ScoreEditMode,
} from "@/types/scoreEditMode";
import { FullScoreInputModeControl } from "@/components/notation/FullScoreInputModeControl";

const MODE_STYLE: Record<
  ScoreEditMode,
  { border: string; bg: string; text: string }
> = {
  select: { border: "#444", bg: "#1a1a1a", text: "#ccc" },
  noteInput: { border: "#2563eb", bg: "#172554", text: "#93c5fd" },
  insert: { border: "#7c3aed", bg: "#2e1065", text: "#ddd6fe" },
  repitch: { border: "#d97706", bg: "#451a03", text: "#fcd34d" },
  chordInput: { border: "#059669", bg: "#064e3b", text: "#6ee7b7" },
};

function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  dataToolbarGroup,
  dataCommandName,
  dataCommandPolicy,
}: {
  value: T;
  options: {
    id: T;
    label: string;
    disabled?: boolean;
    title?: string;
    dataCommandName?: string;
    dataCommandPolicy?: "enabled" | "disabled";
  }[];
  onChange: (id: T) => void;
  ariaLabel: string;
  dataToolbarGroup?: string;
  dataCommandName?: string;
  dataCommandPolicy?: "enabled" | "disabled";
}) {
  return (
    <div
      className="flex shrink-0 items-center rounded border border-[#333] bg-[#111]"
      role="group"
      aria-label={ariaLabel}
      data-toolbar-group={dataToolbarGroup}
      data-command-name={dataCommandName}
      data-command-policy={dataCommandPolicy}
    >
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          disabled={opt.disabled}
          title={opt.title}
          data-command-name={opt.dataCommandName ?? dataCommandName}
          data-command-policy={
            opt.dataCommandPolicy ??
            (opt.disabled ? "disabled" : dataCommandPolicy)
          }
          onClick={() => {
            if (opt.disabled) return;
            onChange(opt.id);
          }}
          className={`h-[34px] min-h-[34px] shrink-0 px-3 text-[12px] font-medium transition-colors first:rounded-l last:rounded-r disabled:cursor-not-allowed disabled:opacity-40 ${
            value === opt.id
              ? "bg-[#333] text-white"
              : "text-[#bbb] hover:bg-[#1a1a1a] hover:text-[#eee]"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function useFullScoreSelectionRevision() {
  return useSyncExternalStore(
    subscribeFullScoreInteraction,
    () => getFullScoreInteractionSnapshot().selection.revision,
    () => 0
  );
}

function CompactVoiceSelector({
  editCommandsDisabled,
  editReason,
}: {
  editCommandsDisabled: boolean;
  editReason?: string;
}) {
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const inputCaret = useMusicStore((s) => s.inputCaret);
  const setInputVoice = useMusicStore((s) => s.setInputVoice);
  const assignSelectedNotesToVoice = useMusicStore(
    (s) => s.assignSelectedNotesToVoice
  );
  const reassignFullScoreSelectionVoice = useMusicStore(
    (s) => s.reassignFullScoreSelectionVoice
  );
  const { layoutMode } = useScoreEditorView();
  const fsSelectionRevision = useFullScoreSelectionRevision();

  const catalog = useMemo(
    () =>
      resolvePartVoiceCatalog({
        instrumentId: activeInstrument,
        orchestralDocument,
      }),
    [activeInstrument, orchestralDocument]
  );

  const validOrdinals = useMemo(() => {
    if (!catalog || !inputCaret.staffId) return [1, 2, 3, 4] as VoiceOrdinal[];
    return listValidVoiceOrdinalsForStaff({
      staffId: inputCaret.staffId,
      voiceDefinitions: catalog.voices,
    });
  }, [catalog, inputCaret.staffId]);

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

  const fsVoiceAssign = useMemo(() => {
    void fsSelectionRevision;
    return resolveFullScoreVoiceAssignCommands({
      layoutMode,
      selection: getFullScoreInteractionSnapshot().selection,
      document: orchestralDocument,
      scoreEditorFocused: true,
    });
  }, [layoutMode, orchestralDocument, fsSelectionRevision]);

  if (layoutMode !== "part" && layoutMode !== "full") return null;
  if (layoutMode === "full" && !fsVoiceAssign.anyEnabled) return null;

  const ordinals: VoiceOrdinal[] = [1, 2, 3, 4];
  const hasSelection =
    layoutMode === "full"
      ? deriveFullScoreCommandTarget(
          getFullScoreInteractionSnapshot().selection
        ).noteIds.length > 0
      : selectedNoteIds.length > 0;
  const assignAvailability =
    layoutMode === "full" ? fsVoiceAssign : voiceAssign;

  return (
    <div
      className="flex h-[34px] min-h-[34px] shrink-0 items-center gap-0.5 rounded border border-[#333] bg-[#111] px-1"
      role="group"
      aria-label="Active voice"
      data-score-voice-selector="true"
      title="Active input Voice 1–4"
    >
      <span className="px-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]">
        Voice
      </span>
      {ordinals.map((ordinal) => {
        const validOnStaff =
          layoutMode === "full" ? true : validOrdinals.includes(ordinal);
        const assignState = assignAvailability.byOrdinal[ordinal];
        const disabled =
          layoutMode === "full"
            ? !assignState.enabled
            : editCommandsDisabled || !validOnStaff;
        const active = layoutMode === "part" && inputCaret.voice === ordinal;
        const tooltip =
          layoutMode === "full"
            ? assignState.enabled
              ? assignState.tooltip
              : assignState.disabledReason
            : editCommandsDisabled
              ? editReason
              : !validOnStaff
                ? `Voice ${ordinal} is not available on this staff`
                : hasSelection && assignState.enabled
                  ? `Assign selection + set active Voice ${ordinal} (Ctrl+Alt+${ordinal})`
                  : `Set active input Voice ${ordinal}`;
        return (
          <button
            key={ordinal}
            type="button"
            disabled={disabled}
            title={tooltip}
            data-command-name="assignSelectionToVoice"
            data-command-policy={disabled ? "disabled" : "enabled"}
            onClick={() => {
              if (disabled) return;
              if (layoutMode === "full") {
                if (!orchestralDocument) return;
                const resolved = resolveFullScoreVoiceTargetsByOrdinal({
                  selection: getFullScoreInteractionSnapshot().selection,
                  document: orchestralDocument,
                  ordinal,
                });
                if (!resolved.ok) return;
                reassignFullScoreSelectionVoice(
                  resolved.targetVoiceByInstrumentId
                );
                return;
              }
              setInputVoice(ordinal);
              if (hasSelection && assignState.enabled) {
                assignSelectedNotesToVoice(ordinal);
              }
            }}
            className={`flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-[11px] font-semibold ${
              active
                ? "bg-[#2563eb] text-white"
                : "text-[#aaa] hover:bg-[#222] hover:text-[#eee]"
            } disabled:cursor-not-allowed disabled:opacity-40`}
          >
            {ordinal}
          </button>
        );
      })}
    </div>
  );
}

function ViewOptionsMenu({
  editCommandsDisabled,
  editReason,
}: {
  editCommandsDisabled: boolean;
  editReason?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const notationDotted = useMusicStore((s) => s.notationDotted);
  const showMeasureNumbers = useMusicStore((s) => s.showMeasureNumbers);
  const historyPast = useMusicStore((s) => s.historyPast);
  const historyFuture = useMusicStore((s) => s.historyFuture);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);

  const setNotationDotted = useMusicStore((s) => s.setNotationDotted);
  const setShowMeasureNumbers = useMusicStore((s) => s.setShowMeasureNumbers);
  const undoNotation = useMusicStore((s) => s.undoNotation);
  const redoNotation = useMusicStore((s) => s.redoNotation);
  const copySelection = useMusicStore((s) => s.copySelection);
  const pasteClipboard = useMusicStore((s) => s.pasteClipboard);
  const duplicateMeasure = useMusicStore((s) => s.duplicateMeasure);
  const clearActiveTrack = useMusicStore((s) => s.clearActiveTrack);
  const quickSaveScore = useMusicStore((s) => s.quickSaveScore);
  const quickLoadScore = useMusicStore((s) => s.quickLoadScore);
  const moveSelectedNotesToPartStaff = useMusicStore(
    (s) => s.moveSelectedNotesToPartStaff
  );
  const assignSelectedNotesToVoice = useMusicStore(
    (s) => s.assignSelectedNotesToVoice
  );
  const reassignFullScoreSelectionStaff = useMusicStore(
    (s) => s.reassignFullScoreSelectionStaff
  );
  const reassignFullScoreSelectionVoice = useMusicStore(
    (s) => s.reassignFullScoreSelectionVoice
  );
  const { layoutMode } = useScoreEditorView();
  const fsSelectionRevision = useFullScoreSelectionRevision();

  const partStaffMove = useMemo(
    () =>
      resolvePartStaffMoveCommands({
        layoutMode,
        activeInstrument,
        selectedNoteIds,
        scoreEditorFocused: true,
        orchestralDocument,
      }),
    [layoutMode, activeInstrument, selectedNoteIds, orchestralDocument]
  );

  const partVoiceAssign = useMemo(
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

  const fsStaffMove = useMemo(() => {
    void fsSelectionRevision;
    return resolveFullScoreStaffMoveCommands({
      layoutMode,
      selection: getFullScoreInteractionSnapshot().selection,
      document: orchestralDocument,
      scoreEditorFocused: true,
    });
  }, [layoutMode, orchestralDocument, fsSelectionRevision]);

  const fsVoiceAssign = useMemo(() => {
    void fsSelectionRevision;
    return resolveFullScoreVoiceAssignCommands({
      layoutMode,
      selection: getFullScoreInteractionSnapshot().selection,
      document: orchestralDocument,
      scoreEditorFocused: true,
    });
  }, [layoutMode, orchestralDocument, fsSelectionRevision]);

  const fsStructural = useMemo(() => {
    void fsSelectionRevision;
    const interaction = getFullScoreInteractionSnapshot();
    const activeId = interaction.caret?.measureId
      ? String(interaction.caret.measureId)
      : null;
    const hasContent =
      activeId != null &&
      orchestralDocument != null &&
      measureHasCanonicalContent(
        {
          getTracks: () => useMusicStore.getState().tracks,
          getScoreEvents: () => useMusicStore.getState().scoreEvents,
          getDocument: () => useMusicStore.getState().orchestralDocument,
          pushHistory: () => undefined,
          setScoreState: () => undefined,
          runValidation: () => undefined,
        },
        activeId
      );
    return resolveFullScoreStructuralCommands({
      layoutMode,
      selection: interaction.selection,
      caret: interaction.caret,
      timeline: orchestralDocument?.timeline,
      scoreEditorFocused: true,
      activeMeasureHasContent: hasContent,
      destructiveDeleteConfirmed: true,
    });
  }, [layoutMode, orchestralDocument, fsSelectionRevision]);

  const fsTopology = useMemo(() => {
    void fsSelectionRevision;
    const interaction = getFullScoreInteractionSnapshot();
    return resolveFullScoreTopologyCommands({
      layoutMode,
      scoreEditorFocused: true,
      activeInstrumentId: interaction.caret?.instrumentId ?? null,
      activeStaffId: interaction.caret?.staffId ?? null,
      hasProjectInstruments: Boolean(orchestralDocument?.instruments.length),
      canAddAuxiliaryStaff: true,
      canCreateDivisi: true,
      canConfigureDoubling: true,
    });
  }, [layoutMode, orchestralDocument, fsSelectionRevision]);

  const staffMove = layoutMode === "full" ? fsStaffMove : partStaffMove;
  const voiceAssign = layoutMode === "full" ? fsVoiceAssign : partVoiceAssign;

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const item = (
    label: string,
    action: () => void,
    checked?: boolean,
    disabled?: boolean,
    title?: string
  ) => (
    <button
      type="button"
      disabled={disabled}
      title={title}
      data-command-name="editCommands"
      data-command-policy={disabled ? "disabled" : "enabled"}
      onClick={() => {
        if (disabled) return;
        action();
        setOpen(false);
      }}
      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
    >
      {label}
      {checked !== undefined && (
        <span className="text-[10px] text-[#888]">{checked ? "✓" : ""}</span>
      )}
    </button>
  );

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="h-[34px] min-h-[34px] rounded border border-[#333] bg-[#111] px-2.5 text-[12px] font-medium text-[#bbb] hover:bg-[#1a1a1a] hover:text-[#eee]"
        title="View options"
      >
        View ▾
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-[220px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-lg">
          {item(
            "Undo",
            undoNotation,
            undefined,
            editCommandsDisabled || historyPast.length === 0,
            editCommandsDisabled ? editReason : undefined
          )}
          {item(
            "Redo",
            redoNotation,
            undefined,
            editCommandsDisabled || historyFuture.length === 0,
            editCommandsDisabled ? editReason : undefined
          )}
          <div className="my-1 border-t border-[#333]" />
          {item(
            "Copy",
            copySelection,
            undefined,
            editCommandsDisabled,
            editCommandsDisabled ? editReason : undefined
          )}
          {item(
            "Paste",
            () => pasteClipboard(activeMeasure ?? 0),
            undefined,
            editCommandsDisabled,
            editCommandsDisabled ? editReason : undefined
          )}
          {layoutMode !== "full"
            ? item(
                "Duplicate measure",
                () => duplicateMeasure(activeMeasure ?? 0),
                undefined,
                editCommandsDisabled,
                editCommandsDisabled ? editReason : undefined
              )
            : null}
          {item(
            "Clear track",
            clearActiveTrack,
            undefined,
            editCommandsDisabled,
            editCommandsDisabled ? editReason : undefined
          )}
          {layoutMode === "full" ? (
            <>
              <div className="my-1 border-t border-[#333]" />
              <FullScoreStructuralMenuSection
                availability={fsStructural}
                onAfterAction={() => setOpen(false)}
              />
              <FullScoreTopologyMenuSection
                availability={fsTopology}
                onAfterAction={() => setOpen(false)}
              />
            </>
          ) : null}
          <div className="my-1 border-t border-[#333]" />
          {item(
            "Move to upper staff",
            () => {
              if (layoutMode === "full") {
                if (!orchestralDocument) return;
                const resolved = resolveFullScoreStaffTargetsByDirection({
                  selection: getFullScoreInteractionSnapshot().selection,
                  document: orchestralDocument,
                  direction: "upper",
                });
                if (!resolved.ok) return;
                reassignFullScoreSelectionStaff(
                  resolved.targetStaffByInstrumentId
                );
                return;
              }
              moveSelectedNotesToPartStaff("upper");
            },
            undefined,
            layoutMode === "full"
              ? !staffMove.upper.enabled
              : editCommandsDisabled || !staffMove.upper.enabled,
            layoutMode === "full"
              ? staffMove.upper.enabled
                ? staffMove.upper.tooltip
                : staffMove.upper.disabledReason
              : editCommandsDisabled
                ? editReason
                : staffMove.upper.enabled
                  ? staffMove.upper.tooltip
                  : staffMove.upper.disabledReason
          )}
          {item(
            "Move to lower staff",
            () => {
              if (layoutMode === "full") {
                if (!orchestralDocument) return;
                const resolved = resolveFullScoreStaffTargetsByDirection({
                  selection: getFullScoreInteractionSnapshot().selection,
                  document: orchestralDocument,
                  direction: "lower",
                });
                if (!resolved.ok) return;
                reassignFullScoreSelectionStaff(
                  resolved.targetStaffByInstrumentId
                );
                return;
              }
              moveSelectedNotesToPartStaff("lower");
            },
            undefined,
            layoutMode === "full"
              ? !staffMove.lower.enabled
              : editCommandsDisabled || !staffMove.lower.enabled,
            layoutMode === "full"
              ? staffMove.lower.enabled
                ? staffMove.lower.tooltip
                : staffMove.lower.disabledReason
              : editCommandsDisabled
                ? editReason
                : staffMove.lower.enabled
                  ? staffMove.lower.tooltip
                  : staffMove.lower.disabledReason
          )}
          <div className="my-1 border-t border-[#333]" />
          {listScoreVoiceCommands().map((command) => {
            const state = voiceAssign.byOrdinal[command.ordinal];
            return (
              <div key={command.id}>
                {item(
                  `${command.label} · ${command.shortcutHint}`,
                  () => {
                    if (layoutMode === "full") {
                      if (!orchestralDocument) return;
                      const resolved = resolveFullScoreVoiceTargetsByOrdinal({
                        selection: getFullScoreInteractionSnapshot().selection,
                        document: orchestralDocument,
                        ordinal: command.ordinal,
                      });
                      if (!resolved.ok) return;
                      reassignFullScoreSelectionVoice(
                        resolved.targetVoiceByInstrumentId
                      );
                      return;
                    }
                    assignSelectedNotesToVoice(command.ordinal);
                  },
                  undefined,
                  layoutMode === "full"
                    ? !state.enabled
                    : editCommandsDisabled || !state.enabled,
                  layoutMode === "full"
                    ? state.enabled
                      ? state.tooltip
                      : state.disabledReason
                    : editCommandsDisabled
                      ? editReason
                      : state.enabled
                        ? state.tooltip
                        : state.disabledReason
                )}
              </div>
            );
          })}
          <div className="my-1 border-t border-[#333]" />
          {item(
            "Dotted note",
            () => setNotationDotted(!notationDotted),
            notationDotted,
            editCommandsDisabled,
            editCommandsDisabled ? editReason : undefined
          )}
          {item(
            "Measure numbers",
            () => setShowMeasureNumbers(!showMeasureNumbers),
            showMeasureNumbers
          )}
          <div className="my-1 border-t border-[#333]" />
          {item("Quick save", quickSaveScore)}
          {item("Quick load", quickLoadScore)}
        </div>
      )}
    </div>
  );
}

export function ScoreEditorHeader() {
  const { active: focusScore, toggle: toggleFocus } = useComposerFocus();
  const { layoutMode, scrollMode, pitchMode, setLayoutMode, setScrollMode, setPitchMode } =
    useScoreEditorView();
  const surface = useOrchestralToolbarSurface();

  const scoreEditMode = useMusicStore((s) => s.scoreEditMode);
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);

  const scope = useMemo(
    () =>
      resolveEditScope({
        projectTree,
        selectedProjectNodeId,
        activeInstrument,
        layoutMode,
      }),
    [projectTree, selectedProjectNodeId, activeInstrument, layoutMode]
  );

  const modeLabel = SCORE_EDIT_MODE_LABELS[scoreEditMode];
  const modeStyle = MODE_STYLE[scoreEditMode];

  return (
    <header
      className="flex h-11 min-h-[44px] shrink-0 items-center gap-2.5 overflow-x-auto border-b border-[#2a2a2a] bg-[#0f0f0f] px-2.5"
      data-render-source={surface.renderSource}
    >
      <SegmentedControl
        ariaLabel="Score layout"
        value={layoutMode}
        onChange={setLayoutMode}
        dataToolbarGroup="layout-mode"
        options={[
          { id: "full", label: "Full Score" },
          { id: "part", label: "Current Part" },
        ]}
      />

      <div className="h-5 w-px shrink-0 bg-[#333]" aria-hidden />

      {layoutMode === "part" ? (
        <span
          className="shrink-0 rounded border px-2.5 py-1 text-[11px] font-bold tracking-wide"
          style={{
            borderColor: modeStyle.border,
            backgroundColor: modeStyle.bg,
            color: modeStyle.text,
          }}
          title="Current editing mode"
        >
          {modeLabel}
        </span>
      ) : (
        <FullScoreInputModeControl />
      )}

      {surface.renderSource === "fixture-override" ? (
        <span
          className="shrink-0 rounded border border-amber-600/70 bg-amber-950/80 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-200"
          data-fixture-override-badge="true"
          title="Renderer is showing a fixed QA fixture; score-level controls are disabled"
        >
          Fixture Override Active
        </span>
      ) : null}

      <div className="h-5 w-px shrink-0 bg-[#333]" aria-hidden />

      <SegmentedControl
        ariaLabel="Scroll mode"
        value={scrollMode}
        onChange={setScrollMode}
        dataToolbarGroup="view-mode"
        dataCommandName="pageContinuous"
        dataCommandPolicy={surface.policy.pageContinuous}
        options={[
          { id: "page", label: "Page" },
          { id: "continuous", label: "Continuous" },
        ]}
      />

      <SegmentedControl
        ariaLabel="Pitch display"
        value={pitchMode}
        onChange={(id) => {
          const next = id as string;
          if (
            (next === "written" || next === "transposed") &&
            surface.policy.transposedPitch === "disabled"
          ) {
            return;
          }
          setPitchMode(next === "transposed" ? "written" : next);
        }}
        dataToolbarGroup="pitch-mode"
        dataCommandName="pitchMode"
        dataCommandPolicy={surface.policy.pitchMode}
        options={[
          {
            id: "concert",
            label: "Concert",
            dataCommandName: "pitchMode",
            dataCommandPolicy: "enabled",
          },
          {
            id: "written",
            label: "Written",
            disabled: surface.policy.transposedPitch === "disabled",
            title: surface.reasons.transposedPitch,
            dataCommandName: "transposedPitch",
            dataCommandPolicy: surface.policy.transposedPitch,
          },
        ]}
      />

      <div className="h-5 w-px shrink-0 bg-[#333]" aria-hidden />

      <span className="hidden min-w-0 truncate text-[11px] text-[#888] sm:inline" title={scope.summary}>
        {scope.summary}
      </span>

      <div className="flex-1" />

      <CompactVoiceSelector
        editCommandsDisabled={surface.policy.editCommands === "disabled"}
        editReason={surface.reasons.editCommands}
      />

      <button
        type="button"
        onClick={toggleFocus}
        title={focusScore ? "Exit Focus Score (F)" : "Focus Score (F)"}
        className={`h-[34px] min-h-[34px] shrink-0 rounded border px-2.5 text-[12px] font-semibold transition-colors ${
          focusScore
            ? "border-[#ffd166] bg-[#2a2418] text-[#ffd166] hover:bg-[#3d3520]"
            : "border-[#444] bg-[#1a1a1a] text-[#ddd] hover:bg-[#252525]"
        }`}
      >
        {focusScore ? "Exit Focus" : "Focus Score"}
      </button>

      <ViewOptionsMenu
        editCommandsDisabled={surface.policy.editCommands === "disabled"}
        editReason={surface.reasons.editCommands}
      />
    </header>
  );
}
