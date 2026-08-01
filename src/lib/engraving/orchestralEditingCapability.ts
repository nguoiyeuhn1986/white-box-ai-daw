export type OrchestralEditingCapability = "Navigate" | "Select" | "Note Input" | "Edit";

export function resolveOrchestralEditingCapability(input: {
  rendererActive: boolean;
  scoreEditMode: "select" | "noteInput" | "insert" | "repitch" | "chordInput";
  noteInputEnabled: boolean;
  editEnabled: boolean;
}): OrchestralEditingCapability {
  if (!input.rendererActive) return "Edit";
  if (input.scoreEditMode === "noteInput" || input.scoreEditMode === "chordInput") {
    return input.noteInputEnabled ? "Note Input" : "Navigate";
  }
  if (input.scoreEditMode === "insert" || input.scoreEditMode === "repitch") {
    return input.editEnabled ? "Edit" : "Select";
  }
  return input.editEnabled ? "Select" : "Navigate";
}
