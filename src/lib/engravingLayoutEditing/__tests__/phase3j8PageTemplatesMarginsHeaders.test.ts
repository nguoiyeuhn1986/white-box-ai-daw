/**
 * Phase 3J.8 — Page templates, margins, headers, and footers.
 * No PDF export. No Phase 3J.9. No React UI. No DOM/SVG persistence.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import {
  ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
  DEFAULT_PAGE_MARGINS_MM,
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  REMOVE_HEADER_FOOTER_TEMPLATE_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  SET_PAGE_MARGINS_V1,
  SET_PAGE_ORIENTATION_V1,
  SET_PAGE_SIZE_V1,
  SET_PAGE_TEMPLATE_V1,
  assertNoEvaluatedPageNumbersPersisted,
  createPageTemplateDirectiveRegistry,
  recalculatePageCountFromPageTemplate,
  resolveContentAreaMm,
  resolveContinuousWidthPolicyMm,
  resolveHeaderFooterText,
  resolvePageDimensionsMm,
  resolvePageTemplateForProfile,
  type LayoutProfile,
  type PageMargins,
  type PageTemplate,
} from "@/lib/engravingLayoutEditing";
import {
  asInstrumentId,
  asLayoutProfileId,
  asPageTemplateId,
} from "@/types/orchestralScore";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const PT_A = asPageTemplateId("pt-a");
const PT_B = asPageTemplateId("pt-b");
const INST_FL = asInstrumentId("inst-fl");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function standardMargins(
  overrides?: Partial<PageMargins>
): PageMargins {
  return { ...DEFAULT_PAGE_MARGINS_MM, ...overrides };
}

function profiles(): LayoutProfile[] {
  return [
    {
      id: PROFILE_FS,
      kind: "fullScore",
      name: "Full Score",
      target: { type: "fullScore" },
      enabled: true,
    },
    {
      id: PROFILE_PART,
      kind: "part",
      name: "Flute Part",
      target: { type: "part", projectInstrumentId: INST_FL },
      enabled: true,
    },
  ];
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    layoutProfiles: profiles(),
    engravingDirectives: [],
    pageTemplates: [],
    ...overrides,
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type: string;
  payload: unknown;
  adapter: EditHistoryAdapter;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "j8",
    start: Number(revision) * 100 + 1,
  });
  return executeEditTransactionWithHistory({
    currentState: input.state,
    transaction: createEditTransaction({
      id: idFactory.nextTransactionId(),
      commands: [
        createEditCommandEnvelope({
          id: idFactory.nextCommandId(),
          type: input.type,
          version: ENGRAVING_COMMAND_VERSION,
          source: "system",
          payload: input.payload,
          expectedRevision: revision,
        }),
      ],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: revision,
      readOnly: false,
      idFactory,
    }),
    registry: createPageTemplateDirectiveRegistry(),
    historyAdapter: input.adapter,
  });
}

function createTemplate(
  adapter: EditHistoryAdapter,
  state: CommandBusHistoryState,
  payload: Record<string, unknown>
) {
  return runCommand({
    state,
    type: SET_PAGE_TEMPLATE_V1,
    payload: {
      pageTemplateId: PT_A,
      name: "Score",
      pageSize: "A4",
      orientation: "portrait",
      margins: standardMargins(),
      mirrorMargins: false,
      ...payload,
    },
    adapter,
  });
}

function templateOf(state: CommandBusHistoryState, id = PT_A): PageTemplate {
  return state.pageTemplates!.find((t) => String(t.id) === String(id))!;
}

describe("Phase 3J.8 — page templates, margins, headers, footers", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. A4 portrait", () => {
    const result = createTemplate(adapter, makeState(), {
      pageSize: "A4",
      orientation: "portrait",
    });
    expect(result.status).toBe("applied");
    const dims = resolvePageDimensionsMm("A4", "portrait");
    expect(dims).toEqual({ widthMm: 210, heightMm: 297 });
    expect(templateOf(result.state).pageSize).toBe("A4");
  });

  it("2. Letter portrait", () => {
    const result = createTemplate(adapter, makeState(), {
      pageSize: "Letter",
      orientation: "portrait",
    });
    expect(result.status).toBe("applied");
    const dims = resolvePageDimensionsMm("Letter", "portrait");
    expect(dims).toEqual({ widthMm: 215.9, heightMm: 279.4 });
  });

  it("3. A3 landscape", () => {
    const result = createTemplate(adapter, makeState(), {
      pageSize: "A3",
      orientation: "landscape",
    });
    expect(result.status).toBe("applied");
    const dims = resolvePageDimensionsMm("A3", "landscape");
    expect(dims).toEqual({ widthMm: 420, heightMm: 297 });
  });

  it("4. Custom size", () => {
    const result = createTemplate(adapter, makeState(), {
      pageSize: { type: "custom", widthMm: 200, heightMm: 250 },
      orientation: "portrait",
    });
    expect(result.status).toBe("applied");
    const dims = resolvePageDimensionsMm(
      { type: "custom", widthMm: 200, heightMm: 250 },
      "portrait"
    );
    expect(dims).toEqual({ widthMm: 200, heightMm: 250 });
  });

  it("5. Invalid size rejection", () => {
    const result = createTemplate(adapter, makeState(), {
      pageSize: { type: "custom", widthMm: -10, heightMm: 100 },
    });
    expect(result.status).toBe("rejected");
    expect(
      (result.diagnostics ?? []).some(
        (d) => d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_SIZE_INVALID
      )
    ).toBe(true);
  });

  it("6. Standard margins", () => {
    const result = createTemplate(adapter, makeState(), {
      margins: standardMargins(),
    });
    const area = resolveContentAreaMm({
      pageSize: "A4",
      orientation: "portrait",
      margins: templateOf(result.state).margins,
    });
    expect("error" in area).toBe(false);
    if ("error" in area) return;
    expect(area.widthMm).toBeCloseTo(210 - 30, 5);
    expect(area.heightMm).toBeCloseTo(297 - 30, 5);
  });

  it("7. Mirrored margins", () => {
    const result = createTemplate(adapter, makeState(), {
      margins: standardMargins({ leftMm: 20, rightMm: 10 }),
      mirrorMargins: true,
    });
    expect(result.status).toBe("applied");
    const odd = resolveContentAreaMm({
      pageSize: "A4",
      orientation: "portrait",
      margins: templateOf(result.state).margins,
      mirrorMargins: true,
      pageSide: "odd",
    });
    const even = resolveContentAreaMm({
      pageSize: "A4",
      orientation: "portrait",
      margins: templateOf(result.state).margins,
      mirrorMargins: true,
      pageSide: "even",
    });
    expect("error" in odd).toBe(false);
    expect("error" in even).toBe(false);
    if ("error" in odd || "error" in even) return;
    expect(odd.leftMm).toBe(20);
    expect(even.leftMm).toBe(10);
  });

  it("8. Binding margin", () => {
    const result = createTemplate(adapter, makeState(), {
      margins: standardMargins({ bindingMm: 5 }),
    });
    expect(result.status).toBe("applied");
    const odd = resolveContentAreaMm({
      pageSize: "A4",
      orientation: "portrait",
      margins: templateOf(result.state).margins,
      pageSide: "odd",
    });
    expect("error" in odd).toBe(false);
    if ("error" in odd) return;
    expect(odd.leftMm).toBe(20);
  });

  it("9. Negative margin rejection", () => {
    const result = createTemplate(adapter, makeState(), {
      margins: standardMargins({ topMm: -1 }),
    });
    expect(result.status).toBe("rejected");
    expect(
      (result.diagnostics ?? []).some(
        (d) =>
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_MARGINS_INVALID
      )
    ).toBe(true);
  });

  it("10. Non-positive content area rejection", () => {
    const result = createTemplate(adapter, makeState(), {
      margins: {
        topMm: 150,
        bottomMm: 150,
        leftMm: 110,
        rightMm: 110,
      },
    });
    expect(result.status).toBe("rejected");
    expect(
      (result.diagnostics ?? []).some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_CONTENT_AREA_NON_POSITIVE
      )
    ).toBe(true);
  });

  it("11. Header token resolution", () => {
    const created = createTemplate(adapter, makeState(), {});
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [
          {
            area: "rightPageHeader",
            text: "{{scoreTitle}} — {{composer}}",
            alignment: "center",
          },
        ],
      },
      adapter,
    });
    expect(hf.status).toBe("applied");
    const resolved = resolveHeaderFooterText({
      text: "{{scoreTitle}} — {{composer}}",
      context: { scoreTitle: "Symphony", composer: "Anon" },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("Symphony — Anon");
  });

  it("12. Footer page-number token", () => {
    const resolved = resolveHeaderFooterText({
      text: "p. {{pageNumber}}",
      context: { pageNumber: 3 },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("p. 3");
  });

  it("13. Page-count derived token", () => {
    const resolved = resolveHeaderFooterText({
      text: "{{pageNumber}} / {{pageCount}}",
      context: { pageNumber: 2, pageCount: 8 },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("2 / 8");
  });

  it("14. Part-name token", () => {
    const resolved = resolveHeaderFooterText({
      text: "{{partName}}",
      context: { partName: "Flute 1" },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("Flute 1");
  });

  it("15. Instrument-name token", () => {
    const resolved = resolveHeaderFooterText({
      text: "{{instrumentName}}",
      context: { instrumentName: "Flute" },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("Flute");
  });

  it("16. Unknown-token rejection", () => {
    const created = createTemplate(adapter, makeState(), {});
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [
          {
            area: "firstPageFooter",
            text: "{{notARealToken}}",
          },
        ],
      },
      adapter,
    });
    expect(hf.status).toBe("rejected");
    expect(
      (hf.diagnostics ?? []).some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_TOKEN_UNKNOWN
      )
    ).toBe(true);
  });

  it("17. HTML/script rejection", () => {
    const created = createTemplate(adapter, makeState(), {});
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [
          {
            area: "leftPageFooter",
            text: "<script>alert(1)</script>{{scoreTitle}}",
          },
        ],
      },
      adapter,
    });
    expect(hf.status).toBe("rejected");
    expect(
      (hf.diagnostics ?? []).some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_UNSAFE_TEXT
      )
    ).toBe(true);
  });

  it("18. Stable template ID on update", () => {
    const created = createTemplate(adapter, makeState(), { name: "v1" });
    const id = templateOf(created.state).id;
    const updated = runCommand({
      state: created.state,
      type: SET_PAGE_SIZE_V1,
      payload: { pageTemplateId: PT_A, pageSize: "Letter" },
      adapter,
    });
    expect(updated.status).toBe("applied");
    expect(templateOf(updated.state).id).toBe(id);
    expect(templateOf(updated.state).pageSize).toBe("Letter");

    const oriented = runCommand({
      state: updated.state,
      type: SET_PAGE_ORIENTATION_V1,
      payload: { pageTemplateId: PT_A, orientation: "landscape" },
      adapter,
    });
    expect(templateOf(oriented.state).id).toBe(id);
    expect(templateOf(oriented.state).orientation).toBe("landscape");
  });

  it("19. Full Score template assignment", () => {
    const created = createTemplate(adapter, makeState(), {});
    const assigned = runCommand({
      state: created.state,
      type: ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
      payload: { layoutProfileId: PROFILE_FS, pageTemplateId: PT_A },
      adapter,
    });
    expect(assigned.status).toBe("applied");
    const resolved = resolvePageTemplateForProfile({
      pageTemplates: assigned.state.pageTemplates,
      layoutProfiles: assigned.state.layoutProfiles,
      layoutProfileId: PROFILE_FS,
    });
    expect(resolved?.id).toBe(PT_A);
  });

  it("20. Part-profile template assignment", () => {
    const created = createTemplate(adapter, makeState(), {
      pageTemplateId: PT_B,
      name: "Part",
      margins: standardMargins({ leftMm: 12 }),
    });
    const assigned = runCommand({
      state: created.state,
      type: ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
      payload: { layoutProfileId: PROFILE_PART, pageTemplateId: PT_B },
      adapter,
    });
    const part = resolvePageTemplateForProfile({
      pageTemplates: assigned.state.pageTemplates,
      layoutProfiles: assigned.state.layoutProfiles,
      layoutProfileId: PROFILE_PART,
    });
    const full = resolvePageTemplateForProfile({
      pageTemplates: assigned.state.pageTemplates,
      layoutProfiles: assigned.state.layoutProfiles,
      layoutProfileId: PROFILE_FS,
    });
    expect(part?.id).toBe(PT_B);
    expect(full).toBeNull();
    expect(JSON.stringify(part)).not.toMatch(/"tracks"/);
    expect(JSON.stringify(part)).not.toMatch(/"scoreEvents"/);
  });

  it("21. Page count recalculation", () => {
    const created = createTemplate(adapter, makeState(), {});
    const t = templateOf(created.state);
    const tall = recalculatePageCountFromPageTemplate({
      template: t,
      systemHeightsMm: [80, 80, 80, 80],
      betweenSystemGapsMm: [10, 10, 10],
    });
    const short = recalculatePageCountFromPageTemplate({
      template: t,
      systemHeightsMm: [20, 20],
      betweenSystemGapsMm: [5],
    });
    expect(tall.pageCount).toBeGreaterThanOrEqual(short.pageCount);
    expect(tall.pageCount).toBeGreaterThan(1);
  });

  it("22. Continuous mode consistency", () => {
    const created = createTemplate(adapter, makeState(), {});
    const t = templateOf(created.state);
    const continuous = resolveContinuousWidthPolicyMm({ template: t });
    const pageArea = resolveContentAreaMm({
      pageSize: t.pageSize,
      orientation: t.orientation,
      margins: t.margins,
      pageSide: "odd",
    });
    expect("error" in continuous).toBe(false);
    expect("error" in pageArea).toBe(false);
    if ("error" in continuous || "error" in pageArea) return;
    expect(continuous.contentWidthMm).toBe(pageArea.widthMm);
  });

  it("23. One history/revision", () => {
    const before = makeState();
    const result = createTemplate(adapter, before, {});
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
  });

  it("24. Undo/Redo exact IDs", () => {
    const applied = createTemplate(adapter, makeState(), {});
    expect(applied.status).toBe("applied");
    const id = templateOf(applied.state).id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.pageTemplates ?? []).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(templateOf(redone.state).id).toBe(id);
  });

  it("25. Save/load", () => {
    const created = createTemplate(adapter, makeState(), {});
    const margins = runCommand({
      state: created.state,
      type: SET_PAGE_MARGINS_V1,
      payload: {
        pageTemplateId: PT_A,
        margins: standardMargins({ bindingMm: 3 }),
        mirrorMargins: true,
      },
      adapter,
    });
    const hf = runCommand({
      state: margins.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [
          {
            area: "rightPageFooter",
            text: "{{pageNumber}}",
            alignment: "right",
          },
        ],
      },
      adapter,
    });
    const assigned = runCommand({
      state: hf.state,
      type: ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
      payload: { layoutProfileId: PROFILE_FS, pageTemplateId: PT_A },
      adapter,
    });
    const snapshot = {
      pageTemplates: assigned.state.pageTemplates,
      layoutProfiles: assigned.state.layoutProfiles,
      engravingDirectives: assigned.state.engravingDirectives,
    };
    const roundTrip = JSON.parse(JSON.stringify(snapshot));
    const reloaded = makeState({
      pageTemplates: roundTrip.pageTemplates,
      layoutProfiles: roundTrip.layoutProfiles,
      engravingDirectives: roundTrip.engravingDirectives,
    });
    expect(templateOf(reloaded).margins.bindingMm).toBe(3);
    expect(templateOf(reloaded).mirrorMargins).toBe(true);
    expect(templateOf(reloaded).headerFooterSlots?.[0]?.text).toBe(
      "{{pageNumber}}"
    );
  });

  it("26. No PDF/export implementation", () => {
    for (const path of readModuleSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/\bgeneratePdf\b/i);
      expect(src).not.toMatch(/\bPDFDocument\b/);
      expect(src).not.toMatch(/\bprintDriver\b/i);
      expect(src).not.toMatch(/\bexportPdf\b/i);
    }
  });

  it("27. No evaluated page numbers persisted", () => {
    const created = createTemplate(adapter, makeState(), {});
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [
          {
            area: "leftPageFooter",
            text: "{{pageNumber}} / {{pageCount}}",
          },
        ],
      },
      adapter,
    });
    const t = templateOf(hf.state);
    expect(assertNoEvaluatedPageNumbersPersisted(t)).toBe(true);
    const json = JSON.stringify(t);
    expect(json).not.toMatch(/"evaluatedPageNumber"/);
    expect(json).not.toMatch(/"renderedPageNumber"/);
    // Token placeholders remain; numeric evaluation is resolve-time only.
    expect(json).toContain("{{pageNumber}}");
    resolveHeaderFooterText({
      text: "{{pageNumber}}",
      context: { pageNumber: 9 },
    });
    expect(JSON.stringify(templateOf(hf.state))).toContain("{{pageNumber}}");
  });

  it("28. No DOM/SVG persisted", () => {
    for (const path of readModuleSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/\b(zustand|useMusicStore)\b/);
      expect(src).not.toMatch(/\b(vexflow|VexFlow)\b/);
      expect(src).not.toMatch(/\bdocument\.(getElementById|querySelector)\b/);
    }
    const created = createTemplate(adapter, makeState(), {});
    const json = JSON.stringify(created.state.pageTemplates);
    expect(json).not.toMatch(/"svg"/i);
    expect(json).not.toMatch(/"pixelX"/);
    expect(json).not.toMatch(/"domNode"/);

    const removed = runCommand({
      state: created.state,
      type: REMOVE_HEADER_FOOTER_TEMPLATE_V1,
      payload: { pageTemplateId: PT_A },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(templateOf(removed.state).headerFooterSlots ?? []).toHaveLength(0);
  });
});
