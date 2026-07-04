"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AI_GOAL_LABELS } from "@/types/aiComposer";
import { LEITMOTIF_TAGS } from "@/types/music";
import {
  DEFAULT_THEME_FILTERS,
  type ThemeLibraryFilters,
} from "@/types/themeLibrary";
import {
  filterThemeEntries,
  formatDuration,
  pitchToMiniY,
  uniqueThemeStyles,
} from "@/lib/themeLibrary";
import { useMusicStore } from "@/store/useMusicStore";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";
import {
  buildThemeVersionCompare,
  themeGroupIdOf,
  versionOf,
} from "@/lib/themeVersionCompare";
import { ThemeVersionCompareModal } from "./ThemeVersionCompareModal";

function ThemePreviewMini({ entry }: { entry: ThemeLibraryEntry }) {
  const notes = [...entry.sourcePhrase]
    .sort((a, b) => a.time - b.time)
    .slice(0, 16);
  const width = 140;
  const step = width / Math.max(notes.length, 1);

  return (
    <svg
      viewBox={`0 0 ${width} 32`}
      className="h-8 w-full shrink-0 rounded bg-[#0d0d0d]"
      aria-hidden
    >
      {notes.length === 0 ? (
        <text x={8} y={18} fill="#555" fontSize={8}>
          no preview
        </text>
      ) : (
        notes.map((note, i) => (
          <rect
            key={`${note.id}-${i}`}
            x={i * step + 1}
            y={pitchToMiniY(note.pitch)}
            width={Math.max(4, step - 2)}
            height={4}
            rx={1}
            fill={entry.favorite ? "#ffd166" : "#ff764d"}
            opacity={0.85}
          />
        ))
      )}
    </svg>
  );
}

function ActionBtn({
  children,
  onClick,
  danger,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  title: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onClick();
      }}
      className={`rounded px-1.5 py-0.5 text-[9px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        danger
          ? "text-[#f88] hover:bg-[#331818]"
          : "text-[#888] hover:bg-[#333] hover:text-[#ddd]"
      }`}
    >
      {children}
    </button>
  );
}

