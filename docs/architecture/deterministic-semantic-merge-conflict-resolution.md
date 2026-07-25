# Deterministic Semantic Merge Conflict Resolution

Phase 12 adds deterministic semantic merge conflict resolution on top of the
Phase 8–11 collaboration stack. Concurrent edit operations that cannot be
resolved by commutative replay alone are evaluated through a canonical
three-way merge planner, classified, and either auto-committed or routed into
a durable review session before the command bus advances project head.

The design deliberately separates:

- browser-safe semantic merge protocol, conflict surfaces, and client
  convergence logic;
- server-only merge evaluation, durable session state, and transactional
  commit;
- Phase 6 command-bus projection as the sole score mutation path.

Semantic merge never bypasses authorization, never mutates score state outside
the command bus, and never exposes raw operation payloads in review surfaces.

## Scope

Phase 12 delivers:

- a canonical semantic merge request, plan, and conflict graph model with
  deterministic fingerprints;
- a three-way merge engine that plans auto, noop, manual, and reject outcomes;
- structural and topology merge rules with manual resolution kinds;
- durable merge sessions, conflicts, resolutions, and operation lineage in
  PostgreSQL schema version 4;
- sequencer integration that gates commit on merge evaluation;
- a `semanticMerge` protocol extension negotiated through collaboration hello;
- UI-safe review surfaces with forbidden-token validation;
- gateway wiring, permission policy, integrity receipts, and audit events;
- rehearsal stale-source signaling when merge resolution advances head revision;
- numbered integration gates proving end-to-end deterministic merge.

## Non-goals

Phase 12 does not:

- replace Phase 8 commutative conflict resolution for disjoint edits;
- perform optimistic client-side score mutation before server ACK;
- expose raw `operation_json`, credentials, or score snapshots in review
  surfaces;
- provide merge analytics dashboards or cross-project merge templates;
- implement automatic merge for all structural/topology collisions without
  owner or `manageResolution` review where policy requires it;
- control rehearsal transport or local audio playback directly;
- ship production Redis adapters beyond test harnesses;
- add UI chrome beyond the merge review surface contract.

## Integration path

The end-to-end merge path runs entirely inside the server-authoritative
collaboration boundary:

```text
provider credential
  → CollaborationAuthenticationProvider
  → credential-free AuthenticatedCollaborationPrincipal
  → account + actor + project membership verification
  → concurrent-conflict candidate query (checkpoint-bounded replay window)
  → common-base snapshot (operation baseRevision + base fingerprint)
  → head snapshot (current revision + semantic operation footprints)
  → planSemanticThreeWayMerge (deterministic request + plan fingerprints)
  → structural/topology classification (auto | manual | structural | topology)
  → auto commit OR durable merge session open
  → manual resolution submit + revalidateManualMergeResolutionBeforeApply
  → headless command-bus projection evaluation
  → atomic Postgres transaction (project CAS + operation + merge tables)
  → operation integrity receipt (when integrity service is enabled)
  → confirmed operation broadcast + resolutionAck to originator
  → fan-out to peers that negotiated semanticMerge
  → client convergence (head revision + fingerprint + merge session state)
  → rehearsal stale-source signal when head diverges from pinned epoch
  → content-free audit events + projection recovery on commit failure
```

The ACK occurs after durable commit. If the process stops after commit and
before ACK delivery, the client retries the same operation or resolution
identifier. Repository uniqueness returns the original durable result without
applying it twice.

When semantic merge is not negotiated on a connection, the sequencer still
detects manual conflicts but returns `OPERATION_CONFLICT` instead of opening a
review session.

## Phase map

| Phase | Capability | Primary modules |
| --- | --- | --- |
| 12.1 | Canonical merge model, conflict graph, fingerprints | `src/lib/collaboration/semanticMerge/` |
| 12.2 | Deterministic three-way merge engine | `threeWayMerge.ts`, `semanticRules.ts` |
| 12.3 | Structural/topology rules and manual resolution | `structuralMerge.ts`, `topologyMerge.ts`, `manualResolution.ts` |
| 12.4 | Durable server service, gateway, sequencer wiring | `src/server/collaboration/semanticMerge/` |
| 12.5 | End-to-end integration and stress gates | `phase12SemanticMergeHarness.ts`, `phase125*.test.ts` |

