import { describe, expect, it } from "vitest";
import { resolveOrchestralRendererCapability } from "@/lib/engraving/orchestralRendererCapability";

describe("orchestral renderer capability", () => {
  it("reports the highest real interaction capability without a read-only label", () => {
    expect(resolveOrchestralRendererCapability({ canNavigate: true, canSelect: false, canInputNotes: false, canEdit: false })).toBe("Navigate");
    expect(resolveOrchestralRendererCapability({ canNavigate: true, canSelect: true, canInputNotes: false, canEdit: false })).toBe("Select");
    expect(resolveOrchestralRendererCapability({ canNavigate: true, canSelect: true, canInputNotes: true, canEdit: false })).toBe("Note Input");
    expect(resolveOrchestralRendererCapability({ canNavigate: true, canSelect: true, canInputNotes: true, canEdit: true })).toBe("Edit");
  });
});
