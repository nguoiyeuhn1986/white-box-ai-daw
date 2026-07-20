# Full Score Generation Model

**Status:** Phase 5.1–5.10 complete
**Module:** `src/lib/fullScoreGeneration/`
**Architecture summary:** [automatic-full-score-generator.md](./automatic-full-score-generator.md)
**Gates:**
- `src/lib/fullScoreGeneration/__tests__/phase51CanonicalFullScoreGenerationModel.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase52DeterministicMusicalSourceAnalysis.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase53OrchestralRoleInstrumentAssignmentPlanner.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase54RegisterRangePlayabilityPlanning.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase55VoiceLeadingDoublingPlanner.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase56TextureDensitySectionOrchestrationPlanner.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase57RhythmArticulationDynamicProjection.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase58FullScoreGenerationApplyTransaction.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase59ValidationRepairPreviewWorkflow.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase510GenerationSurfaceActivation.test.ts`
- `src/lib/fullScoreGeneration/__tests__/phase510AutomaticFullScoreGeneratorIntegrationGate.test.ts`

---

## Lifecycle

```
request → analysis → role assignment → register/playability → voicing → texture → notation projection → plan → validation → preview → apply
```

| Stage | Owner | Mutates score? |
|-------|-------|----------------|
| Request | Caller / UI (later) | No |
| Analysis | `analyzeGenerationSource` (Phase 5.2) | No |
| Role assignment | `planInstrumentAssignments` (Phase 5.3) | No |
| Register / playability | `planRegisterPlacement` (Phase 5.4) | No |
| Voicing / doubling | `planOrchestralVoicing` (Phase 5.5) | No |
| Texture / density | `planOrchestrationTexture` (Phase 5.6) | No |
| Notation projection | `planNotationProjection` (Phase 5.7) | No |
| Plan | Generator / provider proposal (normalized) | No |
| Validation | `validateFullScoreGenerationPlan` (Phase 5.9) | No |
| Preview / repair | Workflow session + overlay projection (Phase 5.9) | No |
| Apply | `applyFullScoreGenerationPlan` / `APPLY_FULL_SCORE_GENERATION_PLAN_V1` (Phase 5.8), only via `applyApprovedPlan` in 5.9 | Yes |

Phase 5.1–5.7 define contracts and pure planners only. Phase 5.8 applies one validated plan through a single atomic `EditTransaction`. Phase 5.9 adds validation, explicit repairs, and a mutation-free preview workflow before apply.

---

## Musical source analysis (Phase 5.2)

`analyzeGenerationSource` converts immutable serializable projections into `GenerationSourceAnalysis`.

Input (`SerializableGenerationAnalysisInput`) includes:

- selected / ranged canonical notes (IDs, Rational onset/duration, spelling)
- voice/staff routing per note
- measure order + timeline topology (Phase 3F meter-aware utilities)
- normalized constraints + source fingerprint + seed
- optional score key and cadence markers

Output describes:

- note inventory, onset/harmonic slices, melodic lines, phrase segments
- bass/melody/inner-voice **candidates** (multiple when ambiguous — never silent single pick)
- rhythmic/density/register/texture profiles
- pitch-class inventory
- resolved constraints and diagnostics

Rules:

- No store, DOM, VexFlow, pixels, MIDI ticks, or float quantization
- No instrument assignment, note generation, or score mutation
- Every analyzed object carries `sourceNoteIds` provenance
- Ambiguous melody/bass/harmony retains multiple candidates + confidence
- Stale `sourceFingerprint` → `GENERATION_ANALYSIS_SOURCE_STALE`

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

## Instrument role assignment (Phase 5.3)

`planInstrumentAssignments` maps analyzed roles onto eligible destination instruments.

### Roles

`primaryMelody`, `secondaryMelody`, `countermelody`, `bass`, `harmonicSupport`,
`sustainedPad`, `rhythmicAccompaniment`, `ostinato`, `punctuation`,
`percussionPulse`, `colorDoubling`.

### Deterministic precedence

Candidates are scored and sorted by:

1. required instruments
2. strategy-preferred instruments
3. role compatibility
4. capability compatibility
5. family balance (under-represented families favored)
6. source register affinity
7. destination availability (not already assigned)
8. canonical `scoreOrder` (lower first)
9. stable `InstrumentId` lexicographic tie-break

Object iteration order is never used.

### Texture budgets

