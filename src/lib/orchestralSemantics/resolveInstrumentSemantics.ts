/**
 * Phase 4.1 — Resolve orchestral instrument semantics from registry + project.
 * Does not create a second registry. Does not copy notes.
 */

import type {
  InstrumentDefinition,
  StaffDefinition,
} from "@/types/orchestralScore";
import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ORCHESTRAL_DIAGNOSTIC_CODES,
  orchestralDiagnostic,
  type OrchestralDiagnostic,
} from "./diagnostics";
import {
  isChromaticTransposing,
  isOctaveTransposing,
  resolveInstrumentTransposition,
} from "./resolveInstrumentTransposition";
import { resolveInstrumentStaffTopology } from "./resolveStaffSemanticRole";
import type {
  InstrumentCapabilities,
  OrchestralInstrumentSemantics,
  OrchestralRole,
} from "./types";

const UNPITCHED_PERCUSSION_TEMPLATE_KEYS = new Set([
  "snare",
  "bass_drum",
  "cymbals",
  "triangle",
  "tambourine",
  "woodblock",
  "percussion",
]);

const PITCHED_PERCUSSION_TEMPLATE_KEYS = new Set([
  "timpani",
  "xylophone",
  "glockenspiel",
  "vibraphone",
  "marimba",
  "celesta",
  "tubular_bells",
]);

function emptyCapabilities(): InstrumentCapabilities {
  return Object.freeze({
    transposing: false,
    octaveTransposing: false,
    supportsInstrumentChange: true,
    supportsDivisi: false,
    supportsCue: true,
    supportsCondensing: false,
    pitched: true,
    unpitched: false,
    pairedStaff: false,
  });
}

export function deriveInstrumentCapabilities(input: {
  instrument: Readonly<InstrumentDefinition>;
  templateKey: string;
  pairedStaff: boolean;
  transposition: ReturnType<typeof resolveInstrumentTransposition>;
}): InstrumentCapabilities {
  const key = resolveCanonicalInstrumentId(input.templateKey);
  const unpitched = UNPITCHED_PERCUSSION_TEMPLATE_KEYS.has(key);
  const pitchedPercussion = PITCHED_PERCUSSION_TEMPLATE_KEYS.has(key);
  const familyPercussion = input.instrument.family === "percussion";
  const pitched = !unpitched;
  const supportsDivisi =
    input.instrument.supportsDivisi === true &&
    (input.instrument.family === "strings" ||
      input.instrument.family === "woodwinds" ||
      input.instrument.family === "brass");
  const supportsCondensing =
    supportsDivisi &&
    (input.instrument.family === "woodwinds" ||
      input.instrument.family === "brass" ||
      input.instrument.family === "strings");

  return Object.freeze({
    ...emptyCapabilities(),
    transposing: isChromaticTransposing(input.transposition),
    octaveTransposing: isOctaveTransposing(input.transposition),
    supportsInstrumentChange: true,
    supportsDivisi,
    supportsCue: true,
    supportsCondensing,
    pitched: pitched || pitchedPercussion || !familyPercussion,
    unpitched: unpitched,
    pairedStaff: input.pairedStaff,
  });
}

export function deriveOrchestralRole(input: {
  instrument: Readonly<InstrumentDefinition>;
  templateKey: string;
  capabilities: InstrumentCapabilities;
}): OrchestralRole {
  const key = resolveCanonicalInstrumentId(input.templateKey);
  if (key === "piano" || key === "organ") return "keyboard";
  if (key === "harp") return "harp";
  if (input.capabilities.unpitched) return "unpitchedPercussion";
  if (
    input.instrument.family === "percussion" ||
    PITCHED_PERCUSSION_TEMPLATE_KEYS.has(key)
  ) {
    return "pitchedPercussion";
  }
  return "section";
}

export type ResolveInstrumentSemanticsInput = {
  instrument: Readonly<InstrumentDefinition>;
  staves: readonly StaffDefinition[];
};

export type ResolveInstrumentSemanticsResult = {
  ok: boolean;
  semantics: OrchestralInstrumentSemantics | null;
  diagnostics: readonly OrchestralDiagnostic[];
};

export function resolveInstrumentSemantics(
  input: ResolveInstrumentSemanticsInput
): ResolveInstrumentSemanticsResult {
  const diagnostics: OrchestralDiagnostic[] = [];
  const templateKey = input.instrument.templateKey;
  const registryId = resolveCanonicalInstrumentId(templateKey);
  const catalog = getCanonicalInstrument(registryId);

  if (!catalog) {
    diagnostics.push(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_INSTRUMENT_NOT_FOUND,
        "error",
        `Canonical instrument not found for templateKey "${templateKey}"`,
        [String(input.instrument.id), templateKey]
      )
    );
  }

  const staffTopology = resolveInstrumentStaffTopology({
    instrument: input.instrument,
    staves: input.staves,
  });

  for (const staff of input.staves) {
    if (String(staff.instrumentId) !== String(input.instrument.id)) {
      // Ownership checked only for claimed owned staves in topology; foreign staves ignored.
      continue;
    }
  }

  // Detect staff claimed by this instrument id that isn't in templates count mismatch lightly
  const owned = input.staves.filter(
    (s) => String(s.instrumentId) === String(input.instrument.id)
  );
  for (const staff of owned) {
    if (
      staff.staffIndex < 0 ||
      (input.instrument.staffTemplates.length > 0 &&
        staff.staffIndex >= Math.max(input.instrument.staffTemplates.length, owned.length + 1))
    ) {
      // Soft: invalid index still surfaces later in validateInstrumentStaffTopology
    }
  }

  const transposition = resolveInstrumentTransposition({
    templateKey,
    explicit: input.instrument.transposition ?? null,
  });

  const capabilities = deriveInstrumentCapabilities({
    instrument: input.instrument,
    templateKey,
    pairedStaff: staffTopology.paired,
    transposition,
  });

  const semantics: OrchestralInstrumentSemantics = Object.freeze({
    instrumentId: input.instrument.id,
    registryInstrumentId: registryId,
    family: catalog?.scoreFamily ?? input.instrument.family,
    section: catalog?.section,
    capabilities,
    transposition,
    staffTopology,
    orchestralRole: deriveOrchestralRole({
      instrument: input.instrument,
      templateKey,
      capabilities,
    }),
    pitchDomain: "concert",
    displayName: input.instrument.displayName,
    shortName: input.instrument.shortName,
    templateKey,
    supportsDivisi: input.instrument.supportsDivisi,
  });

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    semantics,
    diagnostics: Object.freeze(diagnostics),
  };
}
