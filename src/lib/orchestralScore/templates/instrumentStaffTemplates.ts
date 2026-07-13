import {
  asInstrumentId,
  asStaffId,
} from "@/types/orchestralScore";
import type {
  ClefType,
  InstrumentDefinition,
  InstrumentStaffTemplate,
  ScoreGroup,
  StaffDefinition,
  StaffTrackMapping,
  Transposition,
} from "@/types/orchestralScore";
import {
  migrationInstrumentId,
  migrationStaffId,
} from "@/lib/orchestralScore/id/hashIds";
import { transpositionForTemplateKey } from "@/lib/orchestralScore/transposition/presets";
import {
  buildStandardFamilyScoreGroups,
  createInstrumentBraceGroup,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";

export type InstrumentTemplateSeed = {
  templateKey: string;
  displayName: string;
  shortName: string;
  family: InstrumentDefinition["family"];
  scoreOrder: number;
  staves: InstrumentStaffTemplate[];
  visible: boolean;
  legacyTrackId?: string;
  transposition?: Transposition;
  supportsDivisi?: boolean;
  /** Phase 2F.6B — explicit pedal notation eligibility. */
  supportsPedalNotation?: boolean;
};

export function singleStaff(
  clef: ClefType,
  role: InstrumentStaffTemplate["role"] = "main"
): InstrumentStaffTemplate[] {
  return [{ staffIndex: 0, defaultClef: clef, role }];
}

export function grandStaffPair(): InstrumentStaffTemplate[] {
  return [
    { staffIndex: 0, defaultClef: "treble", role: "upper" },
    { staffIndex: 1, defaultClef: "bass", role: "lower" },
  ];
}

export type BuiltTemplate = {
  instruments: InstrumentDefinition[];
  staves: StaffDefinition[];
  groups: ScoreGroup[];
  mappings: StaffTrackMapping[];
};

export function buildTemplateFromSeeds(
  projectId: string,
  seeds: InstrumentTemplateSeed[]
): BuiltTemplate {
  const instruments: InstrumentDefinition[] = [];
  const staves: StaffDefinition[] = [];
  const groups: ScoreGroup[] = [];
  const mappings: StaffTrackMapping[] = [];

  const instanceCount = new Map<string, number>();

  for (const seed of seeds) {
    const count = instanceCount.get(seed.templateKey) ?? 0;
    instanceCount.set(seed.templateKey, count + 1);

    const instrumentId = asInstrumentId(
      migrationInstrumentId(projectId, seed.templateKey, count)
    );

    const transposition =
      seed.transposition ?? transpositionForTemplateKey(seed.templateKey);

    instruments.push({
      id: instrumentId,
      templateKey: seed.templateKey,
      displayName: seed.displayName,
      shortName: seed.shortName,
      family: seed.family,
      scoreOrder: seed.scoreOrder,
      staffTemplates: seed.staves,
      transposition,
      supportsDivisi: seed.supportsDivisi ?? false,
      supportsMultipleVoices: true,
      supportsPedalNotation: seed.supportsPedalNotation ?? false,
      visible: seed.visible,
      legacyTrackId: seed.legacyTrackId ?? seed.templateKey,
    });

    const staffIds: ReturnType<typeof asStaffId>[] = [];
    for (const staffTemplate of seed.staves) {
      const staffId = asStaffId(
        migrationStaffId(projectId, instrumentId, staffTemplate.staffIndex)
      );
      staffIds.push(staffId);
      staves.push({
        id: staffId,
        instrumentId,
        staffIndex: staffTemplate.staffIndex,
        defaultClef: staffTemplate.defaultClef,
        visible: seed.visible,
        showEmptyStaff: seed.visible,
      });
      mappings.push({
        staffId,
        instrumentId,
        legacyInstrumentId: seed.legacyTrackId ?? seed.templateKey,
      });
    }

    if (seed.staves.length === 2 && seed.staves[0]?.role === "upper") {
      groups.push(
        createInstrumentBraceGroup(
          projectId,
          seed.templateKey,
          count,
          staffIds,
          seed.shortName
        )
      );
    }
  }

  groups.push(...buildStandardFamilyScoreGroups(projectId, instruments, staves));

  return { instruments, staves, groups, mappings };
}

export const TWO_STAFF_TEMPLATE_KEYS = new Set([
  "piano",
  "harp",
  "celesta",
  "organ",
]);
