"use client";

import { useCallback, useMemo } from "react";
import {
  acknowledgeExportWarnings,
  buildExportCenterView,
  closeExportCenter,
  openExportCenter,
  setExportCenterStep,
  setExportDestinationFilenameHint,
  setExportFormat,
  setExportScope,
  setExportSurfaceMode,
  type ExportSurfaceMode,
} from "@/lib/exportCenter";
import { getDefaultExportJobExecutor } from "@/lib/export/jobs";
import { SUPPORTED_SCORE_EXPORT_FORMATS } from "@/lib/export/types";
import { useExportCenter } from "@/hooks/useExportCenter";
import { useExportCenterActions } from "@/hooks/useExportCenterActions";
import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";
import { useModuleShortcut } from "@/modules/core";
import { shouldRouteExportShortcut } from "@/lib/exportCenter/exportKeyboardPolicy";

const FORMAT_LABELS: Record<string, string> = {
  musicxml: "MusicXML",
  compressedMusicxml: "Compressed MusicXML (.mxl)",
  midi: "Standard MIDI",
  pdf: "PDF",
  publicationPackage: "Publication Package",
};

export function ExportCenterPanel() {
  const center = useExportCenter();
  const { startExport, cancelActiveJob, syncContext } = useExportCenterActions();
  const job = center.activeJobId
    ? getDefaultExportJobExecutor().getSnapshot(center.activeJobId)
    : undefined;
  const view = useMemo(
    () => buildExportCenterView({ center, job }),
    [center, job]
  );

  const handleShortcut = useCallback(
    (event?: KeyboardEvent) => {
      if (
        event &&
        !shouldRouteExportShortcut({
          targetTagName: (event.target as HTMLElement | undefined)?.tagName,
          targetIsContentEditable: (event.target as HTMLElement | undefined)?.isContentEditable,
        })
      ) {
        return;
      }
      if (center.open) closeExportCenter();
      else openExportCenter();
    },
    [center.open]
  );

  useModuleShortcut({
    id: "export-center",
    keys: "ctrl+shift+e",
    description: "Open Export Center",
    global: true,
    handler: () => handleShortcut(),
  });

  if (!center.open) return null;

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Center"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#333] bg-[#121212] shadow-2xl"
        style={{ borderColor: `${ACCENT.control}44` }}
      >
        <header className="flex items-center justify-between border-b border-[#2a2a2a] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[#eee]">Export Center</h2>
            <p className="text-[10px] text-[#888]">{view.revisionLabel}</p>
          </div>
          <button
            type="button"
            onClick={() => closeExportCenter()}
            className="rounded border border-[#444] px-2 py-0.5 text-[10px] text-[#aaa]"
          >
            Close
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[11px] text-[#ccc]">
          <section>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#777]">
              Surface
            </p>
            <div className="flex gap-2">
              {(["fullScore", "currentPart"] as ExportSurfaceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setExportSurfaceMode(mode)}
                  className={`rounded border px-2 py-1 ${
                    center.surfaceMode === mode
                      ? "border-[#5b9cf5] text-[#5b9cf5]"
                      : "border-[#333] text-[#aaa]"
                  }`}
                >
                  {mode === "fullScore" ? "Full Score" : "Current Part"}
                </button>
              ))}
            </div>
          </section>

          <section>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#777]">
              Format
            </p>
            <div className="flex flex-wrap gap-2">
              {SUPPORTED_SCORE_EXPORT_FORMATS.map((format) => (
                <button
                  key={format}
                  type="button"
                  data-export-format={format}
                  onClick={() => setExportFormat(format)}
                  className={`rounded border px-2 py-1 ${
                    center.format === format
                      ? "border-[#7ddf7d] text-[#7ddf7d]"
                      : "border-[#333] text-[#aaa]"
                  }`}
                >
                  {FORMAT_LABELS[format] ?? format}
                </button>
              ))}
            </div>
          </section>

          {center.step === "destination" && (
            <section>
              <label className="mb-1 block text-[10px] uppercase text-[#777]">
                Filename
              </label>
              <input
                className="w-full rounded border border-[#333] bg-[#0d0d0d] px-2 py-1 text-[11px]"
                value={center.destinationFilenameHint}
                onChange={(event) =>
                  setExportDestinationFilenameHint(event.target.value)
                }
              />
            </section>
          )}

          {view.userDiagnostics.length > 0 && (
            <section className="rounded border border-[#443322] bg-[#1a140f] p-2">
              <p className="mb-1 text-[10px] font-semibold text-[#d4a574]">Diagnostics</p>
              <ul className="space-y-1">
                {view.userDiagnostics.map((entry, index) => (
                  <li key={`${entry.code}-${index}`} className="text-[10px] text-[#cbb59a]">
                    {entry.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(center.step === "progress" || job) && (
            <section className="rounded border border-[#223344] bg-[#0f141a] p-2">
              <p className="text-[10px] text-[#8ab4f8]">{view.progressLabel}</p>
              {job?.progress.completedUnits !== undefined &&
                job.progress.totalUnits !== undefined && (
                  <p className="text-[10px] text-[#6688aa]">
                    {job.progress.completedUnits}/{job.progress.totalUnits}{" "}
                    {job.progress.unitLabel ?? "units"}
                  </p>
                )}
            </section>
          )}

          {view.completedArtifacts.length > 0 && (
            <section>
              <p className="mb-1 text-[10px] uppercase text-[#777]">Artifacts</p>
              <ul className="list-disc pl-4 text-[10px] text-[#9fdf9f]">
                {view.completedArtifacts.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-[#2a2a2a] px-4 py-3">
          <div className="text-[10px] text-[#666]">Ctrl+Shift+E</div>
          <div className="flex gap-2">
            {view.userDiagnostics.some((entry) => entry.severity === "warning") &&
              !center.warningsAcknowledged && (
                <button
                  type="button"
                  onClick={() => acknowledgeExportWarnings()}
                  className="rounded border border-[#d4a574] px-2 py-1 text-[10px] text-[#d4a574]"
                >
                  Acknowledge warnings
                </button>
              )}
          <button
            type="button"
            disabled={!view.canStart}
            onClick={() => setExportCenterStep("destination")}
            className="rounded border border-[#444] px-2 py-1 text-[10px] text-[#ccc] disabled:opacity-40"
          >
            Destination
          </button>
            <button
              type="button"
              data-export-start="true"
              disabled={!view.canStart}
              onClick={async () => {
                syncContext();
                setExportScope(
                  center.surfaceMode === "currentPart"
                    ? {
                        type: "currentPart",
                        partDefinitionId: center.activePartDefinitionId!,
                      }
                    : { type: "fullScore" }
                );
                await startExport();
              }}
              className="rounded border px-2 py-1 text-[10px] font-semibold"
              style={{
                borderColor: ACCENT_MUTED.control,
                color: ACCENT_MUTED.control,
              }}
            >
              Start export
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
