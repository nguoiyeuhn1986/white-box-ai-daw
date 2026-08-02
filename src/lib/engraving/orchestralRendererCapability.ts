export type OrchestralRendererCapability = "Navigate" | "Select" | "Note Input" | "Edit";

export function resolveOrchestralRendererCapability(input: {
  canNavigate: boolean;
  canSelect: boolean;
  canInputNotes: boolean;
  canEdit: boolean;
}): OrchestralRendererCapability {
  if (input.canEdit) return "Edit";
  if (input.canInputNotes) return "Note Input";
  if (input.canSelect) return "Select";
  return "Navigate";
}
