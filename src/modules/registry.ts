import type { WorkstationModuleMeta } from "@/modules/core/types";

/** Canonical module registry — PART 12 architecture map. */
export const WORKSTATION_MODULES: WorkstationModuleMeta[] = [
  { id: "explorer", label: "Explorer", description: "Project tree & form", shortcut: "E" },
  { id: "trackManager", label: "Track Manager", description: "100+ orchestral tracks" },
  { id: "timeline", label: "Timeline", description: "Form & structure lanes" },
  { id: "harmonyTimeline", label: "Harmony Timeline", description: "Harmonic analysis lanes", shortcut: "H" },
  { id: "compositionGraph", label: "Composition Graph", description: "Blueprint graph view" },
  { id: "inspector", label: "Inspector", description: "Contextual properties", shortcut: "I" },
  { id: "aiCommandCenter", label: "AI Command Center", description: "25 AI commands", shortcut: "Ctrl+K" },
  { id: "taskCenter", label: "Task Center", description: "Issues & fixes" },
  { id: "versionManager", label: "Version Manager", description: "Theme versions" },
  { id: "mixer", label: "Mixer", description: "Levels & pan", shortcut: "M" },
  { id: "scoreEditor", label: "Score Editor", description: "Notation surface", shortcut: "F" },
  { id: "statusBar", label: "Status Bar", description: "Cursor & system state" },
];

export function moduleMeta(id: string): WorkstationModuleMeta | undefined {
  return WORKSTATION_MODULES.find((m) => m.id === id);
}
