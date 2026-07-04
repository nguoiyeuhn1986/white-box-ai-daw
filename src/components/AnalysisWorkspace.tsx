"use client";

import { GlobalTimeline } from "@/components/GlobalTimeline";
import { AiSuggestionsPanel } from "@/components/AiSuggestionsPanel";
import { SymphonyDashboard } from "@/components/SymphonyDashboard";

export function AnalysisWorkspace() {
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[#121212]">
      <div className="border-b border-[#2a2a2a] bg-[#161616] px-4 py-2">
        <SymphonyDashboard compact hideProjectName />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <AiSuggestionsPanel prominent />
      </div>

      <div className="shrink-0 border-t border-[#333] bg-[#161616]">
        <GlobalTimeline />
      </div>
    </main>
  );
}
