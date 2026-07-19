/**
 * Phase 5.1 — Provider-neutral proposal boundary.
 *
 * No provider implementation, network, or API keys.
 * Provider output is untrusted and must be normalized/validated.
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { asGenerationPlanId } from "./identity";
import { normalizeGenerationPlan } from "./normalizePlan";
import type {
  FullScoreGenerationPlan,
  FullScoreGenerationRequest,
  GenerationProviderProposal,
  NormalizePlanResult,
  SerializableGenerationContext,
} from "./types";

/**
 * Narrow provider interface — implementations belong to later phases.
 * Context must remain serializable (no store/DOM/VexFlow).
 */
export interface GenerationProposalProvider {
  propose(
    request: FullScoreGenerationRequest,
    context: SerializableGenerationContext
  ): Promise<GenerationProviderProposal>;
}

/**
 * Treat a provider proposal as untrusted input and normalize into a plan shell.
 * Does not analyze music or mint canonical NoteIds.
 */
export function normalizeUntrustedProviderProposal(args: {
  request: FullScoreGenerationRequest;
  proposal: GenerationProviderProposal;
  planId: string;
  sourceFingerprint: string;
}): NormalizePlanResult {
  const { request, proposal, planId, sourceFingerprint } = args;
  const diagnostics = [];

  if (!proposal || typeof proposal !== "object") {
    return {
      ok: false,
      plan: null,
      diagnostics: sortGenerationDiagnostics([
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
          "error",
          "Provider proposal is missing or not an object",
          []
        ),
      ]),
    };
  }

  if (proposal.seed !== request.seed) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
        "error",
        "Provider proposal seed does not match request seed",
        [String(proposal.seed), request.seed]
      )
    );
  }

  const json = JSON.stringify(proposal);
  if (
    json.includes('"tracks"') ||
    json.includes("OrchestralScoreDocument") ||
    /"notes"\s*:/.test(json)
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
        "error",
        "Provider proposal must not embed tracks, notes arrays, or documents",
        []
      )
    );
  }

  if (!Array.isArray(proposal.proposedEvents)) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
        "error",
        "Provider proposal.proposedEvents must be an array",
        []
      )
    );
    return {
      ok: false,
      plan: null,
      diagnostics: sortGenerationDiagnostics(diagnostics),
    };
  }

  const shell: FullScoreGenerationPlan = {
    id: asGenerationPlanId(planId),
    requestId: request.id,
    sourceRevision: request.expectedRevision,
    sourceFingerprint,
    seed: request.seed,
    segments: proposal.segments ?? [],
    proposedEvents: proposal.proposedEvents,
    proposedMarks: proposal.proposedMarks ?? [],
    trace: proposal.trace ?? [],
    diagnostics: [],
    status: "planned",
  };

  const normalized = normalizeGenerationPlan(shell);
  return {
    ok:
      diagnostics.every((d) => d.severity !== "error") &&
      normalized.ok,
    plan: normalized.plan,
    diagnostics: sortGenerationDiagnostics([
      ...diagnostics,
      ...normalized.diagnostics,
    ]),
  };
}
