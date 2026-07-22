/**
 * Phase 7.6 — Publication preflight checks.
 */

import { isForceCombineRangeSafe, resolveMultimeasureRestsForProfile } from "@/lib/engravingLayoutEditing/resolveMultimeasureRests";
import {
  resolvePageDimensionsMm,
} from "@/lib/engravingLayoutEditing";
import type { LayoutProfileId } from "@/types/orchestralScore";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { stableExportFingerprint } from "@/lib/export/serialize";
import { mmToPoints } from "@/lib/export/pdf/units";
import type { PdfPageProjection, VectorDrawingCommand } from "@/lib/export/pdf/types";
import { analyzePageTurns } from "./analyzePageTurns";
import { createExportLayoutVariant } from "./exportLayoutVariant";
import type { PreflightLayoutContext } from "./preflightContext";
import { resolveLayoutForPreflight } from "./preflightContext";
import type {
  PublicationPagePreflight,
  PublicationPreflightIssue,
  PublicationPreflightPolicy,
  PublicationRepairSuggestion,
} from "./types";

function makeIssue(input: {
  code: string;
  severity: PublicationPreflightIssue["severity"];
  category: PublicationPreflightIssue["category"];
  message: string;
  entityIds?: readonly string[];
  pageNumber?: number;
}): PublicationPreflightIssue {
  return Object.freeze({
    id: stableExportFingerprint([
      input.code,
      input.category,
      ...(input.entityIds ?? []),
      String(input.pageNumber ?? ""),
    ]),
    code: input.code,
    severity: input.severity,
    category: input.category,
    message: input.message,
    entityIds: Object.freeze([...(input.entityIds ?? [])]),
    pageNumber: input.pageNumber,
  });
}

function commandBounds(cmd: VectorDrawingCommand): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} | null {
  switch (cmd.kind) {
    case "line":
      return {
        minX: Math.min(cmd.x1, cmd.x2),
        maxX: Math.max(cmd.x1, cmd.x2),
        minY: Math.min(cmd.y1, cmd.y2),
        maxY: Math.max(cmd.y1, cmd.y2),
      };
    case "rectangle":
      return {
        minX: cmd.x,
        maxX: cmd.x + cmd.width,
        minY: cmd.y,
        maxY: cmd.y + cmd.height,
      };
    case "text":
      return {
        minX: cmd.x,
        maxX: cmd.x + cmd.fontSize * Math.max(1, cmd.text.length) * 0.5,
        minY: cmd.y - cmd.fontSize,
        maxY: cmd.y,
      };
    case "glyph":
      return {
        minX: cmd.x,
        maxX: cmd.x + cmd.fontSize,
        minY: cmd.y - cmd.fontSize,
        maxY: cmd.y,
      };
    default:
      return null;
  }
}

function notesInMeasures(
  ctx: PreflightLayoutContext,
  measureIds: readonly string[]
): number {
  const measureSet = new Set(measureIds.map(String));
  return ctx.snapshot.notation.notes.filter((note) => {
    const measureId = ctx.snapshot.measures[Math.floor(note.time)]?.id;
    return measureId ? measureSet.has(String(measureId)) : false;
  }).length;
}

function pageBreakMeasuresOnPage(
  ctx: PreflightLayoutContext,
  page: PdfPageProjection,
  pageBreakMeasures: ReadonlySet<string>
): string[] {
  return page.systems.flatMap((system) =>
    system.measureIds.filter((measureId) => pageBreakMeasures.has(String(measureId)))
  );
}

function PDF_PROFILE_FALLBACK(ctx: PreflightLayoutContext): string {
  return String(ctx.snapshot.engravingDirectives.layoutProfiles[0]?.id ?? "profile");
}

function commandWithinPageBounds(
  cmd: VectorDrawingCommand,
  page: PdfPageProjection
): boolean {
  const bounds = commandBounds(cmd);
  if (!bounds) return true;
  return (
    bounds.minX >= -1 &&
    bounds.maxX <= page.widthPoints + 1 &&
    bounds.minY >= -1 &&
    bounds.maxY <= page.heightPoints + 1
  );
}

