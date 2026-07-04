"use client";

import { CompositionPipelineStrip } from "@/components/compose/ComposeCockpitSections";
import { CompositionMetricsRow } from "@/components/compose/MetricsPanel";
import { AiSuggestionsStrip } from "@/components/compose/ComposeCockpitSections";
import { CompositionBlueprintCanvas } from "@/components/compose/CompositionBlueprintCanvas";

export function ComposeCockpit() {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#121212]">
      <CompositionPipelineStrip />
      <CompositionMetricsRow />
      <AiSuggestionsStrip />
      <CompositionBlueprintCanvas />
    </div>
  );
}
