"use client";

import { useMemo } from "react";
import { CircleOfFifthsEngine } from "@/harmony";
import { buildHarmonyTimelineFrameworkSnapshot } from "@/lib/harmonyTimelineFramework";
import { useMusicStore } from "@/store/useMusicStore";
import { CircleOfFifthsWheel } from "@/components/CircleOfFifthsWheel";

const VOICE_LEADING_STYLES = {
  good: "text-[#7ddf7d]",
  fair: "text-[#ffd166]",
  poor: "text-[#ff8888]",
  unknown: "text-[#666]",
} as const;

export function HarmonyTimelineFrameworkPanel() {
  const key = useMusicStore((s) => s.globalSettings.key);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const measureChords = useMusicStore((s) => s.measureChords);
  const tracks = useMusicStore((s) => s.tracks);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const setHarmonySystemId = useMusicStore((s) => s.setHarmonySystemId);
  const modulateScoreTo = useMusicStore((s) => s.modulateScoreTo);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);

  const snapshot = useMemo(
    () =>
      buildHarmonyTimelineFrameworkSnapshot({
        key,
        harmonySystemId,
        measureChords,
        tracks,
        timeSignature,
        activeMeasure,
      }),
    [key, harmonySystemId, measureChords, tracks, timeSignature, activeMeasure]
  );

  const homeMode = useMemo(() => {
    const cof = new CircleOfFifthsEngine();
    return cof.parseKey(snapshot.key).mode;
  }, [snapshot.key]);

  function handleCircleKey(targetKey: string) {
    if (targetKey === snapshot.key) return;
    modulateScoreTo(targetKey);
  }

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Harmony Timeline UI
        </h2>
        <p className="text-[9px] text-[#555]">Harmony Framework — Phase H10</p>
      </div>

      <dl className="space-y-2 text-[10px]">
        <div className="flex justify-between gap-2">
          <dt className="text-[#666]">Key</dt>
          <dd className="font-mono text-[#e0e0e0]">{snapshot.keyLabel}</dd>
        </div>

        <div>
          <dt className="mb-1 text-[#666]">Current Harmony System</dt>
          <dd className="text-[#7ddf7d]">
            ✓ {snapshot.harmonySystemLabel}
          </dd>
        </div>

        <div>
          <dt className="mb-1 text-[#666]">Alternative Systems</dt>
          <dd className="flex flex-wrap gap-1">
            {snapshot.alternativeSystems.map((sys) => {
              const active = sys.id === snapshot.harmonySystemId;
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => setHarmonySystemId(sys.id)}
                  className={`rounded px-1.5 py-0.5 text-[9px] transition-colors ${
                    active
                      ? "bg-[#7c3aed] text-white"
                      : "border border-[#333] bg-[#141414] text-[#888] hover:border-[#555]"
                  }`}
                  title={sys.label}
                >
                  {active ? "✓" : "○"} {sys.label}
                </button>
              );
            })}
          </dd>
        </div>

        <div className="flex justify-between gap-2">
          <dt className="text-[#666]">Harmony Timeline</dt>
          <dd className="font-mono text-[#c4b5fd]">{snapshot.timelineDisplay}</dd>
        </div>

        <div className="flex justify-between gap-2">
          <dt className="text-[#666]">Cadence</dt>
          <dd className="font-mono text-[#ff764d]">{snapshot.cadenceLabel}</dd>
        </div>

        <div className="flex justify-between gap-2">
          <dt className="text-[#666]">Current Modulation</dt>
          <dd className="text-[#aaa]">{snapshot.currentModulation}</dd>
        </div>

        <div>
          <dt className="mb-1 text-[#666]">Suggested Modulations</dt>
          <dd className="flex flex-wrap gap-1">
            {snapshot.suggestedModulations.map((mod) => (
              <button
                key={mod.key}
                type="button"
                onClick={() => modulateScoreTo(mod.key)}
                className="rounded border border-[#444] bg-[#1a1a1a] px-2 py-0.5 text-[9px] text-[#ddd] hover:border-[#7c3aed] hover:text-white"
                title={mod.relationship}
              >
                {mod.labelEn}
              </button>
            ))}
          </dd>
        </div>

        <div>
          <dt className="mb-1 flex items-center justify-between text-[#666]">
            <span>Circle of Fifths</span>
            <span className="text-[#7c3aed]">◉ Visual Interactive</span>
          </dt>
          <dd>
            <CircleOfFifthsWheel
              slots={snapshot.circleSlots}
              homeMode={homeMode}
              onSelectKey={handleCircleKey}
            />
          </dd>
        </div>

        <div className="flex justify-between gap-2">
          <dt className="text-[#666]">Roman Numerals</dt>
          <dd className="font-mono text-[#aaa]">
            {snapshot.romanNumeralsDisplay}
          </dd>
        </div>

        <div className="flex justify-between gap-2">
          <dt className="text-[#666]">Voice Leading</dt>
          <dd
            className={VOICE_LEADING_STYLES[snapshot.voiceLeadingStatus]}
          >
            {snapshot.voiceLeadingStatus === "good" ? "✓ " : ""}
            {snapshot.voiceLeadingLabel}
            {snapshot.voiceLeadingScore !== null && (
              <span className="ml-1 text-[#555]">
                ({snapshot.voiceLeadingScore})
              </span>
            )}
          </dd>
        </div>

        <div>
          <dt className="mb-1 text-[#666]">AI Harmony Suggestions</dt>
          <dd>
            <ul className="space-y-1 text-[9px] text-[#aaa]">
              {snapshot.suggestions.map((s) => (
                <li key={s.action} className="flex gap-1">
                  <span className="text-[#7c3aed]">•</span>
                  <span>
                    <strong className="text-[#ccc]">{s.label}</strong>
                    <span className="text-[#555]"> — {s.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </dd>
        </div>

        <div>
          <dt className="mb-1 text-[#666]">Harmony hints</dt>
          <dd>
            <p className="text-[9px] text-[#888]">
              Ranked AI Suggestions (cadence, modulation, brass, climax) live in the
              panel above — with Preview, Explain, Apply, and Compare.
            </p>
          </dd>
        </div>

        <div className="rounded border border-[#333] bg-[#141414] p-2">
          <dt className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#888]">
            Harmonic Tension
          </dt>
          <dd className="space-y-1.5 text-[9px]">
            <TensionRow label="Harmonic Tension" value={snapshot.tension.harmonicTension} color="#ff764d" />
            <TensionRow label="Tonal Gravity" value={snapshot.tension.tonalGravity} color="#7ddf7d" />
            <TensionRow label="Cadence Strength" value={snapshot.tension.cadenceStrength} color="#7c3aed" />
            <TensionRow label="Instability" value={snapshot.tension.instability} color="#ffd166" />
            <TensionRow label="Release" value={snapshot.tension.release} color="#6ecbf5" />
            <p className="mt-2 text-[#888]">
              {snapshot.tension.climax.shouldBuildClimax ? "▲ " : "○ "}
              {snapshot.tension.guidanceEn}
            </p>
            <p className="text-[#555]">
              Arc: {snapshot.tension.arc} · Phase: {snapshot.tension.climax.phase}
              {snapshot.tension.climax.recommendedMeasure !== null &&
                ` · Climax ~m${snapshot.tension.climax.recommendedMeasure}`}
            </p>
          </dd>
        </div>
      </dl>
    </div>
  );
}

function TensionRow({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-[#666]">{label}</span>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded bg-[#222]">
        <div
          className="h-full rounded transition-all"
          style={{ width: `${value}%`, backgroundColor: color }}
        />
      </div>
      <span className="w-6 text-right font-mono text-[#aaa]">{Math.round(value)}</span>
    </div>
  );
}