| Profile | maxInstruments | maxDoublingPerRole | color | secondary lines |
|---------|----------------|--------------------|-------|-----------------|
| transparent | 3 | 1 | no | no |
| chamber | 5 | 1 | no | yes |
| balanced | 8 | 2 | yes | yes |
| symphonic | 14 | 3 | yes | yes |
| tutti | 24 | 4 | yes | yes |

Texture never overrides capability / constraint / playability gates.

### Doubling

Multiple instruments may share a role via `doublingGroupId`. Exact octave/voicing is planned in Phase 5.5; note generation remains later.

### Failure policy

- Required roles that cannot be filled → `rejected` + `GENERATION_REQUIRED_ROLE_UNASSIGNED`
- Optional color roles may remain unassigned with `GENERATION_ROLE_UNASSIGNED`
- No silent omission of required roles

---

## Register, range, and playability (Phase 5.4)

`planRegisterPlacement` resolves sounding/written registers for each role assignment.

### Pitch policy

- Canonical proposed pitches remain **concert/sounding**
- Written pitch is derived via Phase 4 transposition (`writtenPitchFromConcert`)
- Octave displacement is explicit; source pitch is never mutated
- Pitch-class and melody-contour preservation are constraint-driven
- No semitone-only spelling rewrite

### Range policies

| Policy | Hard ceiling | Soft preference |
|--------|--------------|-----------------|
| conservative | preferred | preferred |
| idiomatic | absolute | preferred |
| extended | absolute (never beyond) | extended / preferred |

### Playability

Conservative checks: absolute/preferred range, polyphony (chordal only), chord span, melodic leaps, repeated-note density, paired-staff routing, unpitched percussion exclusion.

Unknown capability → conservative rejection. Melodic vs chordal realization is explicit (`realization`).

### Selection

Candidates at octave displacements `{0,±1,±2}` are scored (preferred fit, contour, displacement penalty, affinity, collision, role) and selected deterministically. Unsafe material yields blockers + optional explicit octave repair proposals — never silent clamping.

---

## Voice-leading and doubling (Phase 5.5)

`planOrchestralVoicing` resolves exact proposed concert pitches and doubling relationships for assigned roles.

### Inputs

Source analysis slices, role assignments, register candidates / preferred pitches, generation constraints, style/texture strategy references, and score key/meter context. No rendered spacing or playback data.

### Rule profiles

| Profile | Parallel P8 | Parallel P5 | LT doubling | Spacing bias |
|---------|-------------|-------------|-------------|--------------|
| `classicalConservative` | forbid | forbid | forbid | close |
| `cinematicBalanced` | allow | allow | allow | open |
| `openOrchestral` | allow | forbid | forbid | open |

Profiles are explicit configuration — not a single global harmony style.

### Doubling

Distinguishes unison, octave, harmonic, color, and section reinforcement. Every doubled pitch retains source provenance. Honors max simultaneous parts, instrument capabilities, density/texture, divisi permission, and mono/poly capability.

### Search

Bounded deterministic cartesian search over octave displacements: explicit `maxCandidates`, stable ordering/scoring, no random fallback, timeout-independent. Exhausted budget → `GENERATION_SEARCH_BUDGET_EXHAUSTED`.

### Preservation

- `preserveSourceMelody` — melody pitch class/order fixed; octave displacement only when allowed
- `preserveSourceRhythm` — rhythm unchanged when true (voicing does not rewrite durations)
- `preserveSourcePitchClasses` — harmonic fill from authorized pitch classes only

### Outputs

`VoicingPlan` with `VoicingSlicePlan` / `ProposedVoicePitch` / `GeneratedLinePlan` and diagnostics. No canonical note creation.

---

## Texture, density, and section orchestration (Phase 5.6)

`planOrchestrationTexture` schedules when role assignments are active over Rational time without changing source music.

### Block boundaries

Derived from phrase segments, rests, meter/tempo changes, harmonic rhythm, density changes, and explicit user range boundaries — never rendered systems/pages.

### Density

Density targets count proposed independent musical lines (not raw note count). Caps respect texture-profile budgets, `maximumSimultaneousParts`, source peak lines, required roles, and melody audibility. Instruments are not activated solely because they exist.

### Family balance

Deterministic preferred shares across woodwinds, brass, percussion, keyboards, harp, strings, and choir (choir only when the registry explicitly supports it). Preference only — never invents unsafe material.

### Entrances / releases

Transitions record entering/releasing assignments with kinds: immediate, gradual, antiphonal exchange, tutti arrival, release, reinforcement. Continuity is preferred to limit instrument churn.

### Section semantics

