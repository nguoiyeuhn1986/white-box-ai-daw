/**
 * Phase 3J.8 — Page templates, margins, header/footer token resolution.
 * Millimeters only. No PDF objects, pixels, DOM, or SVG persistence.
 */

import type { PageTemplateId, LayoutProfileId } from "@/types/orchestralScore";
import type {
  FirstPageLayoutPolicy,
  HeaderFooterArea,
  HeaderFooterSlot,
  LayoutProfile,
  PageMargins,
  PageOrientation,
  PageSize,
  PageTemplate,
  StandardPageSizeName,
} from "./types";

/** ISO / ANSI portrait dimensions in millimeters. */
export const STANDARD_PAGE_SIZES_MM: Readonly<
  Record<StandardPageSizeName, { widthMm: number; heightMm: number }>
> = Object.freeze({
  A4: Object.freeze({ widthMm: 210, heightMm: 297 }),
  Letter: Object.freeze({ widthMm: 215.9, heightMm: 279.4 }),
  Legal: Object.freeze({ widthMm: 215.9, heightMm: 355.6 }),
  A3: Object.freeze({ widthMm: 297, heightMm: 420 }),
});

export const APPROVED_HEADER_FOOTER_TOKENS = Object.freeze([
  "scoreTitle",
  "subtitle",
  "composer",
  "arranger",
  "lyricist",
  "projectName",
  "partName",
  "instrumentName",
  "pageNumber",
  "pageCount",
  "copyright",
  "currentDate",
] as const);

export type ApprovedHeaderFooterToken =
  (typeof APPROVED_HEADER_FOOTER_TOKENS)[number];

/** Conservative per-slot text length (characters). */
export const HEADER_FOOTER_TEXT_MAX_LENGTH = 500;

export const DEFAULT_PAGE_MARGINS_MM: PageMargins = Object.freeze({
  topMm: 15,
  rightMm: 15,
  bottomMm: 15,
  leftMm: 15,
  bindingMm: 0,
});

export type PageDimensionMm = {
  widthMm: number;
  heightMm: number;
};

export type ContentAreaMm = {
  widthMm: number;
  heightMm: number;
  /** Effective left margin including binding for the given page side. */
  leftMm: number;
  rightMm: number;
  topMm: number;
  bottomMm: number;
};

export type HeaderFooterTokenContext = {
  scoreTitle?: string;
  subtitle?: string;
  composer?: string;
  arranger?: string;
  lyricist?: string;
  projectName?: string;
  partName?: string;
  instrumentName?: string;
  /** Derived at resolve/render time — never persisted. */
  pageNumber?: number;
  /** Derived at resolve/render time — never persisted. */
  pageCount?: number;
  copyright?: string;
  /** Evaluated only at render/export time. */
  currentDate?: string;
  customMetadata?: Readonly<Record<string, string>>;
};