export function ThemeLibrary() {
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const selectedThemeLibraryId = useMusicStore((s) => s.selectedThemeLibraryId);
  const renameThemeLibraryEntry = useMusicStore((s) => s.renameThemeLibraryEntry);
  const duplicateThemeLibraryEntry = useMusicStore(
    (s) => s.duplicateThemeLibraryEntry
  );
  const deleteThemeLibraryEntry = useMusicStore((s) => s.deleteThemeLibraryEntry);
  const toggleThemeLibraryFavorite = useMusicStore(
    (s) => s.toggleThemeLibraryFavorite
  );
  const reuseThemeLibraryEntry = useMusicStore((s) => s.reuseThemeLibraryEntry);
  const selectThemeLibraryEntry = useMusicStore((s) => s.selectThemeLibraryEntry);

  const [filters, setFilters] = useState<ThemeLibraryFilters>(
    DEFAULT_THEME_FILTERS
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [versionCompareGroupId, setVersionCompareGroupId] = useState<
    string | null
  >(null);

  const styles = useMemo(
    () => uniqueThemeStyles(themeLibrary),
    [themeLibrary]
  );

  const versionCompare = useMemo(() => {
    if (!versionCompareGroupId) return null;
    return buildThemeVersionCompare(themeLibrary, versionCompareGroupId);
  }, [themeLibrary, versionCompareGroupId]);

  const entriesById = useMemo(
    () => new Map(themeLibrary.map((e) => [e.id, e])),
    [themeLibrary]
  );

  const versionCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of themeLibrary) {
      const gid = themeGroupIdOf(entry);
      counts.set(gid, (counts.get(gid) ?? 0) + 1);
    }
    return counts;
  }, [themeLibrary]);

  const startRename = (entry: ThemeLibraryEntry) => {
    setRenamingId(entry.id);
    setDraftName(entry.name);
  };

  const commitRename = (id: string) => {
    renameThemeLibraryEntry(id, draftName);
    setRenamingId(null);
  };

  const filtered = useMemo(
    () => filterThemeEntries(themeLibrary, filters),
    [themeLibrary, filters]
  );

  const openVersionCompare = (entry: ThemeLibraryEntry) => {
    setVersionCompareGroupId(themeGroupIdOf(entry));
  };

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Theme Library
        </h2>
        <span className="text-[9px] text-[#555]">{filtered.length} themes</span>
      </div>

      <div className="mb-2 space-y-1.5">
        <input
          type="search"
          placeholder="Search name, style, preview…"
          value={filters.search}
          onChange={(e) =>
            setFilters((f) => ({ ...f, search: e.target.value }))
          }
          className="w-full rounded border border-[#333] bg-[#111] px-2 py-1 text-[10px] text-[#ddd] outline-none focus:border-[#ff764d]"
        />
        <div className="flex flex-wrap gap-1">
          <select
            value={filters.style}
            onChange={(e) =>
              setFilters((f) => ({ ...f, style: e.target.value }))
            }
            className="rounded border border-[#333] bg-[#111] px-1.5 py-0.5 text-[9px] text-[#aaa]"
          >
            <option value="all">All styles</option>
            {styles.map((style) => (
              <option key={style} value={style}>
                {style}
              </option>
            ))}
          </select>
          <select
            value={filters.leitmotif}
            onChange={(e) =>
              setFilters((f) => ({ ...f, leitmotif: e.target.value }))
            }
            className="rounded border border-[#333] bg-[#111] px-1.5 py-0.5 text-[9px] text-[#aaa]"
          >
            <option value="all">All leitmotifs</option>
            {LEITMOTIF_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({ ...f, favoritesOnly: !f.favoritesOnly }))
            }
            className={`rounded border px-1.5 py-0.5 text-[9px] ${
              filters.favoritesOnly
                ? "border-[#ffd166] bg-[#3d3520] text-[#ffd166]"
                : "border-[#333] bg-[#111] text-[#888]"
            }`}
          >
            ★ Favorites
          </button>
        </div>
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="rounded border border-dashed border-[#333] p-3 text-center text-[10px] text-[#555]">
            No themes yet. Generate with AI Composer to capture themes here.
          </p>
        ) : (
          filtered.map((entry) => {
            const selected = selectedThemeLibraryId === entry.id;
            const groupId = themeGroupIdOf(entry);
            const versionCount = versionCountByGroup.get(groupId) ?? 1;
            const goalLabel =
              entry.aiGoal === "MAGIC_RUN"
                ? "Magic Run"
                : entry.aiGoal === "AI_PIPELINE"
                  ? "AI Pipeline"
                  : AI_GOAL_LABELS[entry.aiGoal];

            return (
              <div
                key={entry.id}
                role="button"
                tabIndex={0}
                onClick={() => selectThemeLibraryEntry(entry.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") selectThemeLibraryEntry(entry.id);
                }}
                className={`rounded border p-2 text-left transition-colors ${
                  selected
                    ? "border-[#ff764d]/50 bg-[#2a1f18]"
                    : "border-[#2a2a2a] bg-[#141414] hover:border-[#444]"
                }`}
              >
                <div className="mb-1.5 flex items-start gap-2">
                  <button
                    type="button"
                    title={entry.favorite ? "Unfavorite" : "Favorite"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleThemeLibraryFavorite(entry.id);
                    }}
                    className={`shrink-0 text-sm leading-none ${
                      entry.favorite ? "text-[#ffd166]" : "text-[#444]"
                    }`}
                  >
                    ★
                  </button>
                  <div className="min-w-0 flex-1">
                    {renamingId === entry.id ? (
                      <input
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onBlur={() => commitRename(entry.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(entry.id);
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full rounded border border-[#555] bg-[#111] px-1 py-0 text-[11px] text-white outline-none focus:border-[#ff764d]"
                        autoFocus
                      />
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[11px] font-medium text-[#eee]">
                          {entry.themeLineName ?? entry.name}
                        </p>
                        <span className="shrink-0 rounded bg-[#2a1f3d] px-1 py-0.5 text-[8px] font-semibold text-[#c4b5fd]">
                          v{versionOf(entry)}
                        </span>
                        {versionCount > 1 && (
                          <span className="shrink-0 text-[8px] text-[#666]">
                            · {versionCount} versions
                          </span>
                        )}
                      </div>
                    )}
                    <p className="truncate text-[9px] text-[#666]">
                      {entry.style} · {goalLabel}
                      {entry.leitmotif ? ` · ${entry.leitmotif}` : ""}
                    </p>
                  </div>
                </div>

                <ThemePreviewMini entry={entry} />

                <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px]">
                  <div>
                    <span className="text-[#555]">Score: </span>
                    <span className="text-[#aaa]">
                      {entry.noteCount} n · {entry.measureCount} m
                    </span>
                  </div>
                  <div>
                    <span className="text-[#555]">Duration: </span>
                    <span className="text-[#aaa]">
                      {formatDuration(entry.durationBeats)}
                    </span>
                  </div>
                  <div className="col-span-2 truncate">
                    <span className="text-[#555]">Motif: </span>
                    <span className="text-[#888]">{entry.preview}</span>
                  </div>
                  <div className="col-span-2 truncate">
                    <span className="text-[#555]">Phrase: </span>
                    <span className="text-[#888]">
                      {entry.sourcePhrase.length > 0
                        ? entry.sourcePhrase
                            .sort((a, b) => a.time - b.time)
                            .slice(0, 6)
                            .map((n) => n.pitch)
                            .join(" → ")
                        : "—"}
                    </span>
                  </div>
                </div>

                <div className="mt-1.5 flex flex-wrap gap-0.5 border-t border-[#2a2a2a] pt-1.5">
                  <ActionBtn title="Rename" onClick={() => startRename(entry)}>
                    Rename
                  </ActionBtn>
                  <ActionBtn
                    title="New version"
                    onClick={() => duplicateThemeLibraryEntry(entry.id)}
                  >
                    + Ver
                  </ActionBtn>
                  <ActionBtn
                    title={
                      versionCount > 1
                        ? "Compare versions"
                        : "Tạo v2 bằng + Ver trước khi so sánh"
                    }
                    disabled={versionCount <= 1}
                    onClick={() => openVersionCompare(entry)}
                  >
                    Compare
                  </ActionBtn>
                  <ActionBtn
                    title="Load into editor"
                    onClick={() => reuseThemeLibraryEntry(entry.id)}
                  >
                    Reuse
                  </ActionBtn>
                  <ActionBtn
                    title="Delete"
                    danger
                    onClick={() => deleteThemeLibraryEntry(entry.id)}
                  >
                    Del
                  </ActionBtn>
                </div>
              </div>
            );
          })
        )}
      </div>

      {versionCompare && (
        <ThemeVersionCompareModal
          compare={versionCompare}
          entriesById={entriesById}
          onClose={() => setVersionCompareGroupId(null)}
        />
      )}
    </div>
  );
}
