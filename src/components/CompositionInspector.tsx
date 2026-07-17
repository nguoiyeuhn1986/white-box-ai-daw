"use client";

import { useCallback, useMemo, useState, type KeyboardEvent } from "react";
import { runInspectorExplain, runInspectorImprove } from "@/lib/inspectorAiActions";
import { pushInspectorHistory } from "@/lib/inspectorHistoryStore";
import { durationToBeats } from "@/lib/notationUtils";
import { ACCENT } from "@/lib/designTokens";
import { useCompositionInspectorSnapshot } from "@/hooks/useCompositionInspectorSnapshot";
import { useInspectorHistory } from "@/hooks/useInspectorHistory";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { useMusicStore } from "@/store/useMusicStore";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";
import { FullScoreStructuralMenuSection } from "@/components/notation/FullScoreStructuralMenuSection";
import {
  measureHasCanonicalContent,
  resolveFullScoreStructuralCommands,
} from "@/lib/fullScoreStructural";
import {
  canCommitFullScoreInspectorNoteEdit,
  canCommitFullScoreInspectorRelationEdit,
  canCommitFullScoreInspectorRhythmicEdit,
  canCommitFullScoreInspectorExpressiveEdit,
  canCommitFullScoreInspectorHairpinExpressionEdit,
  canCommitFullScoreInspectorPerformanceEdit,
  getFullScoreInteractionSnapshot,
  signalFullScoreReadOnlyMutation,
} from "@/lib/fullScoreInteraction";
import {
  buildRepitchChangesFromAbsolutePitch,
  parsePitchStringToFullScoreInput,
  resolveFullScoreVoiceTargetsByOrdinal,
} from "@/lib/fullScoreEdit";
import { notationDurationToFullScoreBase } from "@/lib/fullScoreInput";
import type {
  InspectorContextKind,
  InspectorFieldDef,
  InspectorAiSuggestion,
  InspectorActionCapabilities,
} from "@/types/compositionInspector";
import type { NotationDuration, TrackFamily } from "@/types/music";
import { SUPPORTED_ARTICULATION_KINDS } from "@/types/expressiveMarks";

const CONTEXT_HINTS: Partial<Record<InspectorContextKind, string>> = {
  none: "Select a note, measure, or project item",
  note: "Single note selected on the score",
  rest: "Rest selected on the score",
  chord: "Harmonic analysis for the active measure chord",
  measure: "Score metadata and harmony for the active measure",
  phrase: "Select a phrase or motif in Project Explorer",
  theme: "Select a theme in Project Explorer",
  movement: "Select a movement in Project Explorer",
  track: "Active orchestra track overview",
  range: "Multiple notes selected across measures",
  tie: "Selected tie curve — edits do not modify notes",
  slur: "Selected slur curve — edits do not modify notes",
  tuplet: "Selected tuplet bracket/number — edits do not modify notes",
  beam: "Selected explicit beam override — edits do not modify notes",
  articulationMark: "Selected articulation — edits do not modify notes",
  dynamicMark: "Selected dynamic — edits do not modify notes",
  hairpin: "Selected hairpin — edits do not modify notes",
  expressionText: "Selected expression/technique text — edits do not modify notes",
};

const CONTEXT_SECTIONS: Partial<Record<InspectorContextKind, string>> = {
  note: "Note Properties",
  rest: "Rest Properties",
  chord: "Harmonic Analysis",
  measure: "Measure Context",
  phrase: "Phrase Analysis",
  movement: "Movement Overview",
  range: "Range Analysis",
  track: "Track Overview",
  tie: "Tie Relation",
  slur: "Slur Relation",
  tuplet: "Tuplet Relation",
  beam: "Beam Override",
  articulationMark: "Articulation Mark",
  dynamicMark: "Dynamic Mark",
  hairpin: "Hairpin",
  expressionText: "Expression Text",
};

const VALID_DURATIONS = new Set(["w", "h", "q", "8", "16", "32"]);

function parseDurationEdit(value: string): {
  writtenDuration?: NotationDuration;
  dotted?: boolean;
  duration?: number;
} | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dotted = trimmed.endsWith(".");
  const core = dotted ? trimmed.slice(0, -1) : trimmed;
  if (VALID_DURATIONS.has(core)) {
    const writtenDuration = core as NotationDuration;
    return {
      writtenDuration,
      dotted,
      duration: durationToBeats(writtenDuration) * (dotted ? 1.5 : 1),
    };
  }
  const beats = Number(trimmed);
  if (!Number.isNaN(beats) && beats > 0) {
    return { duration: beats };
  }
  return null;
}

