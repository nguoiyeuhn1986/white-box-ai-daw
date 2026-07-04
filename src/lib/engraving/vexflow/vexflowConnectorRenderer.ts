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

    const vfConnector = new StaveConnector(top, bottom);
    vfConnector.setType(
      connector.kind === "brace" ? StaveConnector.type.BRACE : StaveConnector.type.BRACKET
    );
    vfConnector.setContext(ctx).draw();
  }
}

export function drawSystemBarlines(
  stavesByIndex: Map<number, Stave>,
  groupBarlineSpans: GroupBarlineSpan[],
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>,
  options: { rightBar: boolean }
): void {
  const indices = [...stavesByIndex.keys()].sort((a, b) => a - b);
  if (indices.length === 0) return;

  const top = stavesByIndex.get(indices[0]!)!;
  const bottom = stavesByIndex.get(indices[indices.length - 1]!)!;

  const leftBar = new StaveConnector(top, bottom);
  leftBar.setType(StaveConnector.type.SINGLE);
  leftBar.setContext(ctx).draw();

  if (options.rightBar) {
    const rightBar = new StaveConnector(top, bottom);
    rightBar.setType(StaveConnector.type.SINGLE_RIGHT);
    rightBar.setContext(ctx).draw();
  }

  for (const span of groupBarlineSpans) {
    const spanTop = stavesByIndex.get(span.startSystemStaffIndex);
    const spanBottom = stavesByIndex.get(span.endSystemStaffIndex);
    if (!spanTop || !spanBottom || spanTop === spanBottom) continue;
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