## Classification

The merge engine classifies each conflict graph node by relation and produces
a session-level classification:

| Classification | Relation source | Typical outcome |
| --- | --- | --- |
| `auto` | Commutative or engine-resolvable | Commit without review session |
| `manual` | Note-level or ambiguous overlap | Review session; editor may resolve when policy allows |
| `structural` | Measure-level structural mutation | Review session; owner or `manageResolution` required |
| `topology` | Instrument/staff topology mutation | Review session; owner or `manageResolution` required |

Manual resolution kinds are canonical and never mutate score state directly:
`chooseHead`, `chooseIncoming`, `chooseExplicitReplacement`, `remapAnchor`,
`dropIncoming`, and `abortMerge`.

## Durable tables

Phase 12 extends `COLLABORATION_POSTGRES_SCHEMA_VERSION` to 4 with four merge
tables. Authentication credentials and raw score content remain absent.

### `collaboration_merge_sessions`

One row per open, resolved, or aborted merge review. Stores base and head
revision fingerprints, plan and request fingerprints, submitter identity,
classification, optimistic version, and `UNIQUE (project_id, incoming_operation_id)`
for idempotent replay.

### `collaboration_merge_conflicts`

Per-conflict durable state within a session: relation, disposition, scope and
entity labels, candidate dispositions, head/incoming operation fingerprints,
and resolution state (`pending`, `resolved`, `aborted`).

### `collaboration_merge_resolutions`

Committed manual resolution record per conflict: resolution kind, resolution
fingerprint, resolver identity, and expected project version/head fingerprint
at submit time for stale-head detection.

### `collaboration_operation_lineage`

Links applied operations to merge provenance: optional `merge_session_id` and
`plan_fingerprint` keyed by `(project_id, operation_id)`.

## Permission model

Phase 12 introduces the `manageResolution` capability on the owner role.
Editors retain `edit` but resolve structural and topology conflicts only when
`SemanticMergeServerPolicy.allowEditorNonStructuralMergeResolution` permits
non-structural manual resolution.

| Role | Review surface | Resolve structural/topology | Resolve manual (note-level) |
| --- | --- | --- | --- |
| owner | read + resolve | yes | yes |
| editor | read + resolve when policy allows | no | policy-gated |
| commenter | read only | no | no |
| viewer | read only | no | no |

Resolution submit checks `expectedProjectVersion` and
`expectedHeadFingerprint` against the current project head. Stale targets
return `MERGE_STALE_HEAD` (retryable).

## Protocol extension

Clients advertise the `semanticMerge` hello extension at version 1. Unsupported
versions disable semantic merge on that connection while preserving v1
collaboration compatibility for peers without the extension.

Semantic merge traffic travels inside `semanticMerge` wrapper frames scoped to
project and collaboration session identifiers. Inner frame types:

| Frame | Direction | Purpose |
| --- | --- | --- |
| `reviewRequired` | server → client | Merge session opened; manual review needed |
| `reviewSurface` | bidirectional | UI-safe conflict surface fetch or refresh |
| `resolutionSubmit` | client → server | Manual resolution with stale-head guards |
| `resolutionAck` | server → client | Confirmed resolution with resulting revision |

Confirmed server frames eligible for local broadcast are `reviewRequired`,
`reviewSurface`, and `resolutionAck`.

## Review surface safety rules

Review surfaces are built server-side by `buildMergeReviewSurface` and validated
before transmission. Safety rules:

- surfaces contain labels, classifications, dispositions, and fingerprints
  only — never raw operation payloads or score content;
- forbidden tokens are rejected at validation time (`password`, `secret`,
  `private_key`, `access_token`, `refresh_token`, `authorization`, `bearer`,
  `credential`, `authcontext`, `operation_json`, `payload`, `token_digest`);
- candidate dispositions are sorted canonically for deterministic comparison;
- read-only access is enforced for roles without resolve capability;
- audit metadata for merge events remains content-free (no score, snapshot,
  or credential fields).

