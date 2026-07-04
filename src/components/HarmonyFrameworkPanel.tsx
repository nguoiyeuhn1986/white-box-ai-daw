"use client";

import { useMemo, useState } from "react";
import type { HarmonyProfileId } from "@/harmony/knowledge/knowledgeTypes";
import type { HarmonySystemId } from "@/harmony/types";
import {
  categoryBadge,
  getHarmonyPanelDetail,
  HARMONY_FILTER_LABELS,
  listHarmonyPanelItems,
  RUNTIME_SYSTEM_LABELS,
  type HarmonyPanelFilter,
} from "@/lib/harmonyPanel";
import { useMusicStore } from "@/store/useMusicStore";

const FILTERS: HarmonyPanelFilter[] = [
  "all",
  "asian",
  "western",
  "church_mode",
  "pentatonic",
];

export function HarmonyFrameworkPanel() {
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const setHarmonySystemId = useMusicStore((s) => s.setHarmonySystemId);
  const homeKey = useMusicStore((s) => s.globalSettings.key);

  const [filter, setFilter] = useState<HarmonyPanelFilter>("asian");
  const [selectedProfileId, setSelectedProfileId] = useState<HarmonyProfileId>(
    "vietnamese"
  );

  const items = useMemo(() => listHarmonyPanelItems(filter), [filter]);

  const detail = useMemo(
    () => getHarmonyPanelDetail(selectedProfileId, homeKey),
    [selectedProfileId, homeKey]
  );

  const activeLabel = RUNTIME_SYSTEM_LABELS[harmonySystemId];

  function selectProfile(id: HarmonyProfileId, runtimeId?: HarmonySystemId) {
    setSelectedProfileId(id);
    if (runtimeId) setHarmonySystemId(runtimeId);
  }

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Framework hòa âm
        </h2>
        <span className="truncate text-[9px] text-[#7ddf7d]" title={activeLabel}>
          Đang dùng: {activeLabel}
        </span>
      </div>
      <p className="mb-2 text-[9px] text-[#555]">
        Kho tri thức H2/H3 — chọn hệ để xem progression & cadence mẫu
      </p>

      <div className="mb-2 flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded px-2 py-0.5 text-[9px] transition-colors ${
              filter === f
                ? f === "asian"
                  ? "bg-[#ff764d] text-white"
                  : "bg-[#7c3aed] text-white"
                : "border border-[#333] bg-[#141414] text-[#888] hover:border-[#555]"
            }`}
          >
            {HARMONY_FILTER_LABELS[f]}
          </button>
        ))}
      </div>

      <div className="mb-2 max-h-36 space-y-1 overflow-y-auto pr-0.5">
        {items.map(({ profile, runtimeSystemId, selectable }) => {
          const isSelected = profile.id === selectedProfileId;
          const isActive = runtimeSystemId === harmonySystemId;
          return (
            <button
              key={profile.id}
              type="button"
              onClick={() =>
                selectProfile(profile.id as HarmonyProfileId, runtimeSystemId)
              }
              className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1.5 text-left transition-colors ${
                isSelected
                  ? "border-[#ff764d]/60 bg-[#2a1a14]"
                  : "border-[#2a2a2a] bg-[#141414] hover:border-[#444]"
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-[11px] text-[#ddd]">{profile.nameVi}</p>
                <p className="text-[9px] text-[#666]">{profile.scale.labelVi}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-0.5">
                <span
                  className={`rounded px-1 text-[8px] uppercase ${
                    profile.category === "asian"
                      ? "bg-[#3d2818] text-[#ffc4a8]"
                      : "bg-[#222] text-[#888]"
                  }`}
                >
                  {categoryBadge(profile.category)}
                </span>
                {isActive && (
                  <span className="text-[8px] text-[#7ddf7d]">● runtime</span>
                )}
                {!selectable && (
                  <span className="text-[8px] text-[#555]">chỉ xem</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {detail && (
        <div className="space-y-1.5 rounded border border-[#2a2a2a] bg-[#101010] p-2">
          <p className="text-[10px] font-medium text-[#ccc]">{detail.profile.nameVi}</p>
          <div className="grid grid-cols-2 gap-1">
            <InfoChip label="Thang" value={detail.scaleLabel} />
            <InfoChip label="Cadence" value={detail.cadenceLabel} />
          </div>
          <InfoChip
            label="Progression mẫu"
            value={detail.progressionPreview.join(" → ") || "—"}
            mono
          />
          <p className="text-[9px] leading-relaxed text-[#888]">
            {detail.profile.emotionalProfileVi}
          </p>
          {detail.runtimeSystemId && detail.runtimeSystemId !== harmonySystemId && (
            <button
              type="button"
              onClick={() => setHarmonySystemId(detail.runtimeSystemId!)}
              className="w-full rounded bg-[#ff764d] py-1 text-[10px] font-medium text-white hover:bg-[#e86a42]"
            >
              Áp dụng hệ {RUNTIME_SYSTEM_LABELS[detail.runtimeSystemId]}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function InfoChip({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded border border-[#222] bg-[#141414] px-1.5 py-1">
      <div className="text-[8px] uppercase tracking-wider text-[#555]">{label}</div>
      <p
        className={`truncate text-[10px] text-[#ccc] ${mono ? "font-mono" : ""}`}
        title={value}
      >
        {value}
      </p>
    </div>
  );
}
