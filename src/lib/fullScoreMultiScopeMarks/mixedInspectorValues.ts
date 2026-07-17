/**
 * Phase 3G.8 — Mixed Inspector values for multi-selected marks.
 */

export function uniqueOrMixedMarkValue(
  values: readonly (string | number | boolean | null | undefined)[]
): string {
  const normalized = values.map((v) =>
    v == null ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)
  );
  const uniq = [...new Set(normalized)];
  if (uniq.length === 0) return "—";
  if (uniq.length === 1) return uniq[0]!;
  return "Mixed";
}

export type MixedMarkInspectorField = {
  id: string;
  label: string;
  value: string;
  editable: boolean;
};

/**
 * Build inspector field rows for a same-family multi-mark selection.
 * Common values remain editable; differing values show `Mixed` (read-only).
 */
export function buildMixedMarkInspectorFields(input: {
  family: string;
  fields: Array<{
    id: string;
    label: string;
    values: readonly (string | number | boolean | null | undefined)[];
  }>;
}): MixedMarkInspectorField[] {
  return input.fields.map((field) => {
    const value = uniqueOrMixedMarkValue(field.values);
    return {
      id: field.id,
      label: field.label,
      value,
      editable: value !== "Mixed" && value !== "—",
    };
  });
}

export function isMixedInspectorValue(value: string): boolean {
  return value === "Mixed";
}
