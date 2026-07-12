"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";
import { FAMILY_LABELS } from "@/services/sampleManifest";
import { previewInstrument } from "@/services/audioEngine";
import { useMusicStore } from "@/store/useMusicStore";

export function InstrumentPicker({ compact = false }: { compact?: boolean }) {
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const setActiveInstrument = useMusicStore((s) => s.setActiveInstrument);
  const setInstrumentInspectorOpen = useMusicStore(
    (s) => s.setInstrumentInspectorOpen
  );

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const instruments = useMemo(
    () =>
      resolveProjectPartInstruments({
        activeTrack,
        activeInstrument,
        orchestralDocument,
        partMode: false,
      }),
    [activeTrack, activeInstrument, orchestralDocument]
  );
  const active = getOrchestraInstrument(activeInstrument);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const handleSelect = useCallback(
    async (id: string) => {
      setActiveInstrument(id);
      setInstrumentInspectorOpen(true);
      setOpen(false);
      try {
        await previewInstrument(id, activeTrack);
      } catch {
        /* optional */
      }
    },
    [activeTrack, setActiveInstrument, setInstrumentInspectorOpen]
  );

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5">
      {!compact && (
        <span className="text-[9px] font-bold uppercase tracking-wide text-[#888]">
          Nhạc cụ
        </span>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-w-[120px] max-w-[180px] items-center justify-between gap-2 truncate rounded border border-[#ccc] bg-white px-2 py-1 text-[11px] font-medium text-[#222] hover:bg-[#fafafa]"
        title="Chọn nhạc cụ"
      >
        <span className="truncate">
          {active ? `${active.icon} ${active.label}` : "Chọn…"}
        </span>
        <span className="shrink-0 text-[10px] text-[#888]">▾</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 max-h-[240px] w-[200px] overflow-y-auto rounded border border-[#d4cfc4] bg-white py-1 shadow-lg">
          <div className="px-2.5 py-1 text-[9px] font-bold uppercase text-[#888]">
            {FAMILY_LABELS[activeTrack]}
          </div>
          {instruments.map((inst) => (
            <button
              key={inst.id}
              type="button"
              onClick={() => handleSelect(inst.id)}
              className={`block w-full px-3 py-1.5 text-left text-[11px] ${
                activeInstrument === inst.id
                  ? "bg-[#333] font-medium text-white"
                  : "text-[#222] hover:bg-[#f0ebe3]"
              }`}
            >
              <span className="mr-1">{inst.icon}</span>
              {inst.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** @deprecated Use InstrumentPicker inside NotationToolbar */
export function InstrumentStrip() {
  return (
    <div className="border-b border-[#333] bg-[#1a1a1a] px-3 py-2">
      <InstrumentPicker />
    </div>
  );
}
