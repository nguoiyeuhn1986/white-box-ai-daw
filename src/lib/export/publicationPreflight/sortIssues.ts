/**
 * Phase 7.6 — Deterministic preflight issue ordering.
 */

import type { PublicationPreflightIssue } from "./types";

const SEVERITY_ORDER: Record<PublicationPreflightIssue["severity"], number> = {
  blocking: 0,
  warning: 1,
  info: 2,
};

export function sortPublicationPreflightIssues(
  issues: readonly PublicationPreflightIssue[]
): readonly PublicationPreflightIssue[] {
  return Object.freeze(
    [...issues].sort((a, b) => {
      const severity =
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (severity !== 0) return severity;
      const category = a.category.localeCompare(b.category);
      if (category !== 0) return category;
      const code = a.code.localeCompare(b.code);
      if (code !== 0) return code;
      const page =
        (a.pageNumber ?? 0) - (b.pageNumber ?? 0);
      if (page !== 0) return page;
      return a.id.localeCompare(b.id);
    })
  );
}