May propose Phase 4 `divisi` / `a2` / `solo` / `tutti` / `unison` directives when capability + `allowDivisi` + explicit lanes allow. Canonical directives are created only during apply.

### Outputs

`OrchestrationTexturePlan` with blocks, transitions, optional proposed section directives, and diagnostics. No articulations/dynamics projection and no canonical events.

---

## Rhythm, articulation, and dynamic projection (Phase 5.7)

`planNotationProjection` converts approved voicing/texture/source material into a complete **non-canonical** notation plan.

### Proposed events / marks

- `ProposedGeneratedNote` — plan-local note with assignment, routing, Rational onset/duration, concert pitch, role, source refs
- `ProposedGeneratedMark` — articulation | dynamic | hairpin | expression text | section-mode span

Marks reference plan-local note IDs or staff/time Rational anchors. Provenance is `preserved` | `adapted` | `newlyProposed`.

### Rhythm

When `preserveSourceRhythm` is true: onset/duration copy source exactly (no quantization, shortening, or deletion repair). Rhythm adaptation beyond identity is rejected in this phase. Exact Rational arithmetic; measure overflow is an error; no automatic measure creation.

### Articulations / dynamics / expression

- Source articulations preserved when compatible; role policy may propose named kinds only
- Dynamics/hairpins are notation-only (no velocity/playback); one dynamic per exact staff/time lane; hairpin start precedes end; overlaps rejected
- Expression text limited to approved plain strings (`solo`, `a2`, `div.`, `unis.`, `tutti`, `arco`, `pizz.`); arco/pizz. only when strategy permits

### Validation

Destination measures/tracks/staves/voices must exist; notes fit measures; no destination collisions; unique local IDs; no dangling mark targets; pitches in range.

### Outputs

`NotationProjectionPlan` — not applied to the score. Canonical IDs are minted only in Phase 5.8 apply.

---

## Apply transaction (Phase 5.8)

`applyFullScoreGenerationPlan` converts one validated `ApplyableFullScoreGenerationPlan` into canonical score mutations.

### Command

- `APPLY_FULL_SCORE_GENERATION_PLAN_V1` (also listed in `policy.ts` / `FULL_SCORE_GENERATION_SURFACE_ALLOWLIST`)
- Payload: `plan`, `expectedRevision`, `sourceFingerprint`, `applyPolicy: "requireEmptyDestination"`
- Surfaces: `headless`, `fullScore`, `currentPart`
- Generator version stamped into provenance: `FULL_SCORE_GENERATION_GENERATOR_VERSION` (`"5.8.0"`)

No overwrite or merge-with-existing-content policies.

### Preflight (reject entire apply on any failure)

Revalidates request/plan IDs, expected revision, source fingerprint, source note existence/unchanged snapshots, destination emptiness under `requireEmptyDestination`, unique local IDs, mark references, unsupported durations, and plan status (`planned` | `valid`).

Key apply diagnostic codes:

| Code | When |
|------|------|
| `GENERATION_APPLY_REVISION_CONFLICT` | `expectedRevision` ≠ live revision |
| `GENERATION_SOURCE_FINGERPRINT_MISMATCH` | request/plan/live fingerprint disagree |
| `GENERATION_SOURCE_NOT_FOUND` | source note missing from live fingerprints |
| `GENERATION_APPLY_SOURCE_CHANGED` | source note content fingerprint changed |
| `GENERATION_APPLY_DESTINATION_CHANGED` | destination not empty under `requireEmptyDestination` |
| `GENERATION_APPLY_DURATION_UNSUPPORTED` | rational duration cannot map to Full Score input duration |
| `GENERATION_APPLY_ATOMIC_ROLLBACK` / `GENERATION_APPLY_COMMAND_REJECTED` | child command failure after mint/compile |

### ID minting

Only after successful preflight, via `EditingIdFactory`:

- Canonical `NoteId` values (deterministic sorted localId order)
- Relation / mark / section-span IDs as compiled child commands require
- `localId → canonicalId` map returned on success
- Plan-local IDs never enter tracks / routing

Rejected preflight paths mint nothing. Undo/Redo restore exact IDs from history snapshots; Redo does not rerun generation or remint.

### Provenance and immutability

On successful apply, narrow `AppliedGenerationProvenance` is stored on `CommandBusHistoryState.appliedGenerationProvenance` keyed by canonical `NoteId`:

- `planId`, `requestId`, `sourceFingerprint`, `sourceRefs`, `generatorVersion`
- Never stores full analysis, provider payloads, or MIDI/playback data