function findNoteTrack(
  tracks: ReturnType<typeof useMusicStore.getState>["tracks"],
  noteId: string,
  activeTrack: TrackFamily
): TrackFamily | null {
  if (tracks[activeTrack].some((n) => n.id === noteId)) return activeTrack;
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    if (tracks[family].some((n) => n.id === noteId)) return family;
  }
  return null;
}

function InspectorFieldRow({
  field,
  onEdit,
  forceEdit,
  onEditSessionEnd,
}: {
  field: InspectorFieldDef;
  onEdit: (field: InspectorFieldDef, nextValue: string) => void;
  forceEdit?: boolean;
  onEditSessionEnd?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(field.value);
  const showEdit = editing || (forceEdit && field.editable);

  const copyValue = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      /* ignore */
    }
  }, [field.value]);

  const commit = () => {
    setEditing(false);
    if (draft !== field.value) {
      onEdit(field, draft);
      return;
    }
    onEditSessionEnd?.();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") {
      setDraft(field.value);
      setEditing(false);
      onEditSessionEnd?.();
    }
  };

  return (
    <div className="group border-b border-[#252525] py-2.5">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-[10px] font-medium uppercase tracking-wider text-[#666]">
          {field.label}
        </dt>
        <div className="flex items-center gap-1">
          {(field.copyable ?? true) && (
            <button
              type="button"
              title="Copy"
              onClick={copyValue}
              className="hidden h-5 rounded px-1 text-[8px] text-[#666] hover:bg-[#222] hover:text-[#ccc] group-hover:inline"
            >
              Copy
            </button>
          )}
          {field.editable && !showEdit && (
            <button
              type="button"
              title="Edit"
              onClick={() => {
                setDraft(field.value);
                setEditing(true);
              }}
              className="hidden h-5 rounded px-1 text-[8px] text-[#5b9cf5] hover:bg-[#222] group-hover:inline"
            >
              Edit
            </button>
          )}
        </div>
      </div>

      {showEdit && field.editable ? (
        field.editKind === "toggle" ? (
          <button
            type="button"
            className="mt-1 rounded border border-[#444] bg-[#1a1a1a] px-2 py-1 text-[12px] text-[#eee]"
            onClick={() => {
              if (
                field.editTarget &&
                "property" in field.editTarget &&
                (field.editTarget.property === "remove" ||
                  field.editTarget.property === "restoreAuto" ||
                  field.editTarget.property === "accent")
              ) {
                if (field.editTarget.property === "accent") {
                  const next = field.value === "Marcato" ? "—" : "Marcato";
                  onEdit(field, next);
                } else {
                  onEdit(field, field.value);
                }
                setEditing(false);
                return;
              }
              const next = field.value === "Marcato" ? "—" : "Marcato";
              onEdit(field, next);
              setEditing(false);
            }}
          >
            {field.editTarget &&
            "property" in field.editTarget &&
            (field.editTarget.property === "remove" ||
              field.editTarget.property === "restoreAuto")
              ? field.value
              : "Toggle accent"}
          </button>
        ) : (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={onKeyDown}
            className="mt-1 w-full rounded border border-[#444] bg-[#141414] px-2 py-1 text-[12px] text-[#eee] outline-none focus:border-[#5b9cf5]"
          />
        )
      ) : (
        <dd
          className="mt-0.5 text-[13px] font-semibold leading-snug text-[#eee]"
          style={{ color: field.accent ?? "#eee" }}
        >
          {field.value}
        </dd>
      )}
    </div>
  );
}

