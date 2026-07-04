"use client";

import { useEffect, useMemo, useState } from "react";
import { ThemeVersionCompareModal } from "@/components/ThemeVersionCompareModal";
import { ACCENT } from "@/lib/designTokens";
import { buildThemeVersionCompare, getThemeVersions, themeGroupIdOf } from "@/lib/themeVersionCompare";
import {
  buildVersionDiff,
  buildVersionLines,
  type VersionLine,
} from "@/lib/versionManager";
import {
  setVersionComparePair,
  setVersionManagerEntry,
  setVersionManagerGroup,
  setVersionManagerView,
} from "@/lib/versionManagerStore";
import { useVersionManagerUi } from "@/hooks/useVersionManagerUi";
import { useMusicStore } from "@/store/useMusicStore";
import type { ThemeVersionKind } from "@/types/themeLibrary";

const KIND_COLORS: Record<ThemeVersionKind, string> = {
  original: "#6ecbf5",
  ai: "#b794f6",
  edited: "#ffd166",
  approved: "#4ade80",
};

function VersionRow({
  label,
  kind,
  approved,
  noteCount,
  preview,
  createdAt,
  selected,
  compareA,
  compareB,
  onSelect,
  onToggleCompareA,
  onToggleCompareB,
}: {
  label: string;
  kind: ThemeVersionKind;
  approved: boolean;
  noteCount: number;
  preview: string;
  createdAt: number;
  selected: boolean;
  compareA: boolean;
  compareB: boolean;
  onSelect: () => void;
  onToggleCompareA: () => void;
  onToggleCompareB: () => void;
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded border px-2 py-1.5 ${
        selected ? "border-[#555] bg-[#1e1e1e]" : "border-[#2a2a2a] bg-[#141414]"
      }`}
      style={selected ? { borderColor: ACCENT.control } : undefined}
    >
      <button
        type="button"
        onClick={onSelect}
        className="min-w-0 flex-1 text-left"
      >
        <div className="flex items-center gap-2">
          <span
            className="rounded px-1.5 py-0.5 text-[8px] font-bold uppercase"
            style={{
              backgroundColor: `${KIND_COLORS[kind]}22`,
              color: KIND_COLORS[kind],
            }}
          >
            {label}
          </span>
          {approved && (
            <span className="text-[8px] font-semibold text-[#4ade80]">★ Approved</span>
          )}
        </div>
        <p className="mt-0.5 truncate font-mono text-[9px] text-[#888]">{preview || "—"}</p>
        <p className="text-[8px] text-[#555]">
          {noteCount} notes · {new Date(createdAt).toLocaleString()}
        </p>
      </button>
      <div className="flex shrink-0 flex-col gap-0.5">
        <button
          type="button"
          title="Diff left"
          onClick={onToggleCompareA}
          className={`rounded px-1 text-[8px] ${
            compareA ? "bg-[#333] text-white" : "text-[#666] hover:text-[#aaa]"
          }`}
        >
          A
        </button>
        <button
          type="button"
          title="Diff right"
          onClick={onToggleCompareB}
          className={`rounded px-1 text-[8px] ${
            compareB ? "bg-[#333] text-white" : "text-[#666] hover:text-[#aaa]"
          }`}
        >
          B
        </button>
      </div>
    </div>
  );
}

interface VersionManagerProps {
  embedded?: boolean;
}

export function VersionManager({ embedded = false }: VersionManagerProps) {
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const hydrateThemeLibrary = useMusicStore((s) => s.hydrateThemeLibrary);
  const restoreThemeVersion = useMusicStore((s) => s.restoreThemeVersion);
  const approveThemeVersion = useMusicStore((s) => s.approveThemeVersion);
  const mergeThemeVersions = useMusicStore((s) => s.mergeThemeVersions);
  const saveCurrentAsThemeVersion = useMusicStore((s) => s.saveCurrentAsThemeVersion);
  const duplicateThemeLibraryEntry = useMusicStore((s) => s.duplicateThemeLibraryEntry);

  const ui = useVersionManagerUi();
  const [showCompareModal, setShowCompareModal] = useState(false);

  useEffect(() => {
    hydrateThemeLibrary();
  }, [hydrateThemeLibrary]);

  const lines = useMemo(
    () => buildVersionLines(themeLibrary, projectTree),
    [themeLibrary, projectTree]
  );

  const activeLine: VersionLine | null = useMemo(() => {
    if (ui.selectedGroupId) {
      return lines.find((l) => l.themeGroupId === ui.selectedGroupId) ?? null;
    }
    if (selectedProjectNodeId) {
      const nodeMatch = lines.find((l) => l.projectNodeId === selectedProjectNodeId);
      if (nodeMatch) return nodeMatch;
    }
    return lines[0] ?? null;
  }, [lines, ui.selectedGroupId, selectedProjectNodeId]);

  useEffect(() => {
    if (!activeLine) return;
    if (!ui.selectedGroupId) {
      setVersionManagerGroup(activeLine.themeGroupId);
    }
  }, [activeLine, ui.selectedGroupId]);

  const entriesById = useMemo(
    () => new Map(themeLibrary.map((e) => [e.id, e])),
    [themeLibrary]
  );

  const groupEntries = activeLine
    ? getThemeVersions(themeLibrary, activeLine.themeGroupId)
    : [];

  const selectedEntry = ui.selectedEntryId
    ? entriesById.get(ui.selectedEntryId)
    : groupEntries[groupEntries.length - 1];

  const diff =
    ui.compareEntryIdA && ui.compareEntryIdB
      ? (() => {
          const left = entriesById.get(ui.compareEntryIdA);
          const right = entriesById.get(ui.compareEntryIdB);
          if (!left || !right) return null;
          return buildVersionDiff(left, right, groupEntries);
        })()
      : null;

  const compareSnapshot = activeLine
    ? buildThemeVersionCompare(themeLibrary, activeLine.themeGroupId)
    : null;

  const captureKind = (kind: ThemeVersionKind) => {
    if (!activeLine) return;
    saveCurrentAsThemeVersion({
      themeLineName: activeLine.themeLineName,
      versionKind: kind,
      projectNodeId: activeLine.projectNodeId ?? undefined,
    });
  };

  return (
    <section
      className={`flex h-full flex-col overflow-hidden ${
        embedded ? "bg-[#0f0f0f]" : "ui-section bg-[#161616]"
      }`}
      aria-label="Version manager"
    >
      <div className="shrink-0 border-b border-[#222] px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[10px] font-bold uppercase tracking-widest"
            style={{ color: ACCENT.control }}
          >
            Version Manager
          </span>
          <div className="flex flex-wrap gap-1">
            {(["list", "history", "diff", "compare"] as const).map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setVersionManagerView(view)}
                className={`rounded px-2 py-0.5 text-[8px] font-semibold uppercase ${
                  ui.view === view ? "text-white" : "text-[#666] hover:text-[#aaa]"
                }`}
                style={
                  ui.view === view
                    ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control }
                    : undefined
                }
              >
                {view}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="w-44 shrink-0 overflow-y-auto border-r border-[#222] p-2">
          <p className="mb-1 text-[8px] font-bold uppercase tracking-wider text-[#555]">
            Theme lines
          </p>
          {lines.length === 0 ? (
            <button
              type="button"
              onClick={() =>
                saveCurrentAsThemeVersion({
                  themeLineName: "Theme A",
                  versionKind: "original",
                  projectNodeId: "theme-a",
                })
              }
              className="w-full rounded border border-dashed border-[#444] px-2 py-2 text-[9px] text-[#888] hover:border-[#666] hover:text-[#ccc]"
            >
              Capture Theme A (Original)
            </button>
          ) : (
            lines.map((line) => (
              <button
                key={line.themeGroupId}
                type="button"
                onClick={() => setVersionManagerGroup(line.themeGroupId)}
                className={`mb-1 w-full rounded px-2 py-1.5 text-left text-[10px] ${
                  activeLine?.themeGroupId === line.themeGroupId
                    ? "bg-[#2a2a2a] text-white"
                    : "text-[#aaa] hover:bg-[#1a1a1a]"
                }`}
              >
                <div className="font-semibold">{line.themeLineName}</div>
                <div className="text-[8px] text-[#666]">
                  {line.versions.length} version{line.versions.length === 1 ? "" : "s"}
                </div>
              </button>
            ))
          )}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {activeLine ? (
            <>
              <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[#222] px-2 py-1.5">
                <span className="mr-1 text-[10px] font-semibold text-[#ddd]">
                  {activeLine.themeLineName}
                </span>
                <button
                  type="button"
                  disabled={!selectedEntry}
                  onClick={() => selectedEntry && restoreThemeVersion(selectedEntry.id)}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222] disabled:opacity-40"
                >
                  Restore
                </button>
                <button
                  type="button"
                  disabled={!ui.compareEntryIdA || !ui.compareEntryIdB}
                  onClick={() => setVersionManagerView("diff")}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222] disabled:opacity-40"
                >
                  Diff
                </button>
                <button
                  type="button"
                  onClick={() => setShowCompareModal(true)}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222]"
                >
                  Compare
                </button>
                <button
                  type="button"
                  disabled={!ui.compareEntryIdA || !ui.compareEntryIdB}
                  onClick={() => {
                    if (ui.compareEntryIdA && ui.compareEntryIdB) {
                      mergeThemeVersions(ui.compareEntryIdA, ui.compareEntryIdB, true);
                    }
                  }}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222] disabled:opacity-40"
                >
                  Merge → New
                </button>
                <button
                  type="button"
                  disabled={!selectedEntry}
                  onClick={() => selectedEntry && approveThemeVersion(selectedEntry.id)}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#4ade80] hover:bg-[#222] disabled:opacity-40"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => captureKind("edited")}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222]"
                >
                  Save Edited
                </button>
                <button
                  type="button"
                  onClick={() => captureKind("ai")}
                  className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222]"
                >
                  Save AI Take
                </button>
                {selectedEntry && (
                  <button
                    type="button"
                    onClick={() => duplicateThemeLibraryEntry(selectedEntry.id)}
                    className="ml-auto rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222]"
                  >
                    + Version
                  </button>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {ui.view === "diff" && diff && (
                  <div className="mb-3 rounded border border-[#333] bg-[#141414] p-3">
                    <h3 className="text-[10px] font-bold uppercase tracking-wider text-[#888]">
                      Diff
                    </h3>
                    <p className="mt-1 text-[11px] text-[#ddd]">{diff.summary}</p>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {diff.familyDiffs.map((f) => (
                        <div
                          key={f.family}
                          className="rounded bg-[#1a1a1a] px-2 py-1 text-center"
                        >
                          <p className="text-[8px] uppercase text-[#666]">{f.family}</p>
                          <p className="font-mono text-[11px] text-[#ddd]">
                            {f.leftCount} → {f.rightCount}
                            <span
                              className={
                                f.delta > 0
                                  ? " text-[#4ade80]"
                                  : f.delta < 0
                                    ? " text-[#f87171]"
                                    : " text-[#666]"
                              }
                            >
                              {" "}
                              ({f.delta >= 0 ? "+" : ""}
                              {f.delta})
                            </span>
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {ui.view === "compare" && compareSnapshot && (
                  <p className="mb-2 text-[10px] text-[#888]">
                    Open the score matrix compare for harmonic/melodic/orchestration scores.
                  </p>
                )}

                {ui.view === "history" ? (
                  <div className="space-y-1">
                    {[...activeLine.versions]
                      .sort((a, b) => b.createdAt - a.createdAt)
                      .map((v) => (
                        <VersionRow
                          key={v.entryId}
                          {...v}
                          selected={ui.selectedEntryId === v.entryId}
                          compareA={ui.compareEntryIdA === v.entryId}
                          compareB={ui.compareEntryIdB === v.entryId}
                          onSelect={() => setVersionManagerEntry(v.entryId)}
                          onToggleCompareA={() =>
                            setVersionComparePair(
                              ui.compareEntryIdA === v.entryId ? null : v.entryId,
                              ui.compareEntryIdB
                            )
                          }
                          onToggleCompareB={() =>
                            setVersionComparePair(
                              ui.compareEntryIdA,
                              ui.compareEntryIdB === v.entryId ? null : v.entryId
                            )
                          }
                        />
                      ))}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {activeLine.versions.map((v) => (
                      <VersionRow
                        key={v.entryId}
                        {...v}
                        selected={ui.selectedEntryId === v.entryId}
                        compareA={ui.compareEntryIdA === v.entryId}
                        compareB={ui.compareEntryIdB === v.entryId}
                        onSelect={() => setVersionManagerEntry(v.entryId)}
                        onToggleCompareA={() =>
                          setVersionComparePair(
                            ui.compareEntryIdA === v.entryId ? null : v.entryId,
                            ui.compareEntryIdB
                          )
                        }
                        onToggleCompareB={() =>
                          setVersionComparePair(
                            ui.compareEntryIdA,
                            ui.compareEntryIdB === v.entryId ? null : v.entryId
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-4 text-center text-[11px] text-[#666]">
              Save an original version to start version control for Theme A, B, C…
            </div>
          )}
        </div>
      </div>

      {showCompareModal && compareSnapshot && (
        <ThemeVersionCompareModal
          compare={compareSnapshot}
          entriesById={entriesById}
          onClose={() => setShowCompareModal(false)}
        />
      )}
    </section>
  );
}