Source notes and unrelated destination notes are guarded (`applyImmutability.ts`). Note-only apply does not mutate `scoreTopology`. The applied `GenerationApplyResult` includes post-apply `state: CommandBusHistoryState` for callers and undo tests.

### Compilation

Plan compiles into existing canonical child commands (`INSERT_FULL_SCORE_NOTE/CHORD`, articulations, dynamics, hairpins, expression text, section-mode spans). Child validators are not bypassed. The generator never mutates the store directly. Apply modules stay free of React / Zustand / MIDI / playback.

### Atomicity and ChangeSet

Successful apply yields exactly:

1 generation command · 1 `EditTransaction` · 1 history entry · 1 `EditRevision` increment · 1 merged `ChangeSet` · 1 canonical ID map

Any child failure rolls back to the pre-apply state reference (no history commit). Merged ChangeSet sets `structuralChange: false` for note/mark applies and includes orchestral semantics `partProjectionChanged` + `scoreGeometryChanged` so `deriveEditInvalidationPlan` can invalidate precisely without forcing topology rebuild when system mapping is reliable.

---

## Validation, repair, and preview workflow (Phase 5.9)

Safe workflow before apply:

```
plan → validation report → explicit repairs → repaired preview → user approval → apply
```

### Severity

`GenerationDiagnosticSeverity`: `info` | `warning` | `repairRequired` | `fatal` | `error`

- `error` is legacy and treated as fatal for blocking (`isFatalGenerationSeverity`)
- Blocking approval: fatal | error | repairRequired (`isBlockingApprovalSeverity`)
- Sort ranks: fatal/error = 0, repairRequired = 1, warning = 2, info = 3
- `requireClean` warning policy blocks `applyEnabled` while warnings remain; `allowWarnings` permits apply with warnings only

### Validation

`validateFullScoreGenerationPlan` composes existing helpers (request, destination, range catalog, rational durations, projection diagnostics, synthetic apply feasibility). It never mutates the plan, never mints canonical IDs, and never reimplements voicing/register/texture planners.

Returns `GenerationValidationReport` with `status`, frozen `plan`, sorted `diagnostics`, explicit `repairs`, and `applyEnabled`.

### Explicit repairs

`proposeRepairsFromDiagnostics` / `applyGenerationRepairs` produce user-selected immutable plan versions (`GenerationPlanVersion`). Allowed kinds: register shift, octave displacement, remove optional doubling, reassign instrument, reduce density, revoice chord, shorten unsupported span, remove unsupported optional mark.

Never proposed: source-note deletion, destination overwrite (those emit fatal `GENERATION_REPAIR_SOURCE_DELETE_FORBIDDEN` / `GENERATION_REPAIR_DESTINATION_OVERWRITE_FORBIDDEN`).

### Preview

`GenerationPreview` additions are plan-local only (`GenerationLocalId`). No DOM/SVG/VexFlow/xy geometry and no pre-minted canonical `NoteId`. `projectPreviewForView` is view-invariant under zoom and Page/Continuous layout.

### Workflow session

`generationWorkflow` session API: create → inspect diagnostics → select/reject repairs → regenerate repaired plan → approve → `applyApprovedPlan` (sole 5.9 call site for apply). Cancel clears preview; canonical edit marks stale and disables apply while preserving the old plan for inspection. Approve does not mutate the score.

### Phase 5.9 diagnostic codes

`GENERATION_VALIDATION_FAILED`, `GENERATION_REPAIR_REQUIRED`, `GENERATION_REPAIR_UNSUPPORTED`, `GENERATION_REPAIR_SOURCE_DELETE_FORBIDDEN`, `GENERATION_REPAIR_DESTINATION_OVERWRITE_FORBIDDEN`, `GENERATION_PREVIEW_STALE`, `GENERATION_PREVIEW_APPLY_DISABLED`, `GENERATION_WORKFLOW_NOT_APPROVED`, `GENERATION_WARNING_POLICY_BLOCKED`.

---

## Explicit Phase 5 exclusions (deferred beyond 5.10)

- Rich Inspector / diff chrome polish beyond compact surface activation
- Overwrite destination policies
- Network providers / API keys
- MIDI / playback / export / collaboration
- Second score document or copied `Tracks` in results
- Automatic (non-user-selected) repairs

Phase 5.10 activates the compact Full Score generation surface, persistence boundary for narrow provenance, and the integration architecture gate. See [automatic-full-score-generator.md](./automatic-full-score-generator.md).

Legacy `AiSuggestion` / `AiComposerResult` track clones are **not** this model and must not be extended as Full Score generation owners.
