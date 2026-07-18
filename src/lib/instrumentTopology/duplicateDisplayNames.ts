/**
 * Phase 3H.2 — Deterministic display names for duplicate project instances.
 */

import type { CanonicalInstrumentDef } from "@/lib/instrumentRegistry/canonicalInstruments";
import type { InstrumentDefinition } from "@/types/orchestralScore";

function stripTrailingInstanceNumber(label: string): string {
  return label.replace(/\s+\d+$/, "").trim();
}

/**
 * Base label used for numbering duplicates (e.g. "Flute", "Horn", "Violin I").
 */
export function baseDisplayNameForRegistry(
  registry: CanonicalInstrumentDef
): string {
  return stripTrailingInstanceNumber(registry.label);
}

export function baseShortNameForRegistry(
  registry: CanonicalInstrumentDef
): string {
  return stripTrailingInstanceNumber(registry.shortName);
}

export type DuplicateDisplayNamePlan = {
  displayName: string;
  shortName: string;
  /** Existing instruments that should be renamed in the same transaction. */
  renameExisting: readonly {
    instrumentId: string;
    displayName: string;
    shortName: string;
  }[];
};

/**
 * Compute display names for a newly added instance of `templateKey`.
 * When a second instance is added and the first still uses the bare label,
 * rename the first to `${base} 1` so both are numbered.
 */
export function planDuplicateDisplayNames(input: {
  registry: CanonicalInstrumentDef;
  existingSameTemplate: readonly InstrumentDefinition[];
  displayNameOverride?: string;
  shortNameOverride?: string;
}): DuplicateDisplayNamePlan {
  const base = baseDisplayNameForRegistry(input.registry);
  const shortBase = baseShortNameForRegistry(input.registry);
  const count = input.existingSameTemplate.length;
  const nextIndex = count + 1;

  if (input.displayNameOverride !== undefined) {
    return {
      displayName: input.displayNameOverride,
      shortName:
        input.shortNameOverride ??
        (count === 0 ? input.registry.shortName : `${shortBase} ${nextIndex}`),
      renameExisting: [],
    };
  }

  if (count === 0) {
    return {
      displayName: input.registry.label,
      shortName: input.shortNameOverride ?? input.registry.shortName,
      renameExisting: [],
    };
  }

  const renameExisting: {
    instrumentId: string;
    displayName: string;
    shortName: string;
  }[] = [];

  if (count === 1) {
    const first = input.existingSameTemplate[0]!;
    const firstBare =
      first.displayName === input.registry.label ||
      first.displayName === base;
    if (firstBare) {
      renameExisting.push({
        instrumentId: String(first.id),
        displayName: `${base} 1`,
        shortName: `${shortBase} 1`,
      });
    }
  }

  return {
    displayName: `${base} ${nextIndex}`,
    shortName: input.shortNameOverride ?? `${shortBase} ${nextIndex}`,
    renameExisting,
  };
}
