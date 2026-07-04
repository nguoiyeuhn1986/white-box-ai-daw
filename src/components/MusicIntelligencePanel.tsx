"use client";

import { useMemo } from "react";
import { analyzeMusicIntelligence } from "@/lib/musicIntelligence";
import { useMusicStore } from "@/store/useMusicStore";
import type { MusicIntelligenceSnapshot } from "@/types/musicIntelligence";

function MetricRow({
  label,
  value,
  mono,
  bar,
}: {
  label: string;
  value: string | number;
  mono?: boolean;
  bar?: number;
}) {
  return (
    <div className="rounded border border-[#2a2a2a] bg-[#141414] px-2 py-1.5">
      <div className="mb-0.5 text-[9px] uppercase tracking-wider text-[#666]">
        {label}
      </div>
      {bar !== undefined ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] text-[#ddd] ${mono ? "font-mono" : ""}`}>
              {value}%
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-[#2a2a2a]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#7c3aed] to-[#ff764d] transition-all duration-300"
              style={{ width: `${Math.min(100, bar)}%` }}
            />
          </div>
        </div>
      ) : (
        <p
          className={`text-[11px] leading-snug text-[#ddd] ${mono ? "font-mono" : ""}`}
          title={String(value)}
        >
          {value}
        </p>
      )}
    </div>
  );
}

export function MusicIntelligencePanel() {
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const tempoWord = useMusicStore((s) => s.tempoWord);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);

  const analysis: MusicIntelligenceSnapshot = useMemo(
    () =>
      analyzeMusicIntelligence({
        tracks,
        globalSettings,
        measureChords,
        timeSignature,
        tempoWord,
        leitmotif,
        themeLibrary,
        harmonySystemId,
      }),
    [
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      tempoWord,
      leitmotif,
      themeLibrary,
      harmonySystemId,
    ]
  );

  const similarityLabel =
    analysis.similarity > 0
      ? `${analysis.similarity}% so với mô-típ thư viện`
      : "Chưa có mô-típ tham chiếu";

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Trí tuệ âm nhạc
        </h2>
        <span className="text-[9px] text-[#555]">
          Tin cậy {analysis.confidence}%
        </span>
      </div>
      <p className="mb-2 text-[9px] text-[#555]">
        Phân tích thời gian thực — cập nhật khi bản nhạc thay đổi
      </p>

      <div className="grid grid-cols-2 gap-1.5">
        <MetricRow label="Giá trị nốt" value={analysis.key} />
        <MetricRow label="Mode" value={analysis.mode} />
        <MetricRow label="Tempo" value={analysis.tempo} />
        <MetricRow label="Cụm nhạc (Phrase)" value={analysis.phrase} />
        <MetricRow label="Chủ đề (Theme)" value={analysis.theme} />
        <MetricRow label="Hòa âm" value={analysis.harmony} />
        <MetricRow label="Cadence" value={analysis.cadence} />
        <MetricRow label="Căng thẳng hòa âm" value={analysis.tension} />
        <div className="col-span-2">
          <MetricRow label="Gợi ý cao trào (AI)" value={analysis.climaxHint} />
        </div>
        <MetricRow label="Rủi ro lặp" value={analysis.repetitionRisk} />
        <div className="col-span-2">
          <MetricRow label="Biến đổi / tương đồng" value={analysis.variationHint} />
        </div>
        <MetricRow
          label="Độ phức tạp"
          value={analysis.complexity}
          bar={analysis.complexity}
          mono
        />
        <MetricRow
          label="Độ tương đồng"
          value={similarityLabel}
          bar={analysis.similarity}
        />
        <MetricRow label="Cảm xúc" value={analysis.emotion} />
        <MetricRow label="Cân bằng bè" value={analysis.balance} />
        <MetricRow label="Kết cấu (Texture)" value={analysis.texture} />
        <MetricRow label="Quãng âm (Register)" value={analysis.register} />
      </div>
    </div>
  );
}
