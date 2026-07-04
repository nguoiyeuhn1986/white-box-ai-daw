"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { midiToPitch } from "@/lib/pitchUtils";
import { previewPitchNote } from "@/services/audioEngine";
import { useMusicStore } from "@/store/useMusicStore";

export const PIANO_MIDI_MIN = 48; // C3
export const PIANO_MIDI_MAX = 72; // C5
const BASS_MIDI_MAX = 59;
const TREBLE_MIDI_MIN = 60;

const BLACK_OFFSETS = new Set([1, 3, 6, 8, 10]);

type PianoKey = {
  midi: number;
  isBlack: boolean;
  label: string;
};

function buildKeys(): PianoKey[] {
  const keys: PianoKey[] = [];
  for (let midi = PIANO_MIDI_MIN; midi <= PIANO_MIDI_MAX; midi++) {
    const pitch = midiToPitch(midi);
    const isBlack = BLACK_OFFSETS.has(midi % 12);
    keys.push({ midi, isBlack, label: pitch });
  }
  return keys;
}

const PIANO_KEYS = buildKeys();
const WHITE_KEYS = PIANO_KEYS.filter((k) => !k.isBlack);

function staffClefForMidi(midi: number): "treble" | "bass" {
  return midi >= TREBLE_MIDI_MIN ? "treble" : "bass";
}

