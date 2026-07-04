"use client";

import { useMemo } from "react";
import { buildInstrumentInspector } from "@/lib/instrumentInspector";
import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import { useMusicStore } from "@/store/useMusicStore";

const REGISTER_COLORS = {
  Comfortable: "text-[#7ddf7d]",
  High: "text-[#ffd166]",
  Low: "text-[#6ecbf5]",
  "Out of range": "text-[#ff8888]",
  "—": "text-[#666]",
} as const;

function InspectorField({
  label,
  value,
  mono,
  accent,
}: {
  label: string;
  value: string;
  mono?: boolean;
  accent?: string;
}) {
  return (
    <div className="rounded-lg border border-[#2a2a2a] bg-[#141414] px-2 py-1.5">
      <div className="text-[8px] font-medium uppercase tracking-wider text-[#666]">
        {label}
      </div>
      <div
        className={`mt-0.5 text-[11px] font-semibold ${mono ? "font-mono" : ""}`}
        style={{ color: accent ?? "#e8e8e8" }}
      >
        {value}
      </div>
    </div>
  );
}

export function InstrumentInspector({ embedded = false }: { embedded?: boolean }) {
  const tracks = useMusicStore((s) => s.tracks);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);

  const snapshot = useMemo(
    () =>
      buildInstrumentInspector({
        tracks,
        instrumentId: activeInstrument,
      }),
    [tracks, activeInstrument]
  );

  const def = getOrchestraInstrument(activeInstrument);

  if (!snapshot || !def) {
    return (
      <div className={embedded ? "p-3" : "border-b border-[#333] p-3"}>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Instrument Inspector
        </h2>
        <p className="mt-2 text-[9px] text-[#555]">
          Select an instrument in the score toolbar to inspect range, register, and role.
        </p>
      </div>
    );
  }

  const registerColor =
    REGISTER_COLORS[snapshot.currentRegister] ?? REGISTER_COLORS["—"];

  return (
    <div className={embedded ? "p-3" : "border-b border-[#333] p-3"}>
      {!embedded && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
              Instrument Inspector
            </h2>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#ddd]">
              <span>{snapshot.icon}</span>
              <span>{snapshot.label}</span>
            </p>
          </div>
          {snapshot.noteCount > 0 && (
            <span className="text-[9px] text-[#666]">
              {snapshot.noteCount} notes
              {snapshot.avgPitch && (
                <span className="ml-1 font-mono text-[#888]">
                  · avg {snapshot.avgPitch}
                </span>
              )}
            </span>
          )}
        </div>
      )}

      {embedded && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[#eee]">
            <span>{snapshot.icon}</span>
            <span>{snapshot.label}</span>
          </p>
          {snapshot.noteCount > 0 && (
            <span className="text-[9px] text-[#666]">
              {snapshot.noteCount} notes
              {snapshot.avgPitch && (
                <span className="ml-1 font-mono text-[#888]">
                  · avg {snapshot.avgPitch}
                </span>
              )}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        <InspectorField
          label="Range"
          value={snapshot.rangeLabel}
          mono
          accent="#c4b5fd"
        />
        <div className="rounded-lg border border-[#2a2a2a] bg-[#141414] px-2 py-1.5">
          <div className="text-[8px] font-medium uppercase tracking-wider text-[#666]">
            Current Register
          </div>
          <div
            className={`mt-0.5 text-[11px] font-semibold ${registerColor}`}
          >
            {snapshot.currentRegister}
          </div>
        </div>
        <InspectorField
          label="Dynamics"
          value={snapshot.dynamics}
          mono
          accent="#ff764d"
        />
        <InspectorField
          label="Articulation"
          value={snapshot.articulation}
          accent="#6ecbf5"
        />
        <InspectorField
          label="Role"
          value={snapshot.role}
          accent="#7ddf7d"
        />
        <InspectorField
          label="Voice"
          value={snapshot.voice}
          accent="#ffd166"
        />
      </div>

      <p className="mt-2 text-[9px] leading-relaxed text-[#777]">{snapshot.hint}</p>
    </div>
  );
}