const TOKEN_RE = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;
const UNSAFE_TEXT_RE =
  /<\s*\/?\s*(script|style|iframe|object|embed|svg|img|link|meta)\b|<\/?\s*[a-zA-Z]|javascript\s*:|on\w+\s*=|url\s*\(|file:\/\/|[A-Za-z]:\\|\.\.\/|\\x[0-9a-fA-F]{2}/i;

export function isStandardPageSizeName(
  value: unknown
): value is StandardPageSizeName {
  return (
    value === "A4" ||
    value === "Letter" ||
    value === "Legal" ||
    value === "A3"
  );
}

export function resolvePageDimensionsMm(
  pageSize: PageSize,
  orientation: PageOrientation
): PageDimensionMm | { error: string } {
  let widthMm: number;
  let heightMm: number;
  if (typeof pageSize === "string") {
    if (!isStandardPageSizeName(pageSize)) {
      return { error: `Unknown standard page size: ${pageSize}` };
    }
    const std = STANDARD_PAGE_SIZES_MM[pageSize];
    widthMm = std.widthMm;
    heightMm = std.heightMm;
  } else if (
    pageSize &&
    typeof pageSize === "object" &&
    pageSize.type === "custom"
  ) {
    if (
      !Number.isFinite(pageSize.widthMm) ||
      !Number.isFinite(pageSize.heightMm) ||
      pageSize.widthMm <= 0 ||
      pageSize.heightMm <= 0
    ) {
      return { error: "Custom page size dimensions must be positive finite mm" };
    }
    widthMm = pageSize.widthMm;
    heightMm = pageSize.heightMm;
  } else {
    return { error: "Invalid page size" };
  }

  if (orientation === "landscape") {
    return { widthMm: heightMm, heightMm: widthMm };
  }
  if (orientation === "portrait") {
    return { widthMm, heightMm };
  }
  return { error: "Invalid orientation" };
}

export function validatePageMargins(
  margins: PageMargins
): string | null {
  const keys: (keyof PageMargins)[] = [
    "topMm",
    "rightMm",
    "bottomMm",
    "leftMm",
  ];
  for (const key of keys) {
    const v = margins[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      return `Margin ${key} must be a non-negative finite number`;
    }
  }
  if (
    margins.bindingMm !== undefined &&
    (typeof margins.bindingMm !== "number" ||
      !Number.isFinite(margins.bindingMm) ||
      margins.bindingMm < 0)
  ) {
    return "bindingMm must be a non-negative finite number";
  }
  return null;
}

/**
 * Compute printable content area. Rejects non-positive results.
 * `pageSide`: odd (right-hand / recto) vs even (left-hand / verso) for mirrored margins.
 */
export function resolveContentAreaMm(input: {
  pageSize: PageSize;
  orientation: PageOrientation;
  margins: PageMargins;
  mirrorMargins?: boolean;
  pageSide?: "odd" | "even";
  firstPagePolicy?: FirstPageLayoutPolicy;
  isFirstPage?: boolean;
}): ContentAreaMm | { error: string } {
  const dims = resolvePageDimensionsMm(input.pageSize, input.orientation);
  if ("error" in dims) return dims;

  let margins = input.margins;
  if (
    input.isFirstPage &&
    input.firstPagePolicy?.firstPageMargins
  ) {
    margins = input.firstPagePolicy.firstPageMargins;
  }

  const marginErr = validatePageMargins(margins);
  if (marginErr) return { error: marginErr };

  const binding = margins.bindingMm ?? 0;
  let left = margins.leftMm;
  let right = margins.rightMm;
  if (input.mirrorMargins && input.pageSide === "even") {
    left = margins.rightMm;
    right = margins.leftMm;
  }
  // Binding adds to the spine (inner) side.
  if (input.pageSide === "even") {
    right += binding;
  } else {
    left += binding;
  }

  const top = margins.topMm;
  const bottom = margins.bottomMm;
  const widthMm = dims.widthMm - left - right;
  const heightMm = dims.heightMm - top - bottom;
  if (widthMm <= 0 || heightMm <= 0) {
    return { error: "Content area must remain positive" };
  }
  return { widthMm, heightMm, leftMm: left, rightMm: right, topMm: top, bottomMm: bottom };
}

export function extractTemplateTokens(text: string): string[] {
  const found: string[] = [];
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    found.push(match[1]!);
  }
  return found;
}

