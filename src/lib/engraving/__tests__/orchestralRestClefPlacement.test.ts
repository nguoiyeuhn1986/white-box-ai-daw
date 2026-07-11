import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createOrchestralRestStaveNote } from "@/lib/engraving/vexflow/vexflowMeasureRenderer";

function noteClef(note: unknown): string | undefined {
  return (note as { clef?: string }).clef;
}

describe("orchestral rest clef placement", () => {
  it("rest StaveNotes carry clef so bass/alto are not drawn as treble", () => {
    const bass = createOrchestralRestStaveNote({ clef: "bass", duration: "wr" });
    const alto = createOrchestralRestStaveNote({ clef: "alto", duration: "wr" });
    const treble = createOrchestralRestStaveNote({ clef: "treble", duration: "wr" });

    expect(noteClef(bass)).toBe("bass");
    expect(noteClef(alto)).toBe("alto");
    expect(noteClef(treble)).toBe("treble");
    expect(bass.getKeys()[0]).toBe("d/3");
    expect(alto.getKeys()[0]).toBe("c/4");
    expect(treble.getKeys()[0]).toBe("b/4");
  });

  it("later columns set stave.clef without addClef glyph (source contract)", () => {
    const source = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowScoreEventRenderer.ts"),
      "utf8"
    );
    expect(source).toContain("Keep stave.clef for note/rest Y metrics");
    expect(source).toContain("(stave as unknown as { clef: string }).clef = vfClef");
  });
});
