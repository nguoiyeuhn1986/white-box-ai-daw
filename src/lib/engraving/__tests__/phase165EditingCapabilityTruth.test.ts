import { describe, expect, it } from "vitest";
import { resolveOrchestralEditingCapability } from "@/lib/engraving/orchestralEditingCapability";

describe("Phase 16.5 editing capability truth", () => {
  it("reports Select for the active orchestral selection surface", () => {
    expect(resolveOrchestralEditingCapability({ rendererActive: true, scoreEditMode: "select", noteInputEnabled: false, editEnabled: true })).toBe("Select");
  });
  it("reports Note Input only when note input is genuinely enabled", () => {
    expect(resolveOrchestralEditingCapability({ rendererActive: true, scoreEditMode: "noteInput", noteInputEnabled: true, editEnabled: true })).toBe("Note Input");
    expect(resolveOrchestralEditingCapability({ rendererActive: true, scoreEditMode: "noteInput", noteInputEnabled: false, editEnabled: true })).toBe("Navigate");
  });
  it("reports Edit for the legacy editable renderer", () => {
    expect(resolveOrchestralEditingCapability({ rendererActive: false, scoreEditMode: "insert", noteInputEnabled: false, editEnabled: true })).toBe("Edit");
  });
});
