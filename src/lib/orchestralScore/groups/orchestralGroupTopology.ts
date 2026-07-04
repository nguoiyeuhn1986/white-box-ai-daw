import type {
  InstrumentDefinition,
  InstrumentFamily,
  ScoreGroup,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import { asGroupId } from "@/types/orchestralScore";
import { migrationGroupId } from "@/lib/orchestralScore/id/hashIds";

export const STANDARD_FAMILY_GROUP_NAMES = {
  woodwinds: "Woodwinds",
  brass: "Brass",
  percussion: "Percussion",
  choir: "Choir",
  strings: "Strings",
  keyboardPlucked: "Keyboard",
} as const;

export const STRINGS_SECTION_TEMPLATE_KEYS = new Set([
  "violin1",
  "violin2",
  "viola",
  "cello",
  "contrabass",
]);

export const KEYBOARD_PLUCKED_TEMPLATE_KEYS = new Set([
  "piano",
  "harp",
  "celesta",
  "organ",
]);

export const TWO_STAFF_BRACE_TEMPLATE_KEYS = new Set([
  "piano",
  "harp",
  "celesta",
  "organ",
]);

type FamilyGroupSpec = {
  groupKey: string;
  name: string;
  family?: InstrumentFamily;
  connector: ScoreGroup["connector"];
  barlinePolicy: ScoreGroup["barlinePolicy"];
  includeInstrument: (instrument: InstrumentDefinition) => boolean;
  minVisibleInstruments?: number;
};

const STANDARD_FAMILY_GROUP_SPECS: FamilyGroupSpec[] = [
  {
    groupKey: "woodwinds",
    name: STANDARD_FAMILY_GROUP_NAMES.woodwinds,
    family: "woodwinds",
    connector: "bracket",
    barlinePolicy: "group",
    includeInstrument: (instrument) => instrument.family === "woodwinds",
  },
  {
    groupKey: "brass",
    name: STANDARD_FAMILY_GROUP_NAMES.brass,
    family: "brass",
    connector: "bracket",
    barlinePolicy: "group",
    includeInstrument: (instrument) => instrument.family === "brass",
  },
  {
    groupKey: "percussion",
    name: STANDARD_FAMILY_GROUP_NAMES.percussion,
    family: "percussion",
    connector: "bracket",
    barlinePolicy: "group",
    includeInstrument: (instrument) => instrument.family === "percussion",
  },
  {
    groupKey: "choir",
    name: STANDARD_FAMILY_GROUP_NAMES.choir,
    family: "choir",
    connector: "bracket",
    barlinePolicy: "group",
    includeInstrument: (instrument) => instrument.family === "choir",
  },
  {
    groupKey: "keyboard",
    name: STANDARD_FAMILY_GROUP_NAMES.keyboardPlucked,
    family: "keyboard",
    connector: "bracket",
    barlinePolicy: "group",
    includeInstrument: (instrument) =>
      KEYBOARD_PLUCKED_TEMPLATE_KEYS.has(instrument.templateKey),
    minVisibleInstruments: 2,
  },
  {
    groupKey: "strings",
    name: STANDARD_FAMILY_GROUP_NAMES.strings,
    family: "strings",
    connector: "bracket",
    barlinePolicy: "group",
    includeInstrument: (instrument) =>
      STRINGS_SECTION_TEMPLATE_KEYS.has(instrument.templateKey),
  },
];

function staffIdsForInstruments(
  instruments: InstrumentDefinition[],
  staves: StaffDefinition[],
  includeInstrument: (instrument: InstrumentDefinition) => boolean
): StaffId[] {
  const orderedInstruments = [...instruments]
    .filter(includeInstrument)
    .sort((a, b) => a.scoreOrder - b.scoreOrder);

  const staffIds: StaffId[] = [];
  for (const instrument of orderedInstruments) {
    const instrumentStaves = staves
      .filter((staff) => staff.instrumentId === instrument.id)
      .sort((a, b) => a.staffIndex - b.staffIndex);
    for (const staff of instrumentStaves) {
      staffIds.push(staff.id);
    }
  }
  return staffIds;
}

export function createInstrumentBraceGroup(
  projectId: string,
  templateKey: string,
  instanceCount: number,
  staffIds: StaffId[],
  shortName: string
): ScoreGroup {
  return {
    id: asGroupId(migrationGroupId(projectId, `brace-${templateKey}-${instanceCount}`)),
    name: shortName,
    connector: "brace",
    barlinePolicy: "none",
    staffIds,
    label: shortName,
    kind: "brace",
  };
}

export function buildStandardFamilyScoreGroups(
  projectId: string,
  instruments: InstrumentDefinition[],
  staves: StaffDefinition[]
): ScoreGroup[] {
  const groups: ScoreGroup[] = [];

  for (const spec of STANDARD_FAMILY_GROUP_SPECS) {
    const matchedInstruments = instruments.filter(spec.includeInstrument);
    if (
      spec.minVisibleInstruments !== undefined &&
      matchedInstruments.filter((instrument) => instrument.visible).length <
        spec.minVisibleInstruments
    ) {
      continue;
    }

    const staffIds = staffIdsForInstruments(instruments, staves, spec.includeInstrument);
    if (staffIds.length < 2) {
      continue;
    }

    groups.push({
      id: asGroupId(migrationGroupId(projectId, `family-${spec.groupKey}`)),
      name: spec.name,
      connector: spec.connector,
      barlinePolicy: spec.barlinePolicy,
      family: spec.family,
      staffIds,
    });
  }

  return groups;
}

export function findScoreGroupByName(
  groups: ScoreGroup[],
  name: string
): ScoreGroup | undefined {
  return groups.find((group) => group.name === name || group.label === name);
}

export function instrumentTemplateKeysInGroup(
  group: ScoreGroup,
  instruments: InstrumentDefinition[],
  staves: StaffDefinition[]
): string[] {
  const staffIdSet = new Set(group.staffIds);
  const instrumentIds = new Set(
    staves
      .filter((staff) => staffIdSet.has(staff.id))
      .map((staff) => staff.instrumentId)
  );
  return instruments
    .filter((instrument) => instrumentIds.has(instrument.id))
    .sort((a, b) => a.scoreOrder - b.scoreOrder)
    .map((instrument) => instrument.templateKey);
}
