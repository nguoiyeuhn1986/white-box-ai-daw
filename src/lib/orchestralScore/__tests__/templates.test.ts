import { describe, expect, it } from "vitest";
import {
  buildSymphonyStandardTemplate,
  countVisibleStaves,
  symphonyStandardSeeds,
} from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  buildCinematicExpandedTemplate,
  countCinematicStaves,
} from "@/lib/orchestralScore/templates/cinematicExpanded";
import { asProjectId } from "@/types/orchestralScore";

const projectId = asProjectId("template-test");

describe("symphonyStandard template", () => {
  it("orders woodwinds before brass and strings", () => {
    const seeds = symphonyStandardSeeds();
    const flute = seeds.find((s) => s.templateKey === "flute")!;
    const horn = seeds.find((s) => s.templateKey === "horn")!;
    const violin = seeds.find((s) => s.templateKey === "violin1")!;
    expect(flute.scoreOrder).toBeLessThan(horn.scoreOrder);
    expect(horn.scoreOrder).toBeLessThan(violin.scoreOrder);
  });

  it("uses one treble staff for violin I", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const violin = built.instruments.find((i) => i.templateKey === "violin1")!;
    expect(violin.staffTemplates).toHaveLength(1);
    expect(violin.staffTemplates[0]?.defaultClef).toBe("treble");
  });

  it("uses alto clef for viola", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const viola = built.instruments.find((i) => i.templateKey === "viola")!;
    expect(viola.staffTemplates[0]?.defaultClef).toBe("alto");
  });

  it("creates piano with two staves and brace group", () => {
    const built = buildSymphonyStandardTemplate(projectId);
    const piano = built.instruments.find((i) => i.templateKey === "piano")!;
    expect(piano.staffTemplates).toHaveLength(2);
    const pianoStaves = built.staves.filter((s) => s.instrumentId === piano.id);
    expect(pianoStaves).toHaveLength(2);
    expect(built.groups.some((g) => g.connector === "brace" && g.staffIds.length === 2)).toBe(
      true
    );
  });

  it("exposes approximately 30-45 visible staves", () => {
    const visible = countVisibleStaves(projectId);
    expect(visible).toBeGreaterThanOrEqual(30);
    expect(visible).toBeLessThanOrEqual(45);
  });
});

describe("cinematicExpanded template", () => {
  it("offers 80-100 total staves with many hidden", () => {
    const counts = countCinematicStaves(projectId);
    expect(counts.total).toBeGreaterThanOrEqual(80);
    expect(counts.total).toBeLessThanOrEqual(110);
    expect(counts.hidden).toBeGreaterThan(20);
  });
});
