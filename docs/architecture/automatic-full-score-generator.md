# Automatic Full Score Generator

**Status:** Phase 5.1–5.10 complete
**Module:** `src/lib/fullScoreGeneration/`
**Companion:** [full-score-generation-model.md](./full-score-generation-model.md)

---

## Complete Phase 5 lifecycle

```
request
→ analysis
→ role assignment
→ range / playability planning
→ voicing / doubling
→ texture / density planning
→ notation projection
→ validation / explicit repair
→ preview (session overlay)
→ atomic apply (APPLY_FULL_SCORE_GENERATION_PLAN_V1)
```

| Stage | Owner | Mutates score? |
|-------|-------|----------------|
| Request | UI / session adapter | No |
| Analysis | `analyzeGenerationSource` | No |
| Role assignment | `planInstrumentAssignments` | No |
| Register / playability | `planRegisterPlacement` | No |
| Voicing | `planOrchestralVoicing` | No |
| Texture | `planOrchestrationTexture` | No |
| Notation projection | `planNotationProjection` | No |
| Validation / repair | Phase 5.9 workflow | No |
| Preview | Session overlay | No |
| Apply | `applyApprovedPlan` → apply command | Yes (one history entry) |

---

## Source immutability

- Source notes are never deleted, overwritten, or silently rewritten during planning or apply.
- Apply guards live in `applyImmutability.ts` and fingerprint checks.
- Destination policy remains `requireEmpty` — no silent destination overwrite.
- No silent pitch clamping; out-of-range material becomes diagnostics / explicit repairs.

---

## Request / analysis / plan separation

- **Request** — serializable intent (source, destination, constraints, seed).
- **Analysis** — deterministic musical description of the source (candidates, slices, density).
- **Plan** — non-canonical proposed events/marks with `GenerationLocalId` values only.
- Plans never embed a second score document or copied `Tracks`.

---

## Deterministic planning

- Strategy determinism is always `"strict"`.
- Same normalized request + source fingerprint + seed → same normalized plan serialization.
- Rationals stay exact; no float quantization or MIDI-tick planning.

---

## Role and instrument assignment

`planInstrumentAssignments` maps analysis role candidates onto existing canonical instruments under texture profile budgets (transparent → tutti), required/forbidden instruments, and maximum simultaneous parts. Failures are explicit diagnostics — never silent drops of required roles.

---

## Range / playability validation

`planRegisterPlacement` + instrument range catalog enforce absolute/preferred/extended ranges, monophonic limits, paired-staff piano/harp routing, and octave-transposing written pitch. Repairs are explicit octave / register proposals.

---

## Voice-leading and texture planning

- Voicing: classical / cinematic rule profiles, common-tone retention, crossing / collision handling, bounded search.
- Texture: phrase-aware blocks, density limits, family balance, churn prevention, explicit divisi proposals.

---

## Notation projection

Projects Rational onsets/durations, staff/voice routing, articulations, dynamics, hairpins, and approved expression/section text. Mark references stay plan-local; destination overflow is rejected.

---

## Explicit repair workflow

```
plan → validation report → repair proposals → user selection → regenerated preview → approve → apply
```

Never proposed: source-note deletion, destination overwrite. Severity: `info` | `warning` | `repairRequired` | `fatal` | legacy `error`.

---

## Preview overlay boundary

- Preview additions use plan-local IDs only.
- No DOM / SVG / VexFlow / pixel geometry in generation core.
- `projectPreviewForView` is zoom- and Page/Continuous-invariant for addition identity.
- Preview / repair / cancel never push musical history or bump `EditRevision`.

---

## Atomic apply transaction

Successful apply yields exactly:

1 generation command · 1 `EditTransaction` · 1 history entry · 1 revision increment · 1 merged `ChangeSet` · 1 local→canonical ID map

Undo removes generated content and narrow provenance; Redo restores exact IDs without re-running planners.

---

## ID and history policies

| Operation | History | Revision |
|-----------|---------|----------|
| Planning / analysis | 0 | unchanged |
| Repair selection / regenerate | 0 | unchanged |
| Preview / cancel | 0 | unchanged |
| Successful apply | 1 | +1 |

Canonical `NoteId` values are minted only inside successful apply via `EditingIdFactory`.

---

## Provider isolation

- `GenerationProposalProvider` is an optional interface only — no concrete network provider in core.
- Provider output is normalized (`normalizeUntrustedProviderProposal`) and must pass the same validation path.
- No API keys, `fetch`, or vendor SDKs in `fullScoreGeneration`.

---

## Surface activation (Phase 5.10)

- UI catalog / surface policy / keyboard policy / ephemeral session adapter under `src/lib/fullScoreGeneration/`.
- Compact menu: `FullScoreGenerationMenuSection` wired into Full Score context menu.
- Current Part (`layoutMode !== "full"`) cannot initiate generation by default.
- Only `APPLY_FULL_SCORE_GENERATION_PLAN_V1` is in the musical mutation allowlist (exact match).
- Session actions use `SESSION_*` command types that are intentionally not allowlisted.

---

## Persistence boundary

Canonical save/load may keep:

- applied notes / marks
- narrow `appliedGenerationProvenance`
- section semantics created by apply

Must not persist: active preview, provider payload, analysis cache, repair UI state, plan-local IDs after apply (except via narrow provenance), workflow session.

`snapshotNotationHistory` in `useMusicStore` round-trips `appliedGenerationProvenance` when present on the snapshot input.

---

## Deferred capabilities (not Phase 5)

- Overwrite-destination apply policies
- Network AI providers / API keys
- Rich diff / Inspector chrome polish beyond compact activation
- MIDI / playback / sample libraries / MusicXML-PDF export / collaboration
- Phase 6 product features

---

## Gates

- `src/lib/fullScoreGeneration/__tests__/phase510GenerationSurfaceActivation.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase510AutomaticFullScoreGeneratorIntegrationGate.test.ts`