function InspectorActionBar({
  actions,
  historyCount,
  historyOpen,
  improving,
  showImproveWithAi,
  onEdit,
  onCopy,
  onUndo,
  onToggleHistory,
  onExplain,
  onImprove,
}: {
  actions: InspectorActionCapabilities;
  historyCount: number;
  historyOpen: boolean;
  improving: boolean;
  showImproveWithAi: boolean;
  onEdit: () => void;
  onCopy: () => void;
  onUndo: () => void;
  onToggleHistory: () => void;
  onExplain: () => void;
  onImprove: () => void;
}) {
  const btn =
    "rounded border border-[#333] px-2 py-0.5 text-[9px] font-medium transition-colors disabled:opacity-40";

  return (
    <div className="mt-3 flex flex-wrap gap-1">
      <button
        type="button"
        onClick={onEdit}
        disabled={!actions.edit.enabled}
        title={actions.edit.reason}
        className={`${btn} text-[#5b9cf5] hover:border-[#555]`}
      >
        Edit
      </button>
      <button
        type="button"
        onClick={onCopy}
        disabled={!actions.copy.enabled}
        title={actions.copy.reason}
        className={`${btn} text-[#888] hover:border-[#555] hover:text-[#ccc]`}
      >
        Copy
      </button>
      <button
        type="button"
        onClick={onUndo}
        disabled={!actions.undo.enabled}
        title={actions.undo.reason}
        className={`${btn} text-[#888] hover:border-[#555] hover:text-[#ccc]`}
      >
        Undo
      </button>
      <button
        type="button"
        onClick={onToggleHistory}
        disabled={!actions.history.enabled}
        title={actions.history.reason}
        className={`${btn} ${historyOpen ? "text-white" : "text-[#888]"} hover:border-[#555] hover:text-[#ccc]`}
      >
        View history{historyCount > 0 ? ` (${historyCount})` : ""}
      </button>
      <button
        type="button"
        onClick={onExplain}
        disabled={!actions.explain.enabled}
        title={actions.explain.reason}
        className={`${btn} text-[#b794f6] hover:border-[#555]`}
      >
        AI Explain
      </button>
      <button
        type="button"
        disabled={!actions.improve.enabled || improving}
        title={actions.improve.reason}
        onClick={onImprove}
        className={`${btn} text-[#7ddf7d] hover:border-[#555]`}
      >
        {improving ? "…" : showImproveWithAi ? "Improve with AI" : "AI Improve"}
      </button>
    </div>
  );
}

function AiSuggestionCard({
  suggestion,
  onExplain,
  onImprove,
}: {
  suggestion: InspectorAiSuggestion;
  onExplain: () => void;
  onImprove: () => void;
}) {
  return (
    <li className="rounded border border-[#2a2a2a] bg-[#141414] px-2.5 py-2">
      <p className="text-[11px] font-semibold text-[#ddd]">{suggestion.title}</p>
      <p className="mt-0.5 text-[10px] leading-snug text-[#777]">{suggestion.detail}</p>
      <div className="mt-2 flex gap-1">
        <button
          type="button"
          onClick={onExplain}
          className="rounded border border-[#333] px-2 py-0.5 text-[9px] text-[#b794f6] hover:border-[#555]"
        >
          Explain
        </button>
        <button
          type="button"
          onClick={onImprove}
          className="rounded border border-[#333] px-2 py-0.5 text-[9px] text-[#7ddf7d] hover:border-[#555]"
        >
          Apply
        </button>
      </div>
    </li>
  );
}

