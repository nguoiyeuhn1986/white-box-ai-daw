import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";

describe("resolveLegacyPartStaffLayout", () => {
  it("uses a single treble staff for violins", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "violin1" });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("treble");
    expect(layout.showBrace).toBe(false);
  });

  it("uses an alto staff for viola", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "viola" });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("alto");
  });

  it.each(["cello", "contrabass"])("uses a bass staff for %s", (activeInstrument) => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("bass");
  });

  it.each(["piano", "harp"])("uses a braced grand staff for %s", (activeInstrument) => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument });
    expect(layout.staves).toHaveLength(2);
    expect(layout.staves.map((staff) => staff.clef)).toEqual(["treble", "bass"]);
    expect(layout.showBrace).toBe(true);
  });

  it("honors the string-orchestra document template for violin I", () => {
    const { orchestralDocument } = getOrchestralFixture("string-orchestra");
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "violin1",
      orchestralDocument,
    });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("treble");
    expect(layout.showBrace).toBe(false);
  });

  it("wires Current Part staves through the resolver and gates braces", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/NotationScore.tsx"),
      "utf8"
    );
    expect(source).toContain("resolveLegacyPartStaffLayout");
    expect(source).toContain("partStaffLayout.showBrace");
    expect(source).toContain("layoutScoreVoicesForPart");
    expect(source).not.toContain("const bass = new Stave");
  });
});
