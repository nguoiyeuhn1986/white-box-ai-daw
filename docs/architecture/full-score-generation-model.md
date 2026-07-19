# Full Score Generation Model

**Status:** Phase 5.1 complete
**Module:** `src/lib/fullScoreGeneration/`
**Gate:** `src/lib/fullScoreGeneration/__tests__/phase51CanonicalFullScoreGenerationModel.test.ts`

---

## Lifecycle

```
request → plan → validation → preview → apply
```

| Stage | Owner | Mutates score? |
|-------|-------|----------------|
| Request | Caller / UI (later) | No |
| Plan | Generator / provider proposal (normalized) | No |
| Validation | Pure helpers | No |
| Preview | Surface (later) | No |
| Apply | Canonical command bus + `EditTransaction` | Yes |

Phase 5.1 defines contracts and pure helpers only. Apply is typed (`GenerationApplyResult`) but not implemented.

---

## Canonical versus plan-local IDs

- Canonical musical notes remain single-source on existing tracks.
- Plan events use branded `GenerationLocalId` values (`gen-local-…`).
- Plan-local IDs are **never** treated as `NoteId`.
- Canonical IDs are minted only at apply time via `EditingIdFactory`.
- Generation request/plan IDs are also derived from `EditingIdFactory` (no `Date.now` / `Math.random`).

---

## Deterministic seed and source fingerprint

- Strategy determinism is always `"strict"`.
- Same normalized request + same source fingerprint + same seed → same normalized plan serialization.
- `computeGenerationSourceFingerprint` hashes scope identity (sorted note/track/measure ids + positions), document id, revision, and seed.
- Rationals serialize as reduced `numerator/denominator`.
- Diagnostics are sorted by code → severity → message → entityIds.

---

## Provider-neutral boundary

`GenerationProposalProvider.propose(request, SerializableGenerationContext)` is an optional interface only.

Rules:

- No provider implementation in 5.1
- No network / API keys
- Provider output is **untrusted**
- Proposals must pass `normalizeUntrustedProviderProposal` → `normalizeGenerationPlan` / `validateGenerationPlanShape`
- Context is serializable IDs and occupancy slots — never Zustand, DOM, VexFlow, or a full mutable document

---

## Immutable source policy

- Source scopes reference existing notes / measures / tracks.
- Planning must not mutate source notes.
- Fingerprint mismatch rejects stale plans (`GENERATION_SOURCE_FINGERPRINT_MISMATCH`).
- Revision mismatch rejects via `expectedRevision` (`GENERATION_REVISION_CONFLICT`), aligned with command-bus optimistic concurrency.

---

## Non-destructive destination policy

- `existingContentPolicy` is **`requireEmpty` only** in Phase 5.
- Occupied destination slots in range → `GENERATION_DESTINATION_NOT_EMPTY`.
- No overwrite / destructive replacement policy in 5.1.

---

## Constraint normalization

`normalizeGenerationConstraints` sorts instrument id lists and rejects:

- required ∩ forbidden
- allowed ∩ forbidden
- required ∉ allowed
- empty allowed set after filtering

Destination instruments must be allowed; required instruments must appear on the destination list.

---

## Explicit Phase 5 exclusions (not 5.1)

- Musical analysis / style engines
- Note generation algorithms
- Preview UI / diff UI
- Apply / command registration for generation
- Overwrite destination policies
- Network providers / API keys
- MIDI / playback / export / collaboration
- Second score document or copied `Tracks` in results

Legacy `AiSuggestion` / `AiComposerResult` track clones are **not** this model and must not be extended as Full Score generation owners.