export function PianoInput() {
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const notationDuration = useMusicStore((s) => s.notationDuration);
  const addPianoInputNote = useMusicStore((s) => s.addPianoInputNote);

  const [pressed, setPressed] = useState<Set<number>>(new Set());
  const [midiEnabled, setMidiEnabled] = useState(false);
  const [midiStatus, setMidiStatus] = useState<string>("");
  const activeNotesRef = useRef<Set<number>>(new Set());

  const playKey = useCallback(
    async (midi: number) => {
      if (midi < PIANO_MIDI_MIN || midi > PIANO_MIDI_MAX) return;
      const pitch = midiToPitch(midi);
      const clef = staffClefForMidi(midi);
      addPianoInputNote(pitch, clef);
      try {
        await previewPitchNote(activeInstrument, activeTrack, pitch);
      } catch {
        /* optional */
      }
    },
    [activeInstrument, activeTrack, addPianoInputNote]
  );

  const onKeyDown = useCallback(
    (midi: number) => {
      if (pressed.has(midi)) return;
      setPressed((prev) => new Set(prev).add(midi));
      void playKey(midi);
    },
    [playKey, pressed]
  );

  const onKeyUp = useCallback((midi: number) => {
    setPressed((prev) => {
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
  }, []);

  const toggleMidi = useCallback(async () => {
    if (midiEnabled) {
      setMidiEnabled(false);
      setMidiStatus("");
      activeNotesRef.current.clear();
      return;
    }
    if (!navigator.requestMIDIAccess) {
      setMidiStatus("Trình duyệt không hỗ trợ Web MIDI");
      return;
    }
    try {
      await navigator.requestMIDIAccess();
      setMidiEnabled(true);
      setMidiStatus("MIDI đang lắng nghe…");
    } catch {
      setMidiStatus("Không bật được MIDI");
    }
  }, [midiEnabled]);

  useEffect(() => {
    if (!midiEnabled) return;

    let access: MIDIAccess | null = null;
    let mounted = true;

    const handleMessage = (e: MIDIMessageEvent) => {
      const [status, note, velocity] = e.data ?? [];
      if (note === undefined) return;
      const isOn = (status & 0xf0) === 0x90 && velocity > 0;
      const isOff = (status & 0xf0) === 0x80 || ((status & 0xf0) === 0x90 && velocity === 0);

      if (isOn && note >= PIANO_MIDI_MIN && note <= PIANO_MIDI_MAX) {
        if (!activeNotesRef.current.has(note)) {
          activeNotesRef.current.add(note);
          onKeyDown(note);
        }
      } else if (isOff) {
        activeNotesRef.current.delete(note);
        onKeyUp(note);
      }
    };

    navigator
      .requestMIDIAccess()
      .then((midi) => {
        if (!mounted) return;
        access = midi;
        for (const input of midi.inputs.values()) {
          input.onmidimessage = handleMessage;
        }
        midi.onstatechange = () => {
          const count = [...midi.inputs.values()].filter((i) => i.state === "connected").length;
          setMidiStatus(count > 0 ? `MIDI: ${count} thiết bị` : "Chờ kết nối MIDI…");
        };
        const count = [...midi.inputs.values()].filter((i) => i.state === "connected").length;
        setMidiStatus(count > 0 ? `MIDI: ${count} thiết bị` : "Chờ kết nối MIDI…");
      })
      .catch(() => setMidiStatus("Lỗi MIDI"));

    return () => {
      mounted = false;
      if (access) {
        for (const input of access.inputs.values()) {
          input.onmidimessage = null;
        }
      }
    };
  }, [midiEnabled, onKeyDown, onKeyUp]);

  const durationLabel =
    notationDuration === "q"
      ? "quarter"
      : notationDuration === "8"
        ? "eighth"
        : notationDuration === "h"
          ? "half"
          : notationDuration;

  return (
    <div className="rounded-lg border border-[#333] bg-[#141414] p-3">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <span>🎹</span>
            Piano Input
          </div>
          <p className="mt-1 text-[10px] leading-snug text-[#888]">
            Nhấn phím MIDI hoặc piano ảo → nốt xuất hiện trên khuông → dùng làm motif
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggleMidi()}
          className={`shrink-0 rounded border px-2 py-1 text-[10px] font-medium transition-colors ${
            midiEnabled
              ? "border-[#7ddf7d] bg-[#1a2e1a] text-[#7ddf7d]"
              : "border-[#444] bg-[#222] text-[#aaa] hover:border-[#666]"
          }`}
        >
          🎹 {midiEnabled ? "Tắt MIDI" : "Bật MIDI Keyboard"}
        </button>
      </div>

      <p className="mb-2 text-[10px] font-medium text-[#7ddf7d]">
        C3 — C5 • Nhấn phím → nốt lên khuông
      </p>

      <div className="relative mx-auto select-none" style={{ height: 100, maxWidth: 340 }}>
        <div className="flex h-full">
          {WHITE_KEYS.map((key) => {
            const isPressed = pressed.has(key.midi);
            return (
              <button
                key={key.midi}
                type="button"
                className={`relative z-0 flex-1 border border-[#444] rounded-b-sm transition-colors ${
                  isPressed ? "bg-[#ff764d]/40" : "bg-gradient-to-b from-[#f5f5f5] to-[#ddd] hover:from-white"
                }`}
                onMouseDown={() => onKeyDown(key.midi)}
                onMouseUp={() => onKeyUp(key.midi)}
                onMouseLeave={() => onKeyUp(key.midi)}
                onTouchStart={(e) => {
                  e.preventDefault();
                  onKeyDown(key.midi);
                }}
                onTouchEnd={() => onKeyUp(key.midi)}
              >
                <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[8px] font-medium text-[#666]">
                  {key.label}
                </span>
              </button>
            );
          })}
        </div>

        {PIANO_KEYS.filter((k) => k.isBlack).map((key) => {
          const whiteBefore = WHITE_KEYS.filter((w) => w.midi < key.midi).length;
          const leftPct = ((whiteBefore - 0.35) / WHITE_KEYS.length) * 100;
          const isPressed = pressed.has(key.midi);
          return (
            <button
              key={key.midi}
              type="button"
              className={`absolute z-10 rounded-b-sm border border-[#111] transition-colors ${
                isPressed ? "bg-[#ff764d]" : "bg-gradient-to-b from-[#333] to-[#111] hover:from-[#444]"
              }`}
              style={{
                left: `${leftPct}%`,
                width: "6.5%",
                height: "62%",
                top: 0,
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                onKeyDown(key.midi);
              }}
              onMouseUp={() => onKeyUp(key.midi)}
              onMouseLeave={() => onKeyUp(key.midi)}
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onKeyDown(key.midi);
              }}
              onTouchEnd={() => onKeyUp(key.midi)}
            />
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[9px] text-[#666]">
        <span>độ dài: {durationLabel}</span>
        <span>
          fa {PIANO_MIDI_MIN}–{BASS_MIDI_MAX} • sol {TREBLE_MIDI_MIN}–81
        </span>
      </div>
      {midiStatus && <p className="mt-1 text-[9px] text-[#888]">{midiStatus}</p>}
    </div>
  );

}