export function isApprovedToken(token: string): boolean {
  if (
    (APPROVED_HEADER_FOOTER_TOKENS as readonly string[]).includes(token)
  ) {
    return true;
  }
  // customMetadataKey: custom.<safeKey>
  if (/^custom\.[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(token)) {
    return true;
  }
  return false;
}

export function validateHeaderFooterTextSafety(
  text: string
): { ok: true } | { ok: false; reason: string } {
  if (typeof text !== "string") {
    return { ok: false, reason: "Header/footer text must be a string" };
  }
  if (text.length > HEADER_FOOTER_TEXT_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Header/footer text exceeds ${HEADER_FOOTER_TEXT_MAX_LENGTH} characters`,
    };
  }
  if (UNSAFE_TEXT_RE.test(text)) {
    return {
      ok: false,
      reason: "Header/footer text contains forbidden markup, script, or path content",
    };
  }
  return { ok: true };
}

export function validateHeaderFooterSlots(
  slots: readonly HeaderFooterSlot[],
  unknownTokenPolicy: "reject" | "placeholder" = "reject"
): { ok: true } | { ok: false; reason: string; code: "unsafe" | "token" | "invalid" } {
  const areas = new Set<string>();
  for (const slot of slots) {
    if (
      slot.area !== "firstPageHeader" &&
      slot.area !== "leftPageHeader" &&
      slot.area !== "rightPageHeader" &&
      slot.area !== "firstPageFooter" &&
      slot.area !== "leftPageFooter" &&
      slot.area !== "rightPageFooter"
    ) {
      return { ok: false, reason: "Invalid header/footer area", code: "invalid" };
    }
    if (areas.has(slot.area)) {
      return {
        ok: false,
        reason: `Duplicate header/footer area: ${slot.area}`,
        code: "invalid",
      };
    }
    areas.add(slot.area);
    const safety = validateHeaderFooterTextSafety(slot.text);
    if (!safety.ok) {
      return { ok: false, reason: safety.reason, code: "unsafe" };
    }
    if (unknownTokenPolicy === "reject") {
      for (const token of extractTemplateTokens(slot.text)) {
        if (!isApprovedToken(token)) {
          return {
            ok: false,
            reason: `Unknown header/footer token: ${token}`,
            code: "token",
          };
        }
      }
    }
    if (
      slot.alignment !== undefined &&
      slot.alignment !== "left" &&
      slot.alignment !== "center" &&
      slot.alignment !== "right"
    ) {
      return { ok: false, reason: "Invalid alignment token", code: "invalid" };
    }
    if (
      slot.styleToken !== undefined &&
      slot.styleToken !== "default" &&
      slot.styleToken !== "italic" &&
      slot.styleToken !== "roman" &&
      slot.styleToken !== "bold"
    ) {
      return { ok: false, reason: "Invalid style token", code: "invalid" };
    }
  }
  return { ok: true };
}

/**
 * Resolve template text at render/export time.
 * Never writes evaluated pageNumber/pageCount back onto the template.
 */
export function resolveHeaderFooterText(input: {
  text: string;
  context: HeaderFooterTokenContext;
  unknownTokenPolicy?: "reject" | "placeholder";
}):
  | { ok: true; text: string }
  | { ok: false; reason: string } {
  const safety = validateHeaderFooterTextSafety(input.text);
  if (!safety.ok) return safety;
  const policy = input.unknownTokenPolicy ?? "reject";
  const ctx = input.context;
  let failed: string | null = null;

  const resolved = input.text.replace(TOKEN_RE, (_full, raw: string) => {
    if (failed) return "";
    if (raw.startsWith("custom.")) {
      const key = raw.slice("custom.".length);
      if (!/^custom\.[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(`custom.${key}`)) {
        if (policy === "placeholder") return `{{${raw}}}`;
        failed = raw;
        return "";
      }
      const value = ctx.customMetadata?.[key];
      if (value === undefined) {
        if (policy === "placeholder") return `{{${raw}}}`;
        failed = raw;
        return "";
      }
      return value;
    }
    if (!isApprovedToken(raw)) {
      if (policy === "placeholder") return `{{${raw}}}`;
      failed = raw;
      return "";
    }
    const key = raw as ApprovedHeaderFooterToken;
    switch (key) {
      case "scoreTitle":
        return ctx.scoreTitle ?? "";
      case "subtitle":
        return ctx.subtitle ?? "";
      case "composer":
        return ctx.composer ?? "";
      case "arranger":
        return ctx.arranger ?? "";
      case "lyricist":
        return ctx.lyricist ?? "";
      case "projectName":
        return ctx.projectName ?? "";
      case "partName":
        return ctx.partName ?? "";
      case "instrumentName":
        return ctx.instrumentName ?? "";
      case "pageNumber":
        return ctx.pageNumber !== undefined ? String(ctx.pageNumber) : "";
      case "pageCount":
        return ctx.pageCount !== undefined ? String(ctx.pageCount) : "";
      case "copyright":
        return ctx.copyright ?? "";
      case "currentDate":
        return ctx.currentDate ?? "";
      default:
        if (policy === "placeholder") return `{{${raw}}}`;
        failed = raw;
        return "";
    }
  });

  if (failed) {
    return { ok: false, reason: `Unknown header/footer token: ${failed}` };
  }
  return { ok: true, text: resolved };
}

export function resolvePageTemplateById(input: {
  pageTemplates: readonly PageTemplate[] | undefined;
  pageTemplateId: PageTemplateId;
}): PageTemplate | null {
  return (
    (input.pageTemplates ?? []).find(
      (t) => String(t.id) === String(input.pageTemplateId)
    ) ?? null
  );
}

export function resolvePageTemplateForProfile(input: {
  pageTemplates: readonly PageTemplate[] | undefined;
  layoutProfiles: readonly LayoutProfile[] | undefined;
  layoutProfileId: LayoutProfileId;
}): PageTemplate | null {
  const profile = (input.layoutProfiles ?? []).find(
    (p) => String(p.id) === String(input.layoutProfileId)
  );
  if (!profile?.pageTemplateId) return null;
  return resolvePageTemplateById({
    pageTemplates: input.pageTemplates,
    pageTemplateId: profile.pageTemplateId,
  });
}

/**
 * Continuous mode ignores physical page division but may use content width.
 * Returns width policy only — never invents page objects.
 */
export function resolveContinuousWidthPolicyMm(input: {
  template: PageTemplate;
}): { contentWidthMm: number } | { error: string } {
  const area = resolveContentAreaMm({
    pageSize: input.template.pageSize,
    orientation: input.template.orientation,
    margins: input.template.margins,
    mirrorMargins: input.template.mirrorMargins,
    pageSide: "odd",
  });
  if ("error" in area) return area;
  return { contentWidthMm: area.widthMm };
}

/**
 * Derive page count from usable content height (mm) and system heights (mm).
 * Pure — does not persist evaluated page numbers onto templates.
 */
export function recalculatePageCountFromPageTemplate(input: {
  template: PageTemplate;
  systemHeightsMm: readonly number[];
  betweenSystemGapsMm?: readonly number[];
}): { pageCount: number; systemsPerPage: number[] } {
  const area = resolveContentAreaMm({
    pageSize: input.template.pageSize,
    orientation: input.template.orientation,
    margins: input.template.margins,
    mirrorMargins: input.template.mirrorMargins,
    pageSide: "odd",
    firstPagePolicy: input.template.firstPagePolicy,
    isFirstPage: true,
  });
  const usable =
    "error" in area
      ? 0
      : area.heightMm -
        (input.template.firstPagePolicy?.firstSystemOffsetMm ?? 0);

  const pages: number[] = [];
  let pageUsed = 0;
  let onPage = 0;
  for (let i = 0; i < input.systemHeightsMm.length; i++) {
    const height = input.systemHeightsMm[i]!;
    const gapBefore =
      onPage === 0 ? 0 : (input.betweenSystemGapsMm?.[i - 1] ?? 0);
    const needed = gapBefore + height;
    if (onPage > 0 && pageUsed + needed > usable) {
      pages.push(onPage);
      pageUsed = height;
      onPage = 1;
    } else {
      pageUsed += needed;
      onPage += 1;
    }
  }
  if (onPage > 0) pages.push(onPage);
  return {
    pageCount: Math.max(
      pages.length,
      input.systemHeightsMm.length > 0 ? 1 : 0
    ),
    systemsPerPage: pages,
  };
}

export function assertNoEvaluatedPageNumbersPersisted(
  template: PageTemplate
): boolean {
  const json = JSON.stringify(template);
  // Evaluated numeric page fields must not appear as persisted template data.
  if (/"evaluatedPageNumber"\s*:/.test(json)) return false;
  if (/"evaluatedPageCount"\s*:/.test(json)) return false;
  if (/"renderedPageNumber"\s*:/.test(json)) return false;
  return true;
}

export function selectHeaderFooterSlot(
  slots: readonly HeaderFooterSlot[] | undefined,
  area: HeaderFooterArea
): HeaderFooterSlot | null {
  return slots?.find((s) => s.area === area) ?? null;
}

export function defaultPageTemplate(input: {
  id: PageTemplateId;
  name?: string;
}): PageTemplate {
  return {
    id: input.id,
    name: input.name ?? "Default",
    pageSize: "A4",
    orientation: "portrait",
    margins: { ...DEFAULT_PAGE_MARGINS_MM },
    mirrorMargins: false,
    headerFooterSlots: [],
    unknownTokenPolicy: "reject",
  };
}
