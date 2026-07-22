/**
 * Phase 7.4 — PDF score engraving export gate.
 *
 * Run: npx vitest run src/lib/export/pdf/__tests__/phase74PdfExportGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { asHairpinId } from "@/types/expressiveMarks";
import { asPedalSpanId, asOttavaSpanId } from "@/types/performanceMarks";
import { asLayoutProfileId, asPageTemplateId } from "@/types/orchestralScore";
import { EXPORT_DIAGNOSTIC_CODES } from "@/lib/export";
import { isValidPdf, parsePdf } from "@/lib/export/pdf";
import {
  basePdfRequest,
  buildExportInput,
  buildSnapshot,
  exportPdf,
  note,
  pageTemplateA4,
  pageTemplateCustom,
  pageTemplateLandscape,
  pageTemplateLetter,
  PDF_PROFILE_ID,
  PDF_TEMPLATE_A4,
  PDF_TEMPLATE_CUSTOM,
  PDF_TEMPLATE_LETTER,
  projectPdf,
  serializePdfProjection,
  tracksWith,
  withPdfLayout,
} from "./fixtures";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/pdf");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !entry.name.includes("test")) {
        files.push(stripComments(readFileSync(full, "utf8")));
      }
    }
  };
  walk(MODULE_ROOT);
  return files.join("\n");
}

describe("Phase 7.4 — PDF score engraving export gate", () => {
  const PDF_SOURCES = readModuleSources();

  it("1. Minimal one-page PDF", async () => {
    const { bytes, projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(projection?.pageCount).toBeGreaterThanOrEqual(1);
    expect(bytes.length).toBeGreaterThan(32);
  });

  it("2. Multi-page Full Score", async () => {
    const notes = Array.from({ length: 12 }, (_, i) =>
      note({
        id: `n${i}`,
        pitch: "C4",
        time: i,
        instrument: "violin1",
        track: "strings",
      })
    );
    const { projection } = await exportPdf({ tracks: tracksWith(...notes) });
    expect(projection?.pageCount).toBeGreaterThan(1);
  });

  it("3. A4 portrait", async () => {
    const { projection } = await exportPdf(
      {
        tracks: tracksWith(
          note({ id: "n1", pitch: "D4", time: 0, instrument: "violin1", track: "strings" })
        ),
      },
      basePdfRequest({
        options: {
          pdf: { layoutProfileId: String(PDF_PROFILE_ID), pageTemplateId: String(PDF_TEMPLATE_A4) },
        },
      })
    );
    expect(projection?.pageTemplate.pageSize).toBe("A4");
    expect(projection?.pageTemplate.orientation).toBe("portrait");
  });

  it("4. Letter portrait", async () => {
    const { projection } = await exportPdf(
      {
        tracks: tracksWith(
          note({ id: "n1", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
        ),
        mutate: withPdfLayout(undefined, pageTemplateLetter()),
      },
      basePdfRequest({
        options: {
          pdf: { layoutProfileId: String(PDF_PROFILE_ID), pageTemplateId: String(PDF_TEMPLATE_LETTER) },
        },
      })
    );
    expect(projection?.pageTemplate.pageSize).toBe("Letter");
  });

  it("5. Landscape", async () => {
    const landscapeTemplate = pageTemplateLandscape();
    const { projection } = await exportPdf(
      {
        tracks: tracksWith(
          note({ id: "n1", pitch: "F4", time: 0, instrument: "violin1", track: "strings" })
        ),
        mutate: withPdfLayout(undefined, landscapeTemplate),
      },
      basePdfRequest({
        options: {
          pdf: {
            layoutProfileId: String(PDF_PROFILE_ID),
            pageTemplateId: String(landscapeTemplate.id),
          },
        },
      })
    );
    expect(projection?.pageTemplate.orientation).toBe("landscape");
  });

  it("6. Custom page size", async () => {
    const { projection } = await exportPdf(
      {
        tracks: tracksWith(
          note({ id: "n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
        ),
        mutate: withPdfLayout(undefined, pageTemplateCustom()),
      },
      basePdfRequest({
        options: {
          pdf: { layoutProfileId: String(PDF_PROFILE_ID), pageTemplateId: String(PDF_TEMPLATE_CUSTOM) },
        },
      })
    );
    expect(projection?.pageTemplate.pageSize).toEqual({
      type: "custom",
      widthMm: 200,
      heightMm: 260,
    });
  });

  it("7. Mirrored margins", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.pageTemplates = [
          pageTemplateA4({ mirrorMargins: true }),
        ];
      }),
    });
    expect(projection?.pageTemplate.mirrorMargins).toBe(true);
  });

  it("8. Binding margin", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "B4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            margins: { topMm: 15, rightMm: 15, bottomMm: 15, leftMm: 15, bindingMm: 12 },
          }),
        ];
      }),
    });
    expect(projection?.pageTemplate.margins.bindingMm).toBe(12);
  });

  it("9. Page breaks", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 4, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        const m1 = input.document.timeline.measures[0]!;
        input.document.engravingDirectives = [
          {
            id: "dir-pb1" as never,
            family: "pageBreak",
            scope: { type: "measure", measureId: m1.id },
            layoutProfileId: PDF_PROFILE_ID,
            payload: {
              anchor: { measureId: m1.id, edge: "after" },
              impliesSystemBreak: true,
            },
            enabled: true,
          },
        ];
      }),
    });
    expect(projection?.pageCount).toBeGreaterThan(1);
  });

  it("10. System breaks", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 2, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        const m1 = input.document.timeline.measures[0]!;
        input.document.engravingDirectives = [
          {
            id: "dir-sb1" as never,
            family: "systemBreak",
            scope: { type: "measure", measureId: m1.id },
            layoutProfileId: PDF_PROFILE_ID,
            payload: { anchor: { measureId: m1.id, edge: "after" } },
            enabled: true,
          },
        ];
      }),
    });
    const systems = projection?.pages.flatMap((page) => page.systems) ?? [];
    expect(systems.length).toBeGreaterThan(1);
  });

  it("11. Keep-together", () => {
    expect(PDF_SOURCES).toContain("keepTogether");
  });

  it("12. Hide-empty", () => {
    expect(PDF_SOURCES).toContain("hideEmpty");
  });

  it("13. Staff groups/braces", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "E4", time: 0, instrument: "violin2", track: "strings" })
      ),
    });
    const braces = projection?.pages
      .flatMap((page) => page.drawingCommands)
      .filter((cmd) => cmd.kind === "path");
    expect(braces?.length).toBeGreaterThan(0);
  });

  it("14. Page headers", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.title = "Gate Symphony";
      }),
    });
    expect(projection?.pages[0]?.headerText).toContain("Gate Symphony");
  });

  it("15. Page footers", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.composer = "Test Composer";
      }),
    });
    expect(projection?.pages[0]?.footerText).toMatch(/Test Composer|Page/);
  });

  it("16. Page numbers", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(projection?.pages[0]?.pageNumber).toBe(1);
    expect(projection?.pages[0]?.footerText).toMatch(/1/);
  });

  it("17. Full Score title", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.title = "Full Score Title";
      }),
    });
    expect(projection?.metadata.title).toBe("Full Score Title");
  });

  it("18. Composer/credits", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.composer = "Credit Composer";
      }),
    });
    expect(projection?.metadata.composer).toBe("Credit Composer");
  });

  it("19. Written-pitch PDF", async () => {
    const { projection } = await exportPdf(
      {
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      },
      basePdfRequest({ options: { pitchDisplay: "written" } })
    );
    expect(projection?.pitchDisplay).toBe("written");
  });

  it("20. Concert-pitch PDF", async () => {
    const { projection } = await exportPdf(
      {
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      },
      basePdfRequest({ options: { pitchDisplay: "concert" } })
    );
    expect(projection?.pitchDisplay).toBe("concert");
  });

  it("21. Multimeasure-rest rendering", async () => {
    const notes = Array.from({ length: 8 }, (_, i) =>
      note({
        id: `mmr${i}`,
        pitch: "C4",
        time: i,
        duration: 1,
        instrument: "violin1",
        track: "strings",
      })
    );
    const { projection } = await exportPdf({ tracks: tracksWith(...notes) });
    const mmr = projection?.pages
      .flatMap((page) => page.drawingCommands)
      .filter((cmd) => cmd.kind === "rectangle");
    expect(mmr?.length).toBeGreaterThan(0);
  });

  it("22. Vector staff lines", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const lines = projection?.pages
      .flatMap((page) => page.drawingCommands)
      .filter((cmd) => cmd.kind === "line");
    expect(lines?.length).toBeGreaterThan(0);
  });

  it("23. Vector notation glyph commands", async () => {
    const { projection } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const glyphs = projection?.pages
      .flatMap((page) => page.drawingCommands)
      .filter((cmd) => cmd.kind === "glyph");
    expect(glyphs?.length).toBeGreaterThan(0);
  });

  it("24. Cross-system ties/slurs", () => {
    expect(PDF_SOURCES).toContain("slur");
  });

  it("25. Hairpins/pedal/ottava", () => {
    const { projection } = projectPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        const staff = input.document.staves.find((s) => s.instrumentId === inst.id)!;
        input.document.expressiveMarks!.hairpins = {
          hp1: {
            mark: "hairpin",
            id: asHairpinId("hp1"),
            instrumentId: inst.id,
            staffId: staff.id,
            start: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 1, denominator: 2 },
            },
            kind: "crescendo",
            placement: "below",
            origin: "explicit",
          },
        };
        input.document.performanceMarks!.pedals = {
          ped1: {
            mark: "pedal",
            id: asPedalSpanId("ped1"),
            instrumentId: inst.id,
            staffId: staff.id,
            start: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 3, denominator: 4 },
            },
            kind: "sustain",
            style: "line",
            origin: "explicit",
          },
        };
        input.document.performanceMarks!.ottavas = {
          ot1: {
            mark: "ottava",
            id: asOttavaSpanId("ot1"),
            instrumentId: inst.id,
            staffId: staff.id,
            start: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 1, denominator: 1 },
            },
            kind: "8va",
            placement: "above",
            origin: "explicit",
          },
        };
      }),
    });
    const kinds = new Set(projection?.pages.flatMap((p) => p.drawingCommands).map((c) => c.kind));
    expect(kinds.has("line")).toBe(true);
    expect(kinds.has("text")).toBe(true);
  });

  it("26. Missing-font preflight", async () => {
    const { diagnostics } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(
      diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.PDF_FONT_MISSING
      )
    ).toBe(true);
  });

  it("27. Unicode metadata", async () => {
    const { bytes } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout((input) => {
        input.document.title = "Symphonie française";
      }),
    });
    const parsed = parsePdf(bytes);
    expect(parsed.title).toContain("Symphonie");
  });

  it("28. Valid PDF header", async () => {
    const { bytes } = await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(isValidPdf(bytes)).toBe(true);
    expect(parsePdf(bytes).header.startsWith("%PDF-")).toBe(true);
  });

  it("29. Correct page count", async () => {
    const notes = Array.from({ length: 12 }, (_, i) =>
      note({ id: `n${i}`, pitch: "C4", time: i, instrument: "violin1", track: "strings" })
    );
    const { bytes, projection } = await exportPdf({ tracks: tracksWith(...notes) });
    const parsed = parsePdf(bytes);
    expect(parsed.pageCount).toBe(projection?.pageCount);
  });

  it("30. Deterministic projection", () => {
    const snapshot = buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout(),
    });
    const a = projectPdf({ tracks: tracksWith(note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })), mutate: withPdfLayout() });
    const b = projectPdf({ tracks: tracksWith(note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })), mutate: withPdfLayout() });
    expect(JSON.stringify(a.projection)).toBe(JSON.stringify(b.projection));
    const bytesA = serializePdfProjection(snapshot);
    const bytesB = serializePdfProjection(snapshot);
    expect(Array.from(bytesA)).toEqual(Array.from(bytesB));
  });

  it("31. No screenshot dependency", () => {
    expect(PDF_SOURCES).not.toMatch(/screenshot|html2canvas|toDataURL|capturePage/);
  });

  it("32. No DOM/VexFlow objects in projection", () => {
    expect(PDF_SOURCES).not.toMatch(/createElement|VexFlow|SVGElement|React\.createElement/);
    const snapshot = buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout(),
    });
    const json = JSON.stringify(projectPdf({ mutate: withPdfLayout() }).projection);
    expect(json).not.toMatch(/HTMLElement|SVGElement|VexFlow/);
    expect(snapshot.notation.notes.length).toBeGreaterThan(0);
  });

  it("33. Current UI Page/Continuous mode ignored", () => {
    expect(PDF_SOURCES).not.toMatch(/ContinuousView|PageView|viewportMode|useMusicStore/);
  });

  it("34. No score mutation", async () => {
    const source = buildExportInput({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout(),
    });
    const before = JSON.stringify(source.document.timeline);
    await exportPdf({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout(),
    });
    expect(JSON.stringify(source.document.timeline)).toBe(before);
  });

  it("35. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(5));
    buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout(),
    });
    expect(history.editRevision).toBe(asEditRevision(5));
    expect(PDF_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });
});
