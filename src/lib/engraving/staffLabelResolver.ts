import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import type {
  EngravingStaffLayout,
  InstrumentNameKind,
} from "@/lib/engraving/engravingLayoutTypes";
import { PAIRED_STAFF_ROLES } from "@/lib/engraving/engravingLayoutTypes";
import { resolveEngravingStaffOrder } from "@/lib/engraving/staffOrderResolver";

function instrumentStaves(
  ordered: RenderStaff[],
  instrumentId: RenderStaff["instrumentId"]
): RenderStaff[] {
  return ordered
    .filter((staff) => staff.instrumentId === instrumentId)
    .sort((a, b) => a.staffIndex - b.staffIndex);
}

function isPairedInstrument(
  ordered: RenderStaff[],
  instrumentId: RenderStaff["instrumentId"]
): boolean {
  const staves = instrumentStaves(ordered, instrumentId);
  return (
    staves.length === 2 && staves.some((staff) => PAIRED_STAFF_ROLES.has(staff.role))
  );
}

function buildPairedMetadata(
  ordered: RenderStaff[],
  staff: RenderStaff
): Pick<
  EngravingStaffLayout,
  "isPairedStaff" | "pairedStaffId" | "isFirstStaffOfInstrument" | "isLastStaffOfInstrument"
> {
  const siblings = instrumentStaves(ordered, staff.instrumentId);
  const paired = isPairedInstrument(ordered, staff.instrumentId);
  const first = siblings[0];
  const last = siblings[siblings.length - 1];
  const pairedStaff = paired
    ? siblings.find((sibling) => sibling.staffId !== staff.staffId)
    : undefined;

  return {
    isPairedStaff: paired,
    pairedStaffId: pairedStaff?.staffId,
    isFirstStaffOfInstrument: first?.staffId === staff.staffId,
    isLastStaffOfInstrument: last?.staffId === staff.staffId,
  };
}

function resolveLabel(
  staff: RenderStaff,
  ordered: RenderStaff[],
  nameKind: InstrumentNameKind,
  pairedMeta: Pick<
    EngravingStaffLayout,
    "isPairedStaff" | "isFirstStaffOfInstrument"
  >
): string {
  if (pairedMeta.isPairedStaff && !pairedMeta.isFirstStaffOfInstrument) {
    return "";
  }

  return nameKind === "full" ? staff.displayName : staff.shortName;
}

export function resolveStaffLabels(
  renderStaves: RenderStaff[],
  systemIndex: number
): EngravingStaffLayout[] {
  const nameKind: InstrumentNameKind = systemIndex === 0 ? "full" : "short";
  const ordered = resolveEngravingStaffOrder(renderStaves);

  return ordered.map((staff, systemStaffIndex) => {
    const pairedMeta = buildPairedMetadata(ordered, staff);

    return {
      staffId: staff.staffId,
      instrumentId: staff.instrumentId,
      staffIndex: staff.staffIndex,
      scoreOrder: staff.scoreOrder,
      systemStaffIndex,
      clef: staff.clef,
      label: resolveLabel(staff, ordered, nameKind, pairedMeta),
      labelKind: nameKind,
      family: staff.family,
      role: staff.role,
      transposition: staff.transposition,
      ...pairedMeta,
    };
  });
}