export function CompositionInspector() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [improving, setImproving] = useState(false);
  const [editSession, setEditSession] = useState<{
    scopeKey: string;
    fieldId: string;
  } | null>(null);
  const history = useInspectorHistory();
  const {
    snapshot,
    actions,
    selectedNoteIds,
  } = useCompositionInspectorSnapshot();
  const { focusInspectorVisible } = useScoreEditorView();
  const { panels } = useWorkspaceLayout();

  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const selectedNotationRelation = useMusicStore((s) => s.selectedNotationRelation);
  const selectedExpressiveMark = useMusicStore((s) => s.selectedExpressiveMark);
  const selectedPerformanceMark = useMusicStore((s) => s.selectedPerformanceMark);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const tracks = useMusicStore((s) => s.tracks);

  const inspectorSelectionKey = useMemo(
    () =>
      [
        snapshot.contextKind,
        snapshot.title,
        selectedNoteIds.join(","),
        selectedProjectNodeId ?? "",
        selectedNotationRelation
          ? `${selectedNotationRelation.relationType}:${selectedNotationRelation.relationId}`
          : "",
        selectedExpressiveMark
          ? `${selectedExpressiveMark.markType}:${selectedExpressiveMark.markId}`
          : "",
        selectedPerformanceMark
          ? `${selectedPerformanceMark.markType}:${selectedPerformanceMark.markId}`
          : "",
        activeMeasure ?? "",
        activeTrack,
      ].join("|"),
    [
      snapshot.contextKind,
      snapshot.title,
      selectedNoteIds,
      selectedProjectNodeId,
      selectedNotationRelation,
      selectedExpressiveMark,
      selectedPerformanceMark,
      activeMeasure,
      activeTrack,
    ]
  );

  const editSessionScopeKey = `${inspectorSelectionKey}|${panels.inspectorContext.visible ? "1" : "0"}|${focusInspectorVisible ? "1" : "0"}`;

  const updateNote = useMusicStore((s) => s.updateNote);
  const repitchNote = useMusicStore((s) => s.repitchNote);
  const setMeasureChord = useMusicStore((s) => s.setMeasureChord);
  const setLeitmotif = useMusicStore((s) => s.setLeitmotif);
  const undoNotation = useMusicStore((s) => s.undoNotation);

  const editableFields = useMemo(
    () => snapshot.fields.filter((f) => f.editable),
    [snapshot.fields]
  );

  const activeEditSession =
    editSession &&
    editSession.scopeKey === editSessionScopeKey &&
    editableFields.some((field) => field.id === editSession.fieldId)
      ? editSession
      : null;
  const editMode = activeEditSession !== null;
  const firstEditableFieldId = activeEditSession?.fieldId ?? null;

  const clearEditSession = useCallback(() => {
    setEditSession(null);
  }, []);

  const displayFields = useMemo(
    () => snapshot.fields.filter((f) => f.id !== "ai-suggestions" && f.id !== "ai-improve"),
    [snapshot.fields]
  );

  const handleFieldEdit = useCallback(
    (field: InspectorFieldDef, nextValue: string) => {
      const layoutMode = getScoreEditorViewSnapshot().layoutMode;

      if (layoutMode === "full") {
        if (
          !canCommitFullScoreInspectorNoteEdit("full", field.id) &&
          !canCommitFullScoreInspectorRelationEdit("full", field.id) &&
          !canCommitFullScoreInspectorRhythmicEdit("full", field.id) &&
          !canCommitFullScoreInspectorExpressiveEdit("full", field.id) &&
          !canCommitFullScoreInspectorHairpinExpressionEdit("full", field.id) &&
          !canCommitFullScoreInspectorPerformanceEdit("full", field.id)
        ) {
          signalFullScoreReadOnlyMutation("inspectorEdit");
          return;
        }
        // Only commit when value actually changed (mixed/"—" cancels).
        if (nextValue.trim() === field.value.trim()) return;
        if (nextValue.trim() === "Mixed" || nextValue.trim() === "—") return;

        const target = field.editTarget;
        if (!target) return;
        const store = useMusicStore.getState();

        if (target.type === "tie") {
          if (target.property === "remove") {
            store.deleteSelectedNotationRelation();
            return;
          }
          const placement = nextValue.trim().toLowerCase();
          if (
            placement === "auto" ||
            placement === "above" ||
            placement === "below"
          ) {
            store.setSelectedTiePlacement(placement);
          }
          return;
        }

        if (target.type === "slur") {
          if (target.property === "remove") {
            store.deleteSelectedNotationRelation();
            return;
          }
          const placement = nextValue.trim().toLowerCase();
          if (
            placement === "auto" ||
            placement === "above" ||
            placement === "below"
          ) {
            store.setSelectedSlurPlacement(placement);
          }
          return;
        }

        if (target.type === "tuplet") {
          if (target.property === "remove") {
            store.deleteSelectedNotationRelation();
            return;
          }
          if (target.property === "bracket") {
            const bracket = nextValue.trim().toLowerCase();
            if (bracket === "auto" || bracket === "show" || bracket === "hide") {
              store.setSelectedTupletBracket(bracket);
            }
            return;
          }
          if (target.property === "numberDisplay") {
            const display = nextValue.trim().toLowerCase();
            if (display === "number" || display === "ratio") {
              store.setSelectedTupletNumberDisplay(display);
            }
            return;
          }
          return;
        }

        if (target.type === "beam") {
          if (target.property === "remove") {
            store.deleteSelectedNotationRelation();
            return;
          }
          if (target.property === "restoreAuto") {
            store.applyBeamOverrideCommand("restoreAuto");
          }
          return;
        }

        if (target.type === "expressiveMark") {
          if (target.property === "remove") {
            store.deleteSelectedExpressiveMark();
            return;
          }
          const value = nextValue.trim().toLowerCase();
          const mark = store.selectedExpressiveMark;
          if (target.property === "placement") {
            if (value === "auto" || value === "above" || value === "below") {
              if (mark?.markType === "articulation") {
                store.setSelectedArticulationPlacement(value);
              } else if (mark?.markType === "dynamic") {
                store.setDynamicPlacement(value);
              } else if (mark?.markType === "hairpin") {
                store.setHairpinPlacement(value);
              } else if (mark?.markType === "expressionText") {
                store.setExpressionTextPlacement(value);
              }
            }
            return;
          }
          if (target.property === "kind") {
            if (mark?.markType === "articulation") {
              if (
                (SUPPORTED_ARTICULATION_KINDS as readonly string[]).includes(
                  value
                )
              ) {
                store.setSelectedArticulationKind(value as never);
              }
            } else if (mark?.markType === "dynamic") {
              store.replaceDynamicMark(nextValue.trim() as never);
            } else if (mark?.markType === "hairpin") {
              if (value === "crescendo" || value === "diminuendo") {
                store.setSelectedHairpinKind(value);
              }
            }
            return;
          }
          if (target.property === "text") {
            store.updateExpressionText(nextValue);
            return;
          }
          if (target.property === "style") {
            if (value === "italic" || value === "roman" || value === "bold") {
              store.setExpressionTextStyle(value);
            }
            return;
          }
          if (target.property === "category") {
            if (value === "expression" || value === "technique") {
              store.setExpressionTextCategory(value);
            }
            return;
          }
          return;
        }

        if (target.type === "performanceMark") {
          if (target.property === "remove") {
            store.deleteSelectedPerformanceMark();
            return;
          }
          const mark = store.selectedPerformanceMark;
          const value = nextValue.trim().toLowerCase();
          if (target.property === "kind") {
            if (mark?.markType === "pedal") {
              if (
                value === "sustain" ||
                value === "sostenuto" ||
                value === "unacorda"
              ) {
                store.setPedalKind(
                  value === "unacorda" ? "unaCorda" : (value as never)
                );
              }
            } else if (mark?.markType === "ottava") {
              if (
                value === "8va" ||
                value === "8vb" ||
                value === "15ma" ||
                value === "15mb"
              ) {
                store.setOttavaKind(value as never);
              }
            } else if (mark?.markType === "glissando") {
              if (value === "glissando" || value === "portamento") {
                store.setGlissandoKind(value);
              }
            }
            return;
          }
          if (target.property === "style") {
            if (mark?.markType === "pedal") {
              if (value === "line" || value === "text" || value === "mixed") {
                store.setPedalStyle(value as never);
              }
            } else if (mark?.markType === "arpeggio") {
              if (value === "normal" || value === "straight") {
                store.setArpeggioStyle(value);
              }
            }
            return;
          }
          if (target.property === "placement" && mark?.markType === "ottava") {
            if (value === "auto" || value === "above" || value === "below") {
              store.setOttavaPlacement(value as never);
            }
            return;
          }
          if (target.property === "strokes" && mark?.markType === "tremolo") {
            const strokes = Number.parseInt(nextValue.trim(), 10);
            if (strokes >= 1 && strokes <= 4) {
              store.setTremoloStrokes(strokes as never);
            }
            return;
          }
          if (target.property === "direction" && mark?.markType === "arpeggio") {
            if (value === "none" || value === "up" || value === "down") {
              store.setArpeggioDirection(value);
            }
            return;
          }
          if (target.property === "spansStaves" && mark?.markType === "arpeggio") {
            store.setArpeggioSpansStaves(
              value === "yes" || value === "true" || value === "1"
            );
            return;
          }
          if (target.property === "lineStyle" && mark?.markType === "glissando") {
            if (value === "straight" || value === "wavy") {
              store.setGlissandoLineStyle(value);
            }
            return;
          }
          if (target.property === "text" && mark?.markType === "glissando") {
            if (value === "none" || value === "gliss." || value === "port.") {
              store.setGlissandoText(value);
            }
            return;
          }
          return;
        }

        const pitchMap = new Map<string, string>();
        for (const family of [
          tracks.strings,
          tracks.woodwinds,
          tracks.brass,
          tracks.percussion,
        ] as const) {
          for (const note of family) pitchMap.set(note.id, note.pitch);
        }

        if (target.type === "note" && target.property === "pitch") {
          const pitch = parsePitchStringToFullScoreInput(nextValue);
          if (!pitch || selectedNoteIds.length === 0) return;
          const changes = buildRepitchChangesFromAbsolutePitch({
            noteIds: selectedNoteIds,
            pitchesByNoteId: pitchMap,
            targetPitch: pitch,
          });
          if (changes) store.repitchFullScoreSelection(changes);
          return;
        }

        if (target.type === "note" && target.property === "duration") {
          const parsed = parseDurationEdit(nextValue);
          if (!parsed?.writtenDuration) return;
          const base = notationDurationToFullScoreBase(parsed.writtenDuration);
          if (!base) return;
          const interaction = getFullScoreInteractionSnapshot();
          const chordPolicy =
            interaction.selection.mode === "chord"
              ? "wholeChord"
              : "selectedNotes";
          store.setFullScoreSelectionDuration(
            { base, dots: parsed.dotted ? 1 : 0 },
            chordPolicy
          );
          return;
        }

        if (target.type === "voice") {
          const ordinal = Number(nextValue.replace(/\D/g, "")) as 1 | 2 | 3 | 4;
          if (ordinal < 1 || ordinal > 4 || !store.orchestralDocument) return;
          const resolved = resolveFullScoreVoiceTargetsByOrdinal({
            selection: getFullScoreInteractionSnapshot().selection,
            document: store.orchestralDocument,
            ordinal,
          });
          if (!resolved.ok) return;
          store.reassignFullScoreSelectionVoice(
            resolved.targetVoiceByInstrumentId
          );
          return;
        }

        signalFullScoreReadOnlyMutation("inspectorEdit");
        return;
      }

      pushInspectorHistory({
        contextKind: snapshot.contextKind,
        title: snapshot.title,
        fields: snapshot.fields.map((f) => ({ ...f })),
      });

      const target = field.editTarget;
      if (!target) return;

      if (target.type === "note" && selectedNoteIds.length === 1) {
        const track = findNoteTrack(tracks, selectedNoteIds[0]!, activeTrack);
        if (!track) return;
        const noteId = selectedNoteIds[0]!;
        if (target.property === "pitch") {
          repitchNote(track, noteId, nextValue);
        } else if (target.property === "velocity") {
          updateNote(track, noteId, { velocity: Number(nextValue) || 0 });
        } else if (target.property === "dynamic") {
          updateNote(track, noteId, { dynamic: nextValue });
        } else if (target.property === "accent") {
          updateNote(track, noteId, { accent: nextValue === "Marcato" });
        } else if (target.property === "duration") {
          const parsed = parseDurationEdit(nextValue);
          if (parsed) updateNote(track, noteId, parsed);
        }
        return;
      }

      if (target.type === "voice") {
        const ordinal = Number(nextValue.replace(/\D/g, "")) as 1 | 2 | 3 | 4;
        if (ordinal >= 1 && ordinal <= 4) {
          useMusicStore.getState().assignSelectedNotesToVoice(ordinal);
        }
        return;
      }

      if (target.type === "tie") {
        if (target.property === "remove") {
          useMusicStore.getState().deleteSelectedNotationRelation();
          return;
        }
        const placement = nextValue.trim().toLowerCase();
        if (
          placement === "auto" ||
          placement === "above" ||
          placement === "below"
        ) {
          useMusicStore.getState().setSelectedTiePlacement(placement);
        }
        return;
      }

      if (target.type === "slur") {
        if (target.property === "remove") {
          useMusicStore.getState().deleteSelectedNotationRelation();
          return;
        }
        const placement = nextValue.trim().toLowerCase();
        if (
          placement === "auto" ||
          placement === "above" ||
          placement === "below"
        ) {
          useMusicStore.getState().setSelectedSlurPlacement(placement);
        }
        return;
      }

      if (target.type === "tuplet") {
        if (target.property === "remove") {
          useMusicStore.getState().deleteSelectedNotationRelation();
          return;
        }
        const value = nextValue.trim().toLowerCase();
        if (target.property === "bracket") {
          if (value === "auto" || value === "show" || value === "hide") {
            useMusicStore.getState().setSelectedTupletBracket(value);
          }
        } else if (target.property === "numberDisplay") {
          if (value === "number" || value === "ratio") {
            useMusicStore.getState().setSelectedTupletNumberDisplay(value);
          }
        }
        return;
      }

      if (target.type === "beam") {
        useMusicStore.getState().deleteSelectedNotationRelation();
        return;
      }

      if (target.type === "expressiveMark") {
        const store = useMusicStore.getState();
        if (target.property === "remove") {
          store.deleteSelectedExpressiveMark();
          return;
        }
        const value = nextValue.trim().toLowerCase();
        if (target.property === "placement") {
          if (value === "auto" || value === "above" || value === "below") {
            const mark = store.selectedExpressiveMark;
            if (mark?.markType === "articulation") {
              store.setSelectedArticulationPlacement(value);
            } else if (mark?.markType === "dynamic") {
              store.setDynamicPlacement(value);
            } else if (mark?.markType === "hairpin") {
              store.setHairpinPlacement(value);
            } else if (mark?.markType === "expressionText") {
              store.setExpressionTextPlacement(value);
            }
          }
          return;
        }
        if (target.property === "kind") {
          const mark = store.selectedExpressiveMark;
          if (mark?.markType === "articulation") {
            if (
              (SUPPORTED_ARTICULATION_KINDS as readonly string[]).includes(
                value
              )
            ) {
              store.setSelectedArticulationKind(value as never);
            }
          } else if (mark?.markType === "dynamic") {
            store.replaceDynamicMark(nextValue.trim() as never);
          } else if (mark?.markType === "hairpin") {
            if (value === "crescendo" || value === "diminuendo") {
              store.setSelectedHairpinKind(value);
            }
          }
          return;
        }
        if (target.property === "text") {
          store.updateExpressionText(nextValue);
          return;
        }
        if (target.property === "style") {
          if (value === "italic" || value === "roman" || value === "bold") {
            store.setExpressionTextStyle(value);
          }
          return;
        }
        if (target.property === "category") {
          return;
        }
        return;
      }

      if (target.type === "performanceMark") {
        const store = useMusicStore.getState();
        if (target.property === "remove") {
          store.deleteSelectedPerformanceMark();
          return;
        }
        const mark = store.selectedPerformanceMark;
        if (!mark) return;
        const value = nextValue.trim().toLowerCase();
        if (target.property === "kind") {
          if (mark.markType === "pedal") {
            if (value === "sustain" || value === "sostenuto" || value === "unacorda") {
              store.setPedalKind(
                value === "unacorda" ? "unaCorda" : (value as "sustain" | "sostenuto")
              );
            }
          } else if (mark.markType === "ottava") {
            if (
              value === "8va" ||
              value === "8vb" ||
              value === "15ma" ||
              value === "15mb"
            ) {
              store.setOttavaKind(value);
            }
          } else if (mark.markType === "glissando") {
            if (value === "glissando" || value === "portamento") {
              store.setGlissandoKind(value);
            }
          }
          return;
        }
        if (target.property === "style") {
          if (mark.markType === "pedal") {
            if (value === "line" || value === "text" || value === "mixed") {
              store.setPedalStyle(value);
            }
          } else if (mark.markType === "arpeggio") {
            if (value === "normal" || value === "straight") {
              store.setArpeggioStyle(value);
            }
          }
          return;
        }
        if (target.property === "placement" && mark.markType === "ottava") {
          if (value === "auto" || value === "above" || value === "below") {
            store.setOttavaPlacement(value);
          }
          return;
        }
        if (target.property === "strokes" && mark.markType === "tremolo") {
          const strokes = Number(nextValue.trim());
          if (strokes === 1 || strokes === 2 || strokes === 3 || strokes === 4) {
            store.setTremoloStrokes(strokes);
          }
          return;
        }
        if (target.property === "direction" && mark.markType === "arpeggio") {
          if (value === "none" || value === "up" || value === "down") {
            store.setArpeggioDirection(value);
          }
          return;
        }
        if (target.property === "spansStaves" && mark.markType === "arpeggio") {
          store.setArpeggioSpansStaves(
            value === "yes" || value === "true" || value === "1"
          );
          return;
        }
        if (target.property === "lineStyle" && mark.markType === "glissando") {
          if (value === "straight" || value === "wavy") {
            store.setGlissandoLineStyle(value);
          }
          return;
        }
        if (target.property === "text" && mark.markType === "glissando") {
          if (value === "none" || value === "gliss." || value === "port.") {
            store.setGlissandoText(value);
          }
          return;
        }
        return;
      }

      if (target.type === "articulation") {
        if (target.property === "add" && target.kind) {
          useMusicStore.getState().addArticulation(target.kind);
          return;
        }
        if (target.property === "remove") {
          useMusicStore.getState().removeArticulation(target.kind);
          return;
        }
        if (target.property === "placement") {
          const placement = nextValue.trim().toLowerCase();
          if (
            placement === "auto" ||
            placement === "above" ||
            placement === "below"
          ) {
            useMusicStore.getState().setArticulationPlacement(placement);
          }
        }
        return;
      }

      if (target.type === "chord" && activeMeasure !== null) {
        setMeasureChord(activeMeasure, nextValue);
        return;
      }

      if (target.type === "leitmotif") {
        setLeitmotif(nextValue.trim() || null);
      }
    },
    [
      snapshot,
      selectedNoteIds,
      tracks,
      activeTrack,
      activeMeasure,
      updateNote,
      repitchNote,
      setMeasureChord,
      setLeitmotif,
    ]
  );

  const copyAllFields = useCallback(async () => {
    const text = snapshot.fields.map((f) => `${f.label}: ${f.value}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
  }, [snapshot.fields]);

  const onExplain = () => runInspectorExplain(snapshot.contextKind, snapshot.title);

  const onImprove = async () => {
    setImproving(true);
    try {
      await runInspectorImprove(snapshot.contextKind);
    } finally {
      setImproving(false);
    }
  };

  const onSuggestionExplain = (suggestion: InspectorAiSuggestion) => {
    runInspectorExplain(snapshot.contextKind, `${snapshot.title} — ${suggestion.title}`);
  };

  const contextHint = CONTEXT_HINTS[snapshot.contextKind];
  const sectionTitle = CONTEXT_SECTIONS[snapshot.contextKind];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#121212]">
      <div className="shrink-0 border-b border-[#2a2a2a] px-4 pt-3 pb-3">
        <p
          className="text-[9px] font-bold uppercase tracking-widest"
          style={{
            color:
              snapshot.contextKind === "note" || snapshot.contextKind === "chord"
                ? ACCENT.control
                : "#666",
          }}
        >
          Inspector · {snapshot.contextLabel}
        </p>
        <h2 className="mt-0.5 truncate text-sm font-semibold text-white">{snapshot.title}</h2>
        {contextHint && <p className="mt-1 text-[9px] text-[#555]">{contextHint}</p>}

        <InspectorActionBar
          actions={actions}
          historyCount={history.length}
          historyOpen={historyOpen}
          improving={improving}
          showImproveWithAi={snapshot.contextKind === "chord" || snapshot.contextKind === "measure"}
          onEdit={() => {
            const fieldId = editableFields[0]?.id;
            if (!fieldId) return;
            setEditSession({ scopeKey: editSessionScopeKey, fieldId });
          }}
          onCopy={copyAllFields}
          onUndo={undoNotation}
          onToggleHistory={() => setHistoryOpen((v) => !v)}
          onExplain={onExplain}
          onImprove={onImprove}
        />
      </div>

      {historyOpen && (
        <div className="max-h-32 shrink-0 overflow-y-auto border-b border-[#252525] bg-[#111] px-4 py-2">
          {history.length === 0 ? (
            <p className="text-[9px] text-[#555]">No inspector edit history yet.</p>
          ) : (
            history.slice(0, 8).map((entry) => (
              <div key={entry.id} className="mb-2 border-b border-[#222] pb-1.5 last:border-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-medium text-[#aaa]">{entry.title}</span>
                  <span className="shrink-0 text-[8px] text-[#555]">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-0.5 text-[9px] text-[#666]">
                  {entry.fields.slice(0, 3).map((f) => `${f.label}: ${f.value}`).join(" · ")}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {sectionTitle && (
          <p className="mb-1 text-[9px] font-bold uppercase tracking-widest text-[#555]">
            {sectionTitle}
          </p>
        )}

        <dl>
          {displayFields.map((field) => (
            <InspectorFieldRow
              key={field.id}
              field={field}
              onEdit={(f, v) => {
                handleFieldEdit(f, v);
                clearEditSession();
              }}
              onEditSessionEnd={clearEditSession}
              forceEdit={editMode && field.id === firstEditableFieldId}
            />
          ))}
        </dl>

        {getScoreEditorViewSnapshot().layoutMode === "full" &&
        (snapshot.contextKind === "measure" ||
          snapshot.contextKind === "note" ||
          snapshot.contextKind === "range") ? (
          <div
            className="mt-3 border-t border-[#252525] pt-3"
            data-inspector-structural-section="true"
          >
            <FullScoreStructuralMenuSection
              compact
              availability={(() => {
                const interaction = getFullScoreInteractionSnapshot();
                const document = useMusicStore.getState().orchestralDocument;
                const activeId = interaction.caret?.measureId
                  ? String(interaction.caret.measureId)
                  : null;
                const hasContent =
                  activeId != null &&
                  measureHasCanonicalContent(
                    {
                      getTracks: () => useMusicStore.getState().tracks,
                      getScoreEvents: () => useMusicStore.getState().scoreEvents,
                      getDocument: () => document,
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
                  timeline: document?.timeline,
                  scoreEditorFocused: true,
                  activeMeasureHasContent: hasContent,
                  destructiveDeleteConfirmed: true,
                });
              })()}
            />
          </div>
        ) : null}

        {snapshot.aiSuggestions.length > 0 && (
          <div className="mt-3 border-t border-[#252525] pt-3">
            <p className="mb-2 text-[9px] font-bold uppercase tracking-widest text-[#666]">
              AI Suggestions
            </p>
            <ul className="space-y-2">
              {snapshot.aiSuggestions.map((s) => (
                <AiSuggestionCard
                  key={s.id}
                  suggestion={s}
                  onExplain={() => onSuggestionExplain(s)}
                  onImprove={onImprove}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
