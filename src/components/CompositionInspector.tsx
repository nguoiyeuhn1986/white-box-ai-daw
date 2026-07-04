"use client";

import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import { runInspectorExplain, runInspectorImprove } from "@/lib/inspectorAiActions";
import { pushInspectorHistory } from "@/lib/inspectorHistoryStore";
import { ACCENT } from "@/lib/designTokens";
import { useInspectorHistory } from "@/hooks/useInspectorHistory";
import { useMusicStore } from "@/store/useMusicStore";
import type {
  CompositionInspectorSnapshot,
  InspectorContextKind,
  InspectorFieldDef,
  InspectorAiSuggestion,
} from "@/types/compositionInspector";
import type { TrackFamily } from "@/types/music";

const CONTEXT_HINTS: Partial<Record<InspectorContextKind, string>> = {
  note: "Select a note on the score or piano roll",
  chord: "Click a measure on the Chord Timeline",
  phrase: "Select a phrase or motif in Project Explorer",
  theme: "Select a theme in Project Explorer",
  movement: "Select a movement in Project Explorer",
};

const CONTEXT_SECTIONS: Partial<Record<InspectorContextKind, string>> = {
  note: "Note Properties",
  chord: "Harmonic Analysis",
  phrase: "Phrase Analysis",
  movement: "Movement Overview",
};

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
}: {
  field: InspectorFieldDef;
  onEdit: (field: InspectorFieldDef, nextValue: string) => void;
  forceEdit?: boolean;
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
    if (draft !== field.value) onEdit(field, draft);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") {
      setDraft(field.value);
      setEditing(false);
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
              const next = field.value === "Marcato" ? "—" : "Marcato";
              onEdit(field, next);
              setEditing(false);
            }}
          >
            Toggle accent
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
  canUndo,
  canEdit,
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
  canUndo: boolean;
  canEdit: boolean;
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
      {canEdit && (
        <button type="button" onClick={onEdit} className={`${btn} text-[#5b9cf5] hover:border-[#555]`}>
          Edit
        </button>
      )}
      <button type="button" onClick={onCopy} className={`${btn} text-[#888] hover:border-[#555] hover:text-[#ccc]`}>
        Copy
      </button>
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        className={`${btn} text-[#888] hover:border-[#555] hover:text-[#ccc]`}
      >
        Undo
      </button>
      <button
        type="button"
        onClick={onToggleHistory}
        className={`${btn} ${historyOpen ? "text-white" : "text-[#888]"} hover:border-[#555] hover:text-[#ccc]`}
      >
        View history{historyCount > 0 ? ` (${historyCount})` : ""}
      </button>
      <button type="button" onClick={onExplain} className={`${btn} text-[#b794f6] hover:border-[#555]`}>
        AI Explain
      </button>
      <button
        type="button"
        disabled={improving}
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
  const [editMode, setEditMode] = useState(false);
  const firstEditableRef = useRef<string | null>(null);
  const history = useInspectorHistory();

  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const step = useMusicStore((s) => s.step);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const tempoWord = useMusicStore((s) => s.tempoWord);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const historyPast = useMusicStore((s) => s.historyPast);

  const updateNote = useMusicStore((s) => s.updateNote);
  const setMeasureChord = useMusicStore((s) => s.setMeasureChord);
  const setLeitmotif = useMusicStore((s) => s.setLeitmotif);
  const undoNotation = useMusicStore((s) => s.undoNotation);

  const snapshot = useMemo(
    () =>
      buildCompositionInspector({
        projectTree,
        selectedProjectNodeId,
        selectedNoteIds,
        activeTrack,
        activeMeasure,
        tracks,
        globalSettings,
        measureChords,
        timeSignature,
        aiPrompt,
        leitmotif,
        step,
        harmonySystemId,
        themeLibrary,
        tempoWord,
        validationIssues,
        scoreEvents,
      }),
    [
      projectTree,
      selectedProjectNodeId,
      selectedNoteIds,
      activeTrack,
      activeMeasure,
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      aiPrompt,
      leitmotif,
      step,
      harmonySystemId,
      themeLibrary,
      tempoWord,
      validationIssues,
      scoreEvents,
    ]
  );

  const editableFields = useMemo(
    () => snapshot.fields.filter((f) => f.editable),
    [snapshot.fields]
  );

  const displayFields = useMemo(
    () => snapshot.fields.filter((f) => f.id !== "ai-suggestions" && f.id !== "ai-improve"),
    [snapshot.fields]
  );

  const handleFieldEdit = useCallback(
    (field: InspectorFieldDef, nextValue: string) => {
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
          updateNote(track, noteId, { pitch: nextValue });
        } else if (target.property === "velocity") {
          updateNote(track, noteId, { velocity: Number(nextValue) || 0 });
        } else if (target.property === "dynamic") {
          updateNote(track, noteId, { dynamic: nextValue });
        } else if (target.property === "accent") {
          updateNote(track, noteId, { accent: nextValue === "Marcato" });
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
          canUndo={historyPast.length > 0}
          canEdit={editableFields.length > 0}
          historyCount={history.length}
          historyOpen={historyOpen}
          improving={improving}
          showImproveWithAi={snapshot.contextKind === "chord"}
          onEdit={() => {
            firstEditableRef.current = editableFields[0]?.id ?? null;
            setEditMode(true);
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
                setEditMode(false);
              }}
              forceEdit={editMode && field.id === firstEditableRef.current}
            />
          ))}
        </dl>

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
