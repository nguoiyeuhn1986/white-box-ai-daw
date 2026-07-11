import { Stave, StaveConnector } from "vexflow";
import type {
  EngravingGroupConnector,
  GroupBarlineSpan,
  SystemStaffLayout,
} from "@/lib/engraving/engravingLayoutTypes";

export function drawGroupConnectors(
  stavesByIndex: Map<number, Stave>,
  connectors: EngravingGroupConnector[],
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>
): void {
  for (const connector of connectors) {
    const top = stavesByIndex.get(connector.startSystemStaffIndex);
    const bottom = stavesByIndex.get(connector.endSystemStaffIndex);
    if (!top || !bottom) continue;
    if (connector.startSystemStaffIndex > connector.endSystemStaffIndex) continue;

    const vfConnector = new StaveConnector(top, bottom);
    vfConnector.setType(
      connector.kind === "brace" ? StaveConnector.type.BRACE : StaveConnector.type.BRACKET
    );
    vfConnector.setContext(ctx).draw();
  }
}

/**
 * Left/group barlines use the first measure column; right barline uses the last.
 * This keeps system brackets aligned with clefs while closing the system at staffEndX.
 */
export function drawSystemBarlines(
  firstColumnByIndex: Map<number, Stave>,
  lastColumnByIndex: Map<number, Stave>,
  groupBarlineSpans: GroupBarlineSpan[],
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>
): void {
  const indices = [...firstColumnByIndex.keys()].sort((a, b) => a - b);
  if (indices.length === 0) return;

  const topLeft = firstColumnByIndex.get(indices[0]!)!;
  const bottomLeft = firstColumnByIndex.get(indices[indices.length - 1]!)!;
  const topRight = lastColumnByIndex.get(indices[0]!) ?? topLeft;
  const bottomRight = lastColumnByIndex.get(indices[indices.length - 1]!) ?? bottomLeft;

  const leftBar = new StaveConnector(topLeft, bottomLeft);
  leftBar.setType(StaveConnector.type.SINGLE);
  leftBar.setContext(ctx).draw();

  const rightBar = new StaveConnector(topRight, bottomRight);
  rightBar.setType(StaveConnector.type.SINGLE_RIGHT);
  rightBar.setContext(ctx).draw();

  for (const span of groupBarlineSpans) {
    const spanTop = firstColumnByIndex.get(span.startSystemStaffIndex);
    const spanBottom = firstColumnByIndex.get(span.endSystemStaffIndex);
    if (!spanTop || !spanBottom || spanTop === spanBottom) continue;
    if (span.startSystemStaffIndex > span.endSystemStaffIndex) continue;
    const groupBar = new StaveConnector(spanTop, spanBottom);
    groupBar.setType(StaveConnector.type.SINGLE);
    groupBar.setContext(ctx).draw();
  }
}

export function validateSystemConnectors(
  systemLayout: SystemStaffLayout
): string | null {
  if (!systemLayout.validation.valid) {
    return systemLayout.validation.warnings.map((w) => w.message).join("; ");
  }
  return null;
}
