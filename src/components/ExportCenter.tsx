"use client";

import { openExportCenter } from "@/lib/exportCenter";
import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";
import { ExportCenterPanel } from "@/components/ExportCenterPanel";

export function ExportCenter() {
  return (
    <>
      <button
        type="button"
        onClick={() => openExportCenter()}
        className="flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold transition-colors hover:opacity-90"
        style={{
          borderColor: `${ACCENT.control}55`,
          background: "linear-gradient(135deg, #142033, #101820)",
          color: ACCENT_MUTED.control,
        }}
        title="Export Center — score artifacts and publication bundles"
      >
        <span aria-hidden className="text-[12px]">
          ⬇
        </span>
        <span className="hidden sm:inline">Export</span>
      </button>
      <ExportCenterPanel />
    </>
  );
}
