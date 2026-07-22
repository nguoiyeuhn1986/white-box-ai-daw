/**
 * Phase 7.4 — PDF engraving projection contracts (renderer-neutral).
 */

import type { LayoutProfileId, PageTemplateId } from "@/types/orchestralScore";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ExportSnapshotId } from "@/lib/export/identity";
import type {
  ContentAreaMm,
  HeaderFooterTokenContext,
  PageDimensionMm,
} from "@/lib/engravingLayoutEditing/resolvePageTemplate";
import type { PageMargins, PageOrientation, PageSize } from "@/lib/engravingLayoutEditing/types";

export type VectorLineCommand = {
  readonly kind: "line";
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly strokeWidth: number;
  readonly strokeColor: string;
  readonly dashArray?: readonly number[];
};

export type VectorRectangleCommand = {
  readonly kind: "rectangle";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fillColor?: string;
  readonly strokeColor?: string;
  readonly strokeWidth?: number;
};

export type VectorCurveCommand = {
  readonly kind: "curve";
  readonly x1: number;
  readonly y1: number;
  readonly cx1: number;
  readonly cy1: number;
  readonly cx2: number;
  readonly cy2: number;
  readonly x2: number;
  readonly y2: number;
  readonly strokeWidth: number;
  readonly strokeColor: string;
};

export type VectorPathCommand = {
  readonly kind: "path";
  readonly d: string;
  readonly fillColor?: string;
  readonly strokeColor?: string;
  readonly strokeWidth?: number;
};

export type VectorTextCommand = {
  readonly kind: "text";
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fontWeight?: "normal" | "bold";
  readonly fontStyle?: "normal" | "italic";
  readonly fillColor?: string;
  readonly textAlign?: "left" | "center" | "right";
};

export type VectorGlyphCommand = {
  readonly kind: "glyph";
  readonly x: number;
  readonly y: number;
  readonly glyphId: string;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fillColor?: string;
};

export type VectorClippingRegionCommand = {
  readonly kind: "clippingRegion";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly commands: readonly VectorDrawingCommand[];
};

export type VectorTransformCommand = {
  readonly kind: "transform";
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
  readonly commands: readonly VectorDrawingCommand[];
};

export type VectorDrawingCommand =
  | VectorLineCommand
  | VectorRectangleCommand
  | VectorCurveCommand
  | VectorPathCommand
  | VectorTextCommand
  | VectorGlyphCommand
  | VectorClippingRegionCommand
  | VectorTransformCommand;

export type PdfSemanticReference = {
  readonly entityKind:
    | "note"
    | "measure"
    | "staff"
    | "system"
    | "hairpin"
    | "pedal"
    | "ottava"
    | "multimeasureRest"
    | "headerFooter"
    | "staffGroup";
  readonly entityId: string;
  readonly commandIndex: number;
};

export type PdfFontRequirement = {
  readonly fontFamily: string;
  readonly fontStyle: "normal" | "italic";
  readonly fontWeight: "normal" | "bold";
  readonly required: boolean;
  readonly resolved: boolean;
  readonly fallbackFamily?: string;
};

export type ResolvedPageTemplate = {
  readonly id: PageTemplateId;
  readonly name: string;
  readonly pageSize: PageSize;
  readonly orientation: PageOrientation;
  readonly margins: PageMargins;
  readonly mirrorMargins: boolean;
  readonly dimensionsMm: PageDimensionMm;
  readonly dimensionsPoints: { readonly widthPoints: number; readonly heightPoints: number };
};

export type PdfSystemPlacement = {
  readonly systemId: string;
  readonly systemIndex: number;
  readonly yOffsetPoints: number;
  readonly heightPoints: number;
  readonly measureIds: readonly string[];
};

export type PdfPageProjection = {
  readonly pageNumber: number;
  readonly widthPoints: number;
  readonly heightPoints: number;
  readonly contentArea: ContentAreaMm;
  readonly headerText: string;
  readonly footerText: string;
  readonly systems: readonly PdfSystemPlacement[];
  readonly drawingCommands: readonly VectorDrawingCommand[];
  readonly semanticReferences: readonly PdfSemanticReference[];
};

export type PdfEngravingProjection = {
  readonly snapshotId: ExportSnapshotId;
  readonly layoutProfileId: LayoutProfileId;
  readonly pageTemplate: ResolvedPageTemplate;
  readonly pitchDisplay: "concert" | "written";
  readonly pageCount: number;
  readonly pages: readonly PdfPageProjection[];
  readonly fontRequirements: readonly PdfFontRequirement[];
  readonly metadata: {
    readonly title: string;
    readonly composer?: string;
    readonly copyright?: string;
    readonly subtitle?: string;
    readonly partName?: string;
  };
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type PdfRenderContext = {
  readonly embedFonts: boolean;
  readonly deterministicDate?: string;
};

export type PdfVectorBackend = {
  render(
    projection: PdfEngravingProjection,
    context: PdfRenderContext
  ): Promise<import("@/lib/export/types").ExportSerializedArtifact>;
};
