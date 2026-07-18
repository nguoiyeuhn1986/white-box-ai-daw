/**
 * Phase 3H.3–3H.4 — Rebuild brace + family bracket groups.
 * Braces are rebuilt from current multi-staff instruments (incl. auxiliaries).
 * Family brackets rebuild from semantic scoreFamily topology.
 */

import {
  buildStandardFamilyScoreGroups,
  createInstrumentBraceGroup,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";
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
  const braces: ScoreGroup[] = [];
  for (const instrument of input.instruments) {
    const owned = input.staves
      .filter((s) => String(s.instrumentId) === String(instrument.id))
      .sort((a, b) => a.staffIndex - b.staffIndex);
    if (owned.length < 2) continue;
    braces.push(
      createInstrumentBraceGroup(
        input.projectId,
        instrument.templateKey,
        0,
        owned.map((s) => s.id),
        instrument.shortName
      )
    );
  }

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
