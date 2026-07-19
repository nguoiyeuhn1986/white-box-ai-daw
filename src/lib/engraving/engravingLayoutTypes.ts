import type {
  ClefType,
  GroupId,
  InstrumentFamily,
  InstrumentId,
  StaffId,
  InstrumentStaffRole,
  Transposition,
} from "@/types/orchestralScore";

export type InstrumentNameKind = "full" | "short";

export type EngravingLayoutWarningCode =
  | "LOWER_STAFF_BEFORE_UPPER"
  | "STAFF_INDEX_GAP"
  | "DUPLICATE_STAFF_ORDER_KEY"
  | "GROUP_STAFF_REFERENCE_MISSING"
  | "ORPHAN_LOWER_STAFF"
  | "ORPHAN_UPPER_STAFF"
  | "NON_CONTIGUOUS_CONNECTOR"
  | "ORPHAN_BRACE_GROUP"
  | "INVALID_PAIRED_STAFF_STRUCTURE";

export type EngravingLayoutWarning = {
  code: EngravingLayoutWarningCode;
  message: string;
  staffIds?: StaffId[];
  groupId?: GroupId;
};

export type EngravingLayoutValidationResult = {
  valid: boolean;
  warnings: EngravingLayoutWarning[];
};

export type EngravingStaffLayout = {
  staffId: StaffId;
  instrumentId: InstrumentId;
  staffIndex: number;
  scoreOrder: number;
  systemStaffIndex: number;
  clef: ClefType;
  label: string;
  labelKind: InstrumentNameKind;
  family: InstrumentFamily;
  role: InstrumentStaffRole;
  isFirstStaffOfInstrument: boolean;
  isLastStaffOfInstrument: boolean;
  isPairedStaff: boolean;
  pairedStaffId?: StaffId;
  /** Instrument transposition for written-pitch projection / key derivation. */
  transposition?: Transposition;
};

export type GroupConnectorKind = "bracket" | "brace";

export type EngravingGroupConnector = {
  groupId: GroupId;
  kind: GroupConnectorKind;
  startSystemStaffIndex: number;
  endSystemStaffIndex: number;
  staffIds: StaffId[];
  isContiguous: boolean;
};

export type GroupBarlineSpan = {
  groupId: GroupId;
  startSystemStaffIndex: number;
  endSystemStaffIndex: number;
  staffIds: StaffId[];
};

export type SystemStaffLayout = {
  systemIndex: number;
  nameKind: InstrumentNameKind;
  staves: EngravingStaffLayout[];
  connectors: EngravingGroupConnector[];
  groupBarlineSpans: GroupBarlineSpan[];
  validation: EngravingLayoutValidationResult;
};

export const PAIRED_STAFF_ROLES = new Set<EngravingStaffLayout["role"]>([
  "upper",
  "lower",
]);
