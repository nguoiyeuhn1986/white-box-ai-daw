/**
 * Phase 3H.3 — Rebuild brace + family bracket groups after reorder.
 * Preserves instrument brace groups (paired-staff order unchanged).
 * Rebuilds family brackets from semantic scoreFamily topology.
 */

import { buildStandardFamilyScoreGroups } from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import type {
  InstrumentDefinition,
  ScoreGroup,
  StaffDefinition,
} from "@/types/orchestralScore";

export function rebuildTopologyGroups(input: {
  projectId: string;
  instruments: readonly InstrumentDefinition[];
  staves: readonly StaffDefinition[];
  previousGroups: readonly ScoreGroup[];
}): ScoreGroup[] {
  const braces = input.previousGroups.filter((g) => g.connector === "brace");
  const custom = input.previousGroups.filter(
    (g) => g.connector !== "brace" && g.connector !== "bracket"
  );
  const familyGroups = buildStandardFamilyScoreGroups(
    input.projectId,
    [...input.instruments],
    [...input.staves]
  );
  return [...braces, ...familyGroups, ...custom];
}