function commandWithinContentBounds(
  cmd: VectorDrawingCommand,
  left: number,
  right: number,
  top: number,
  bottom: number
): boolean {
  const bounds = commandBounds(cmd);
  if (!bounds) return true;
  return (
    bounds.minX >= left - 1 &&
    bounds.maxX <= right + 1 &&
    bounds.minY >= top - 1 &&
    bounds.maxY <= bottom + 1
  );
}

export function runPreflightChecks(input: {
  ctx: PreflightLayoutContext;
  policy: PublicationPreflightPolicy;
}): {
  issues: PublicationPreflightIssue[];
  pageReports: PublicationPagePreflight[];
  diagnostics: ExportDiagnostic[];
  suggestions: PublicationRepairSuggestion[];
} {
  const issues: PublicationPreflightIssue[] = [];
  const diagnostics: ExportDiagnostic[] = [];
  const suggestions: PublicationRepairSuggestion[] = [];
  const { ctx, policy } = input;
  const layout = resolveLayoutForPreflight({
    snapshot: ctx.snapshot,
    request: ctx.request,
  });
  diagnostics.push(...layout.diagnostics);

  const template = layout.pageTemplate;
  if (template) {
    const dims = resolvePageDimensionsMm(template.pageSize, template.orientation);
    if ("error" in dims) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_GEOMETRY_INVALID,
          severity: "blocking",
          category: "pageGeometry",
          message: dims.error,
          entityIds: [String(template.id)],
        })
      );
    } else {
      const margins = template.margins;
      const bindingMm = margins.bindingMm ?? 0;
      if (
        margins.topMm < 0 ||
        margins.bottomMm < 0 ||
        margins.leftMm < 0 ||
        margins.rightMm < 0 ||
        bindingMm < 0
      ) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_GEOMETRY_INVALID,
            severity: "blocking",
            category: "pageGeometry",
            message: "Page margins must be non-negative",
            entityIds: [String(template.id)],
          })
        );
      }
      const bindingTotal =
        margins.leftMm + margins.rightMm + bindingMm;
      if (bindingTotal >= dims.widthMm - 10) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_GEOMETRY_INVALID,
            severity: "blocking",
            category: "pageGeometry",
            message: "Binding and side margins exceed printable page width",
            entityIds: [String(template.id)],
          })
        );
      }
    }
  }

  const pageReports: PublicationPagePreflight[] = [];
  const pageNumbers = new Set<number>();

  for (const page of ctx.pages) {
    if (pageNumbers.has(page.pageNumber)) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_GEOMETRY_INVALID,
          severity: "blocking",
          category: "pageGeometry",
          message: "Duplicate page number in export layout",
          entityIds: [String(page.pageNumber)],
          pageNumber: page.pageNumber,
        })
      );
    }
    pageNumbers.add(page.pageNumber);

    const measureIds = page.systems.flatMap((system) => [...system.measureIds]);
    const emptyPage = page.systems.length === 0;
    let contentOverflow = false;

    const bottom = ctx.contentBottomPoints(page);
    const top = ctx.contentTopPoints(page);
    const left = ctx.contentLeftPoints(page);
    const right = ctx.contentRightPoints(page);

    const globalSystemsWithNotes = ctx.pages
      .flatMap((page) => page.systems)
      .filter((system) => notesInMeasures(ctx, system.measureIds) > 0);

    for (const system of page.systems) {
      const systemBottom = system.yOffsetPoints + system.heightPoints;
      if (systemBottom > bottom + 1) {
        contentOverflow = true;
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW,
            severity: "blocking",
            category: "systemLayout",
            message: "System extends below printable content area",
            entityIds: [system.systemId],
            pageNumber: page.pageNumber,
          })
        );
      }

      for (const measureId of system.measureIds) {
        if (notesInMeasures(ctx, [measureId]) >= 2) {
          issues.push(
            makeIssue({
              code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
              severity: "warning",
              category: "systemLayout",
              message: "Concurrent note density exceeds single-system capacity",
              entityIds: [system.systemId, String(measureId)],
              pageNumber: page.pageNumber,
            })
          );
        }
      }

      const notatedMeasures = system.measureIds.filter(
        (measureId) => notesInMeasures(ctx, [measureId]) > 0
      );
      if (
        notatedMeasures.length === 1 &&
        (globalSystemsWithNotes.length > 1 ||
          (ctx.snapshot.notation.notes.length > 1 &&
            system.measureIds.length === 1))
      ) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
            severity: "warning",
            category: "systemLayout",
            message: "Isolated one-measure system",
            entityIds: [system.systemId, String(notatedMeasures[0])],
            pageNumber: page.pageNumber,
          })
        );
      }

      const requiredGap = mmToPoints(4);
      const prev = page.systems[page.systems.indexOf(system) - 1];
      if (prev) {
        const gap = system.yOffsetPoints - (prev.yOffsetPoints + prev.heightPoints);
        if (gap < requiredGap) {
          issues.push(
            makeIssue({
              code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
              severity: "warning",
              category: "systemLayout",
              message: "Insufficient vertical spacing between systems",
              entityIds: [prev.systemId, system.systemId],
              pageNumber: page.pageNumber,
            })
          );
        }
      }
    }

    if (emptyPage) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW,
          severity: "warning",
          category: "pageGeometry",
          message: "Empty accidental page detected",
          entityIds: [String(page.pageNumber)],
          pageNumber: page.pageNumber,
        })
      );
    }

    const lastPage = ctx.pages[ctx.pages.length - 1];
    if (
      lastPage &&
      page.pageNumber === lastPage.pageNumber &&
      page.systems.length === 1 &&
      ctx.pages.length > 1 &&
      ctx.snapshot.notation.notes.length > 1
    ) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
          severity: "warning",
          category: "systemLayout",
          message: "Orphan final system on last page",
          entityIds: [page.systems[0]!.systemId],
          pageNumber: page.pageNumber,
        })
      );
    }

    const minStaffHeight = policy.minStaffHeightMm ?? 18;
    const systemHeightMm = page.systems[0]
      ? page.systems[0]!.heightPoints / mmToPoints(1)
      : 0;
    if (
      ctx.surface === "currentPart" &&
      systemHeightMm > 0 &&
      systemHeightMm / Math.max(1, ctx.staffCount) < minStaffHeight
    ) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_STAFF_COLLISION,
          severity: "warning",
          category: "staffLayout",
          message: "Implausibly small staff size for part export",
          entityIds: [String(page.pageNumber)],
          pageNumber: page.pageNumber,
        })
      );
    }

    if (ctx.staffCount > 1 && page.systems.length > 0) {
      const brace = page.drawingCommands.find((cmd) => cmd.kind === "path");
      if (!brace) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_STAFF_COLLISION,
            severity: "warning",
            category: "staffLayout",
            message: "Unresolved brace/bracket span for multi-staff system",
            entityIds: page.systems.map((system) => system.systemId),
            pageNumber: page.pageNumber,
          })
        );
      }
    }

    for (const cmd of page.drawingCommands) {
      if (cmd.kind === "text" && cmd.text.length > 80) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_TEXT_CLIPPED,
            severity: "warning",
            category: "notation",
            message: "Overly long expression text may clip during engraving",
            entityIds: [cmd.text.slice(0, 32)],
            pageNumber: page.pageNumber,
          })
        );
      }
      if (cmd.kind === "text" && !commandWithinPageBounds(cmd, page)) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_TEXT_CLIPPED,
            severity: "warning",
            category: "notation",
            message: "Text extends outside printable content area",
            entityIds: [cmd.text.slice(0, 32)],
            pageNumber: page.pageNumber,
          })
        );
      } else if (
        cmd.kind === "glyph" &&
        !commandWithinContentBounds(cmd, left, right, top, bottom) &&
        !commandWithinPageBounds(cmd, page)
      ) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW,
            severity: "warning",
            category: "notation",
            message: "Glyph collision signal outside printable area",
            entityIds: [cmd.glyphId],
            pageNumber: page.pageNumber,
          })
        );
      }
    }

    pageReports.push(
      Object.freeze({
        pageNumber: page.pageNumber,
        systemCount: page.systems.length,
        measureIds: Object.freeze(measureIds),
        contentOverflow,
        emptyPage,
      })
    );
  }

  if (ctx.projection) {
    for (const font of ctx.projection.fontRequirements) {
      if (font.required && !font.resolved) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_FONT_UNRESOLVED,
            severity: font.fallbackFamily ? "info" : "blocking",
            category: "notation",
            message: `Unresolved font: ${font.fontFamily}`,
            entityIds: [font.fontFamily],
          })
        );
      }
    }
  }

  if (layout.materializedMeasures.length > 0) {
    const pageBreakMeasures = new Set(
      layout.materializedMeasures
        .filter((measure) => measure.pageBreakBefore)
        .map((measure) => String(measure.id))
    );
    const keepTogetherDirs =
      ctx.snapshot.engravingDirectives.engravingDirectives.filter(
        (directive) =>
          directive.enabled &&
          directive.family === "keepMeasuresTogether" &&
          String(directive.layoutProfileId) ===
            String(layout.layoutProfileId ?? PDF_PROFILE_FALLBACK(ctx))
      );
    for (const directive of keepTogetherDirs) {
      const payload = directive.payload as {
        startMeasureId?: string;
        endMeasureId?: string;
      };
      if (!payload.startMeasureId || !payload.endMeasureId) continue;
      const startOrder = ctx.snapshot.measures.findIndex(
        (measure) => String(measure.id) === String(payload.startMeasureId)
      );
      const endOrder = ctx.snapshot.measures.findIndex(
        (measure) => String(measure.id) === String(payload.endMeasureId)
      );
      if (startOrder < 0 || endOrder < 0 || endOrder <= startOrder) continue;
      const internalBreak = ctx.snapshot.measures
        .slice(startOrder, endOrder + 1)
        .some((measure) => pageBreakMeasures.has(String(measure.id)));
      if (internalBreak) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
            severity: "warning",
            category: "systemLayout",
            message: "Keep-together directive conflicts with page break placement",
            entityIds: [
              String(payload.startMeasureId),
              String(payload.endMeasureId),
            ],
          })
        );
      }
    }
    const requiredBreaks = layout.materializedMeasures.filter(
      (measure) => measure.pageBreakBefore
    );
    if (requiredBreaks.length > 1 && ctx.pages.length === 1) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
          severity: "blocking",
          category: "systemLayout",
          message: "Required page breaks cannot be satisfied on a single page",
          entityIds: requiredBreaks.map((measure) => String(measure.id)),
        })
      );
    }
    for (const page of ctx.pages) {
      const breaksOnPage = pageBreakMeasuresOnPage(ctx, page, pageBreakMeasures);
      if (breaksOnPage.length > 1) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION,
            severity: "blocking",
            category: "systemLayout",
            message: "Required page breaks cannot be satisfied on a single page",
            entityIds: breaksOnPage,
            pageNumber: page.pageNumber,
          })
        );
      }
    }
  }

  const metadata = ctx.snapshot.metadata;
  if (!metadata.title?.trim()) {
    issues.push(
      makeIssue({
        code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_REQUIRED_METADATA_MISSING,
        severity: "blocking",
        category: "metadata",
        message: "Missing score title",
        entityIds: ["title"],
      })
    );
  }
  if (policy.requireComposer && !metadata.composer?.trim()) {
    issues.push(
      makeIssue({
        code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_REQUIRED_METADATA_MISSING,
        severity: "blocking",
        category: "metadata",
        message: "Missing composer metadata required by publication policy",
        entityIds: ["composer"],
      })
    );
  }

  if (ctx.surface === "currentPart") {
    const part = ctx.snapshot.parts[0];
    if (!part?.name?.trim()) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_REQUIRED_METADATA_MISSING,
          severity: "blocking",
          category: "partPreparation",
          message: "Missing part name/header label",
          entityIds: [String(part?.id ?? "part")],
        })
      );
    }
    const header = ctx.pages[0]?.headerText?.trim();
    if (!header && policy.requirePartLabel) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_REQUIRED_METADATA_MISSING,
          severity: "warning",
          category: "partPreparation",
          message: "Missing part header text",
          entityIds: [String(part?.id ?? "part")],
        })
      );
    }

    for (const change of ctx.snapshot.orchestralSemantics.instrumentChanges ?? []) {
      const label =
        change.displayPolicy?.label?.trim() || change.displayText?.trim();
      if (!label) {
        issues.push(
          makeIssue({
            code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_INSTRUMENT_CHANGE_LABEL_MISSING,
            severity: "blocking",
            category: "partPreparation",
            message: "Missing instrument-change label",
            entityIds: [String(change.id)],
          })
        );
      }
    }

    const partProfileId = part?.layoutProfileId;
    if (partProfileId) {
      const mmrState = {
        timeline: {
          measures: ctx.snapshot.measures.map((measure) => ({
            id: measure.id,
            order: measure.order,
            implicit: measure.implicit,
            timeSignature: measure.timeSignature,
          })),
        },
        engravingDirectives: ctx.snapshot.engravingDirectives.engravingDirectives,
        layoutProfiles: ctx.snapshot.engravingDirectives.layoutProfiles,
        noteRouting: ctx.snapshot.notation.noteRouting,
        scoreEvents: ctx.snapshot.scoreEvents,
        scoreTopology: {
          instruments: ctx.snapshot.instruments.map((instrument) => ({
            id: instrument.id,
            family: instrument.family,
          })),
          staves: ctx.snapshot.orchestralSemantics.staves.map((staff) => ({
            id: staff.id,
            instrumentId: staff.instrumentId,
            staffIndex: staff.staffIndex,
          })),
          instrumentChanges: ctx.snapshot.orchestralSemantics.instrumentChanges,
        },
      };
      const profile = ctx.snapshot.engravingDirectives.layoutProfiles.find(
        (entry) => String(entry.id) === String(partProfileId)
      );
      if (profile) {
        const mmr = resolveMultimeasureRestsForProfile({
          state: mmrState,
          layoutProfileId: partProfileId as LayoutProfileId,
        });
        for (const group of mmr.groups) {
          const safety = isForceCombineRangeSafe({
            state: mmrState,
            layoutProfileId: partProfileId as LayoutProfileId,
            startMeasureId: group.startMeasureId,
            endMeasureId: group.endMeasureId,
          });
          if (!safety.safe) {
            issues.push(
              makeIssue({
                code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_MMR_CONFLICT,
                severity: "blocking",
                category: "partPreparation",
                message: "Multimeasure-rest group crosses an unresolved barrier",
                entityIds: [
                  String(group.startMeasureId),
                  String(group.endMeasureId),
                ],
              })
            );
          }
        }
        const forceCombineDirectives =
          ctx.snapshot.engravingDirectives.engravingDirectives.filter(
            (directive) =>
              directive.enabled &&
              directive.family === "multimeasureRestRangeOverride" &&
              String(directive.layoutProfileId) === String(partProfileId) &&
              (directive.payload as { kind?: string }).kind === "forceCombine"
          );
        for (const directive of forceCombineDirectives) {
          const payload = directive.payload as {
            startMeasureId?: string;
            endMeasureId?: string;
          };
          if (!payload.startMeasureId || !payload.endMeasureId) continue;
          const safety = isForceCombineRangeSafe({
            state: mmrState,
            layoutProfileId: partProfileId as LayoutProfileId,
            startMeasureId: payload.startMeasureId as never,
            endMeasureId: payload.endMeasureId as never,
          });
          if (!safety.safe) {
            issues.push(
              makeIssue({
                code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_MMR_CONFLICT,
                severity: "blocking",
                category: "partPreparation",
                message: "Multimeasure-rest group crosses an unresolved barrier",
                entityIds: [
                  String(payload.startMeasureId),
                  String(payload.endMeasureId),
                ],
              })
            );
          }
        }
      }
    }
  }

  const pageTurns = analyzePageTurns({
    snapshot: ctx.snapshot,
    pages: ctx.pages,
    policy,
    surface: ctx.surface,
  });
  for (const turn of pageTurns) {
    const pageReportIndex = pageReports.findIndex(
      (report) => report.pageNumber === turn.pageNumber
    );
    if (pageReportIndex >= 0) {
      pageReports[pageReportIndex] = Object.freeze({
        ...pageReports[pageReportIndex]!,
        pageTurnAfter: turn.quality,
      });
    }
    if (turn.quality === "risky") {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY,
          severity: "warning",
          category: "partPreparation",
          message: "Risky page turn for part publication",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
    if (turn.quality === "impossible") {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_IMPOSSIBLE,
          severity: "blocking",
          category: "partPreparation",
          message: "Impossible page turn for part publication",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
    if (turn.cueNearTurn) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY,
          severity: "warning",
          category: "partPreparation",
          message: "Cue material near page turn",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
    if (turn.instrumentChangeNearTurn) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY,
          severity: "warning",
          category: "partPreparation",
          message: "Instrument change near page turn",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
    if (turn.sustainedNoteCrossing) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY,
          severity: "warning",
          category: "partPreparation",
          message: "Sustained note crosses page turn",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
    if (turn.pedalSpanCrossing) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY,
          severity: "warning",
          category: "partPreparation",
          message: "Pedal span crosses page turn",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
    if (turn.ottavaSpanCrossing) {
      issues.push(
        makeIssue({
          code: EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY,
          severity: "warning",
          category: "partPreparation",
          message: "Ottava span crosses page turn",
          entityIds: [String(turn.pageNumber)],
          pageNumber: turn.pageNumber,
        })
      );
    }
  }

  for (const issue of issues) {
    if (
      issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW ||
      issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY ||
      issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_IMPOSSIBLE
    ) {
      const variant = createExportLayoutVariant({
        sourceSnapshotId: ctx.snapshot.id,
        requestId: String(ctx.request.id),
        kind:
          issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW
            ? "insertExportPageBreak"
            : "movePageTurnMeasure",
        adjustments:
          issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW
            ? {
                pageBreakMeasureIds: issue.entityIds.filter((id) =>
                  ctx.snapshot.measures.some(
                    (measure) => String(measure.id) === id
                  )
                ),
              }
            : {
                pageTurnTargetMeasureId: issue.entityIds[0],
              },
      });
      suggestions.push(
        Object.freeze({
          id: stableExportFingerprint([
            "repair",
            issue.id,
            variant.id,
          ]),
          kind: variant.adjustments.pageBreakMeasureIds
            ? "insertExportPageBreak"
            : "movePageTurnMeasure",
          description:
            issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW
              ? "Insert export-only page break before overflowing system"
              : "Move page turn to a safer measure boundary",
          targetIssueId: issue.id,
          exportLayoutVariantId: variant.id,
          deterministic: true,
          mutatesCanonicalLayout: false,
        })
      );
    }
    if (issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION) {
      const variant = createExportLayoutVariant({
        sourceSnapshotId: ctx.snapshot.id,
        requestId: String(ctx.request.id),
        kind: "adjustExportSystemSpacing",
        adjustments: { systemSpacingScale: 0.92 },
      });
      suggestions.push(
        Object.freeze({
          id: stableExportFingerprint(["repair", issue.id, variant.id]),
          kind: "adjustExportSystemSpacing",
          description:
            "Reduce export-only system spacing within allowed bounds",
          targetIssueId: issue.id,
          exportLayoutVariantId: variant.id,
          deterministic: true,
          mutatesCanonicalLayout: false,
        })
      );
    }
    if (issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_STAFF_COLLISION) {
      const variant = createExportLayoutVariant({
        sourceSnapshotId: ctx.snapshot.id,
        requestId: String(ctx.request.id),
        kind: "selectLargerPageTemplate",
        adjustments: { pageTemplateId: "pt-pdf-letter" },
      });
      suggestions.push(
        Object.freeze({
          id: stableExportFingerprint(["repair", issue.id, variant.id]),
          kind: "selectLargerPageTemplate",
          description: "Select a larger page template for export layout",
          targetIssueId: issue.id,
          exportLayoutVariantId: variant.id,
          deterministic: true,
          mutatesCanonicalLayout: false,
        })
      );
    }
  }

  const uniqueSuggestions = [
    ...new Map(suggestions.map((s) => [s.id, s] as const)).values(),
  ];

  return {
    issues,
    pageReports,
    diagnostics,
    suggestions: uniqueSuggestions,
  };
}

export function derivePreflightStatus(
  issues: readonly PublicationPreflightIssue[]
): "ready" | "warnings" | "blocked" {
  if (issues.some((issue) => issue.severity === "blocking")) return "blocked";
  if (issues.some((issue) => issue.severity === "warning")) return "warnings";
  return "ready";
}

export function issuesToDiagnostics(
  issues: readonly PublicationPreflightIssue[]
): ExportDiagnostic[] {
  return issues.map((issue) =>
    exportDiagnostic(
      issue.code as ExportDiagnostic["code"],
      issue.severity === "blocking"
        ? "error"
        : issue.severity === "warning"
          ? "warning"
          : "info",
      issue.message,
      issue.entityIds
    )
  );
}
