"use client";

import { useMemo } from "react";
import { buildMusicalHeatmaps } from "@/lib/musicalHeatmaps";
import { useMusicStore } from "@/store/useMusicStore";

function HeatmapRow({
  label,
  blocks,
  suffix,
  labelWidth = "5.5rem",
}: {
  label: string;
  blocks: string;
  suffix?: string;
  labelWidth?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="shrink-0 text-[9px] text-[#888]"
        style={{ width: labelWidth }}
      >
        {label}
      </span>
      <span
        className="font-mono text-sm leading-none tracking-tight text-[#ff764d]"
        title={suffix}
      >
        {blocks || "—"}
      </span>
      {suffix && (
        <span className="text-[8px] tabular-nums text-[#555]">{suffix}</span>
      )}
    </div>
  );
}

function DynamicCurveColumn({
  points,
}: {
  points: { dynamic: string; intensity: number }[];
}) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      {points.map((point, index) => (
        <div key={`${point.dynamic}-${index}`} className="flex flex-col items-center">
          <span
            className="rounded border border-[#333] bg-[#1a1a1a] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#c4b5fd]"
            style={{
              opacity: 0.55 + (point.intensity / 100) * 0.45,
            }}
          >
            {point.dynamic}
          </span>
          {index < points.length - 1 && (
            <span className="text-[9px] leading-none text-[#555]">↓</span>
          )}
        </div>
      ))}
    </div>
  );
}

export function MusicalHeatmapsPanel() {
  const tracks = useMusicStore((s) => s.tracks);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const homeKey = useMusicStore((s) => s.globalSettings.key);

  const heatmaps = useMemo(
    () =>
      buildMusicalHeatmaps({
        tracks,
        measureChords,
        timeSignature,
        homeKey,
      }),
    [tracks, measureChords, timeSignature, homeKey]
  );

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Musical Heatmaps
        </h2>
        <p className="text-[9px] text-[#555]">
          Tension · density · dynamics · register at a glance
        </p>
      </div>

      <div className="space-y-3 rounded-lg border border-[#2a2a2a] bg-[#101010] p-2.5">
        <section>
          <h3 className="mb-1 text-[8px] font-bold uppercase tracking-widest text-[#666]">
            Harmonic Tension
          </h3>
          <div className="overflow-x-auto">
            <span
              className="font-mono text-base leading-none tracking-wider text-[#7c3aed]"
              title={heatmaps.harmonicTensionValues
                .map((v) => String(v))
                .join(" · ")}
            >
              {heatmaps.harmonicTensionStrip || "▁▁▁▁▁▁▁▁▁▁"}
            </span>
          </div>
        </section>

        <section>
          <h3 className="mb-1.5 text-[8px] font-bold uppercase tracking-widest text-[#666]">
            Instrument Density
          </h3>
          <div className="space-y-1">
            {heatmaps.instrumentDensity.map((row) => (
              <HeatmapRow
                key={row.family}
                label={row.label}
                blocks={row.blocks}
                suffix={heatmaps.hasData ? `${row.percent}%` : undefined}
              />
            ))}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3">
          <section>
            <h3 className="mb-1.5 text-[8px] font-bold uppercase tracking-widest text-[#666]">
              Dynamic Curve
            </h3>
            <DynamicCurveColumn points={heatmaps.dynamicCurve} />
          </section>

          <section>
            <h3 className="mb-1.5 text-[8px] font-bold uppercase tracking-widest text-[#666]">
              Register Heatmap
            </h3>
            <div className="space-y-1">
              {heatmaps.registerHeatmap.map((row) => (
                <HeatmapRow
                  key={row.band}
                  label={row.band}
                  blocks={row.blocks}
                  suffix={heatmaps.hasData ? `${row.percent}%` : undefined}
                  labelWidth="2.5rem"
                />
              ))}
            </div>
          </section>
        </div>
      </div>

      {!heatmaps.hasData && (
        <p className="mt-2 text-[9px] text-[#555]">
          Compose or orchestrate to populate heatmaps.
        </p>
      )}
    </div>
  );
}
