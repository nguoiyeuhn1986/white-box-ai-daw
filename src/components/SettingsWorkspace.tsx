"use client";

import type { ReactNode } from "react";
import { LEITMOTIF_TAGS } from "@/types/music";
import { useMusicStore } from "@/store/useMusicStore";
import { ThemeLibrary } from "@/components/ThemeLibrary";

export function SettingsWorkspace() {
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const setGlobalSettings = useMusicStore((s) => s.setGlobalSettings);
  const setLeitmotif = useMusicStore((s) => s.setLeitmotif);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[#121212]">
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4">
        <section className="rounded-lg border border-[#2a2a2a] bg-[#161616] p-4">
          <h2 className="mb-3 text-[10px] font-bold uppercase tracking-widest text-[#888]">
            Project
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <SliderField
              label="Tempo (BPM)"
              value={globalSettings.tempo}
              min={40}
              max={220}
              onChange={(tempo) => setGlobalSettings({ tempo })}
              display={String(globalSettings.tempo)}
            />
            <Field label="Key">
              <input
                type="text"
                value={globalSettings.key}
                onChange={(e) => setGlobalSettings({ key: e.target.value })}
                className="w-full rounded border border-[#333] bg-[#1a1a1a] px-2 py-1.5 font-mono text-sm text-[#eee] outline-none focus:border-[#7c3aed]"
              />
            </Field>
            <SliderField
              label="Density"
              value={globalSettings.density}
              min={0}
              max={100}
              onChange={(density) => setGlobalSettings({ density })}
            />
            <Field label="Style">
              <input
                type="text"
                value={globalSettings.style}
                onChange={(e) => setGlobalSettings({ style: e.target.value })}
                className="w-full rounded border border-[#333] bg-[#1a1a1a] px-2 py-1.5 text-sm text-[#eee] outline-none focus:border-[#7c3aed]"
              />
            </Field>
          </div>
        </section>

        <section className="rounded-lg border border-[#2a2a2a] bg-[#161616] p-4">
          <h2 className="mb-3 text-[10px] font-bold uppercase tracking-widest text-[#888]">
            Time Travel
          </h2>
          <SliderField
            label="Year"
            value={globalSettings.year}
            min={1800}
            max={2026}
            onChange={(year) => setGlobalSettings({ year })}
            display={String(globalSettings.year)}
          />
          <div className="mt-1 flex justify-between text-[10px] text-[#666]">
            <span>1800</span>
            <span className="font-mono text-[#ff764d]">{globalSettings.year}</span>
            <span>2026</span>
          </div>
        </section>

        <section className="rounded-lg border border-[#2a2a2a] bg-[#161616] p-4">
          <h2 className="mb-3 text-[10px] font-bold uppercase tracking-widest text-[#888]">
            Leitmotif
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {LEITMOTIF_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setLeitmotif(leitmotif === tag ? null : tag)}
                className={`rounded-full border px-2.5 py-1 text-[10px] transition-colors ${
                  leitmotif === tag
                    ? "border-[#7c3aed] bg-[#7c3aed] text-white"
                    : "border-[#444] bg-[#222] text-[#aaa] hover:border-[#666]"
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-[#2a2a2a] bg-[#161616]">
          <ThemeLibrary />
        </section>
      </div>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[#666]">
        {label}
      </span>
      {children}
    </label>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  onChange,
  display,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  display?: string;
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[10px] text-[#888]">
        <span>{label}</span>
        <span className="font-mono text-[#ff764d]">{display ?? value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#7c3aed]"
      />
    </div>
  );
}