## Rehearsal interaction

Phase 12 interoperates with Phase 11 rehearsal without granting merge resolution
direct audio control. When a merge resolution commits and advances
`headRevision` beyond the rehearsal epoch's pinned `sourceRevision`, the
resolution result sets `rehearsalStaleSource: true`.

Rehearsal peers that detect stale source pause transport per Phase 11
`STALE_SOURCE` policy. Merge resolution does not issue transport commands,
conductor lease changes, or playback bridge mutations. Rehearsal and semantic
merge extensions negotiate independently on the same hello frame.

## Persistence boundaries

| Data | Persisted | Store |
| --- | --- | --- |
| Merge sessions, conflicts, resolutions | Durable | PostgreSQL |
| Operation lineage | Durable | PostgreSQL |
| Committed operations + integrity receipts | Durable | PostgreSQL |
| Review surface payloads | Ephemeral on wire | — |
| Conflict graph proofs (full) | Ephemeral in planner | — |
| Raw score/command-bus state | Durable via existing head | Project projection |
| Rehearsal epoch pins | Ephemeral TTL | Rehearsal session store |
| Credentials / auth tokens | Never | — |

## Security, audit, and recovery

Security coordinator responsibilities extend Phase 9–11 hardening:

- rate limits for resolution submit and review surface refresh;
- replay rejection for operation IDs and merge session versions;
- optimistic concurrency on project version and merge session version;
- forbidden-token validation on all review surfaces;
- redacted operational logs.

Audit actions (all content-free):

- `merge.session.opened`
- `merge.resolution.committed`
- `merge.session.resolved`
- `merge.session.aborted`

If projection `commit()` fails after a durable merge transaction succeeds, the
server returns `INTERNAL_ERROR` with retryable semantics and requires
projection recovery — the durable head and merge session state are already
committed.

## Deployment considerations

- Apply `COLLABORATION_POSTGRES_MERGE_UP_MIGRATION` before enabling semantic
  merge in production gateways.
- Run semantic merge gateway extensions on every collaboration node that accepts
  `semanticMerge` hello traffic.
- Enable operation integrity receipts when tamper-evident replay is required.
- Keep fan-out publisher/subscriber clients separate per Phase 10 guidance.
- Monitor merge session open/resolve counters through the Phase 10 operations
  surface when instrumented.

## Test table

| Phase | File | Tests |
| --- | --- | ---: |
| 12.1 | `phase121SemanticMergeModel.test.ts` | 32 |
| 12.2 | `phase122SemanticMergeEngine.test.ts` | 40 |
| 12.3 | `phase123StructuralTopologyMerge.test.ts` | 42 |
| 12.4 | `phase124ServerSemanticMerge.test.ts` | 40 |
| 12.5 | `phase125SemanticMergeIntegrationGate.test.ts` | 60 |
| 12.5 | `phase125SemanticMergeStressGate.test.ts` | 6 |
| **Phase 12 total** | | **220** |

Focused suite before stress:

```bash
npx vitest run \
  src/lib/collaboration/__tests__/phase121SemanticMergeModel.test.ts \
  src/lib/collaboration/__tests__/phase122SemanticMergeEngine.test.ts \
  src/lib/collaboration/__tests__/phase123StructuralTopologyMerge.test.ts \
  src/server/collaboration/__tests__/phase124ServerSemanticMerge.test.ts \
  src/server/collaboration/__tests__/phase125SemanticMergeIntegrationGate.test.ts
```

Optional semantic merge stress gate:

```bash
npx vitest run \
  src/server/collaboration/__tests__/phase125SemanticMergeStressGate.test.ts
```

## Phase 11 boundary

Phase 11 rehearsal remains transport-authoritative and score-immutable. Phase
12 merge resolution may advance `editRevision` and invalidate rehearsal epoch
pins, but never controls rehearsal transport directly. Clients that negotiate
both extensions must handle `rehearsalStaleSource` convergence independently of
merge ACK delivery.

Phase 12 stops at deterministic semantic merge with durable review sessions,
content-free security, integrity receipts, and observability suitable for
production deployment hardening in later phases.
