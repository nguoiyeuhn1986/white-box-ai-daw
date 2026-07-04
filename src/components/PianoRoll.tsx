"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { coordsToNote } from "@/lib/parseInput";
import { isNoteInvalid } from "@/lib/instrumentConstraints";
import { PIANO_ROLL_PITCHES, type Note, type TrackFamily } from "@/types/music";
import { useMusicStore } from "@/store/useMusicStore";

const BEAT_WIDTH = 40;
const ROW_HEIGHT = 20;
const TOTAL_BEATS = 32;
const SNAP = 0.25;

const DEFAULT_INSTRUMENT: Record<TrackFamily, string> = {
  strings: "violin1",
  woodwinds: "flute",
  brass: "trumpet",
  percussion: "timpani",
};

function snapBeat(value: number): number {
  return Math.max(0, Math.round(value / SNAP) * SNAP);
}

export function PianoRoll() {
  const tracks = useMusicStore((s) => s.tracks);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const zoom = useMusicStore((s) => s.pianoRollZoom);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const addNote = useMusicStore((s) => s.addNote);
  const updateNote = useMusicStore((s) => s.updateNote);
  const deleteNote = useMusicStore((s) => s.deleteNote);
  const setSelectedNoteIds = useMusicStore((s) => s.setSelectedNoteIds);
  const setPianoRollZoom = useMusicStore((s) => s.setPianoRollZoom);

  const notes = tracks[activeTrack];
  const beatW = BEAT_WIDTH * zoom;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const didDragRef = useRef(false);

  const [drag, setDrag] = useState<{
    noteId: string;
    startX: number;
    startY: number;
    origTime: number;
    origPitch: string;
  } | null>(null);

  const [resize, setResize] = useState<{
    noteId: string;
    startX: number;
    origDuration: number;
  } | null>(null);

  const handleGridClick = useCallback(
    (e: React.MouseEvent) => {
      if (didDragRef.current) {
        didDragRef.current = false;
        return;
      }
      if (!gridRef.current || drag || resize) return;

      const rect = gridRef.current.getBoundingClientRect();
      const scroll = scrollRef.current;
      const x = e.clientX - rect.left + (scroll?.scrollLeft ?? 0);
      const y = e.clientY - rect.top + (scroll?.scrollTop ?? 0);

      const note = coordsToNote(
        {
          x,
          y,
          gridWidth: TOTAL_BEATS * beatW,
          gridHeight: PIANO_ROLL_PITCHES.length * ROW_HEIGHT,
          beatWidth: beatW,
          zoom,
          totalBeats: TOTAL_BEATS,
        },
        DEFAULT_INSTRUMENT[activeTrack]
      );

      addNote(activeTrack, {
        pitch: note.pitch,
        duration: note.duration,
        velocity: note.velocity,
        time: note.time,
        instrument: activeInstrument,
      });
    },
    [activeInstrument, activeTrack, addNote, beatW, drag, resize, zoom]
  );

  const handleNoteMouseDown = (e: React.MouseEvent, note: Note, mode: "move" | "resize") => {
    e.stopPropagation();
    if (mode === "resize") {
      setResize({ noteId: note.id, startX: e.clientX, origDuration: note.duration });
      return;
    }

    if (e.shiftKey) {
      setSelectedNoteIds(
        selectedNoteIds.includes(note.id)
          ? selectedNoteIds.filter((id) => id !== note.id)
          : [...selectedNoteIds, note.id]
      );
    } else {
      setSelectedNoteIds([note.id]);
    }

    setDrag({
      noteId: note.id,
      startX: e.clientX,
      startY: e.clientY,
      origTime: note.time,
      origPitch: note.pitch,
    });
  };

  useEffect(() => {
    if (!drag && !resize) return;

    const onMove = (e: MouseEvent) => {
      didDragRef.current = true;

      if (drag) {
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        const newTime = snapBeat(drag.origTime + dx / beatW);
        const origIdx = PIANO_ROLL_PITCHES.indexOf(drag.origPitch);
        const rowDelta = Math.round(dy / ROW_HEIGHT);
        const newIdx = Math.max(
          0,
          Math.min(PIANO_ROLL_PITCHES.length - 1, origIdx - rowDelta)
        );
        updateNote(activeTrack, drag.noteId, {
          time: newTime,
          pitch: PIANO_ROLL_PITCHES[newIdx],
        });
      }

      if (resize) {
        const dx = e.clientX - resize.startX;
        const newDur = Math.max(SNAP, snapBeat(resize.origDuration + dx / beatW));
        updateNote(activeTrack, resize.noteId, { duration: newDur });
      }
    };

    const onUp = () => {
      setDrag(null);
      setResize(null);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [activeTrack, beatW, drag, resize, updateNote]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (selectedNoteIds.length === 0) return;
      e.preventDefault();
      selectedNoteIds.forEach((id) => deleteNote(activeTrack, id));
      setSelectedNoteIds([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTrack, deleteNote, selectedNoteIds, setSelectedNoteIds]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[#333] bg-[#1e1e1e] px-2 py-1">
        <span className="text-[10px] uppercase text-[#888]">
          Piano Roll — {activeTrack}{" "}
          <span className="text-[#555]">({notes.length} nốt)</span>
        </span>
        <div className="flex items-center gap-2">
          {selectedNoteIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                selectedNoteIds.forEach((id) => deleteNote(activeTrack, id));
                setSelectedNoteIds([]);
              }}
              className="rounded bg-[#3a1515] px-2 py-0.5 text-[10px] text-[#ff8888] hover:bg-[#4a2020]"
            >
              Xóa ({selectedNoteIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setPianoRollZoom(zoom - 0.25)}
            className="px-1 text-xs text-[#aaa] hover:text-white"
          >
            −
          </button>
          <span className="text-[10px] text-[#666]">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setPianoRollZoom(zoom + 0.25)}
            className="px-1 text-xs text-[#aaa] hover:text-white"
          >
            +
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex flex-1 overflow-auto">
        <div className="w-10 shrink-0 border-r border-[#333] bg-[#141414]">
          {PIANO_ROLL_PITCHES.map((p) => (
            <div
              key={p}
              className="flex items-center justify-end border-b border-[#222] pr-1 text-[9px] text-[#666]"
              style={{ height: ROW_HEIGHT }}
            >
              {p}
            </div>
          ))}
        </div>

        <div
          ref={gridRef}
          className="relative shrink-0 cursor-crosshair select-none"
          style={{
            width: TOTAL_BEATS * beatW,
            height: PIANO_ROLL_PITCHES.length * ROW_HEIGHT,
            backgroundImage: `
              linear-gradient(to right, #2a2a2a 1px, transparent 1px),
              linear-gradient(to bottom, #222 1px, transparent 1px)
            `,
            backgroundSize: `${beatW}px ${ROW_HEIGHT}px`,
          }}
          onClick={handleGridClick}
        >
          {notes.map((note) => {
            const row = PIANO_ROLL_PITCHES.indexOf(note.pitch);
            if (row < 0) return null;
            const invalid = isNoteInvalid(note.id, validationIssues);
            const selected = selectedNoteIds.includes(note.id);

            return (
              <div
                key={note.id}
                className={`absolute flex items-center overflow-hidden rounded-sm border px-1 text-[8px] ${
                  invalid
                    ? "border-[#ff0000] bg-[#ff4444]/80"
                    : selected
                      ? "border-[#b794f6] bg-[#7c3aed]/80"
                      : "border-[#ff764d] bg-[#ff764d]/70"
                }`}
                style={{
                  left: note.time * beatW,
                  top: row * ROW_HEIGHT + 1,
                  width: Math.max(note.duration * beatW - 2, 4),
                  height: ROW_HEIGHT - 2,
                }}
                onMouseDown={(e) => handleNoteMouseDown(e, note, "move")}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  deleteNote(activeTrack, note.id);
                }}
              >
                <span className="truncate text-white">{note.pitch}</span>
                <div
                  className="absolute bottom-0 right-0 top-0 w-2 cursor-ew-resize bg-white/20"
                  onMouseDown={(e) => handleNoteMouseDown(e, note, "resize")}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
