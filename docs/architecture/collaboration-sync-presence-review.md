# Collaboration, Sync, Presence, and Review

Phase 8 adds a provider-neutral collaboration layer without creating a second
mutable score model. Canonical notation remains owned by the editing command
bus. Collaboration transports immutable bootstrap/checkpoint snapshots and
versioned operation envelopes whose edit payload is an existing
`EditTransaction`.

## Complete Phase 8 data flow

```text
canonical CommandBusHistoryState
  → immutable collaboration bootstrap snapshot
  → local EditTransaction + stable collaboration scope
  → actor vector/Lamport tick
  → canonical collaboration operation
  → bounded offline queue
  → provider-neutral transport frame
  → server sequence / acknowledgement
  → validation + permission + idempotency + conflict policy
  → rebased EditTransaction
  → executeEditTransactionWithHistory
  → normal history / EditRevision / invalidation
```

Presence and review comments run beside this flow:

```text
presence heartbeat → TTL-bounded runtime projection → never persisted
review comment     → stable score anchor → narrow collaboration persistence
```

## Phase map

| Phase | Capability | Primary modules |
| --- | --- | --- |
| 8.1 | Canonical collaboration model and immutable bootstrap | `canonicalJson.ts`, `identity.ts`, `types.ts`, `snapshot.ts` |
| 8.2 | Participants, roles, capabilities, authorization | `permissions.ts` |
| 8.3 | Lamport/vector clocks and versioned wire protocol | `clock.ts`, `operation.ts`, `protocol.ts` |
| 8.4 | Canonical edit-transaction projection and rebase | `commandBridge.ts` |
| 8.5 | Remote validation, ordering, replay, idempotency | `operationLog.ts`, `session.ts` |
| 8.6 | Deterministic concurrent conflict policy | `conflictResolution.ts` |
| 8.7 | Ephemeral presence and anchored review comments | `presence.ts`, `comments.ts` |
| 8.8 | Offline queue, retry state, checkpoints, persistence | `offlineQueue.ts`, `checkpoint.ts`, `persistence.ts` |
| 8.9 | Transport boundary, session runtime, UI status projection | `transport.ts`, `session.ts`, `surface.ts` |
| 8.10 | End-to-end architecture/integration gate | `__tests__/phase810CollaborationIntegrationGate.test.ts` |
| 8.11 | Optional pre-release stress gate | `__tests__/phase811CollaborationStressGate.test.ts` |

## 8.1 — Canonical collaboration model

`CollaborationBootstrapSnapshot` contains:

- protocol version;
- stable project identity;
- canonical `EditRevision`;
- deterministic content fingerprint;
- a deep-cloned and deep-frozen `NotationHistorySnapshot`.

The snapshot is a transfer/checkpoint artifact. It is never mutated after
creation and is not installed as a competing live store.

Canonical JSON:

- sorts object keys recursively;
- normalizes `-0`;
- rejects `NaN`, infinities, functions, symbols, bigint values, cycles, and
  non-plain objects;
- rejects `__proto__`, `constructor`, and `prototype` keys;
- omits undefined object properties and normalizes undefined array elements to
  `null`.

Fingerprints are deterministic, browser-safe content identities used for
corruption/fork detection. They are not authentication signatures.

## 8.2 — Identity and authorization

Roles:

| Role | Capabilities |
| --- | --- |
| owner | read, edit, comment, manage comments, invite, manage roles, checkpoint |
| editor | read, edit, comment, manage comments, checkpoint |
| commenter | read, comment |
| viewer | read |

Authorization occurs before an operation can enter command execution. Only an
owner may assign roles. The owner role cannot be demoted through the generic
assignment helper, preventing accidental removal of the final administrative
authority.

Authentication, invite delivery, user directories, and credential ownership
belong to a future provider/backend adapter.

## 8.3 — Clocks and protocol

Every edit operation carries:

- `actorId` and actor-local `clientSequence`;
- Lamport clock;
- immutable vector clock;
- `baseRevision`;
- normalized score scope;
- existing canonical `EditTransaction`;
- deterministic content fingerprint.

The actor's vector-clock counter must equal `clientSequence`. Vector clocks
classify two operations as `before`, `after`, `equal`, or `concurrent`.

Wire frames are versioned:

- `hello`;
- `operation`;
- `ack`;
- `presence`;
- `snapshot`;
- `error`.

Parsing is size-bounded and validates nested operation/snapshot fingerprints.
Unknown versions, frame types, invalid JSON, sequence values, and oversized
payloads are rejected before they reach session state.

## 8.4 — Command-bus bridge

Remote score edits never mutate `tracks`, score events, topology, engraving
directives, or mark state directly.

`applyCollaborationEditOperation`:

1. validates the operation;
2. authorizes the actor role;
3. verifies project identity and future-revision constraints;
4. clones and rebases the transaction's expected revision to the current
   canonical revision;
5. preserves transaction and command IDs;
6. invokes `executeEditTransactionWithHistory`.

Therefore a successful remote edit produces the same guarantees as a local
edit:

- one atomic transaction;
- one history entry;
- one `EditRevision` increment;
- standard handler validation;
- standard `ChangeSet`, domain events, and invalidation;
- exact rollback on rejection.

## 8.5 — Ordering and idempotency

Confirmed operations use a contiguous server-assigned sequence. The operation
log rejects:

- gaps;
- stale sequences;
- two operations assigned to one sequence;
- one operation ID replayed with different content or sequence.

An exact `(operationId, fingerprint, serverSequence)` retry is idempotent.

The confirmed log is bounded. When its configured capacity is exceeded, the
oldest retained entries are compacted and
`compactedThroughServerSequence` advances. The server watermark never moves
backward.

## 8.6 — Conflict policy

Conflict handling occurs only for causally concurrent operations.

| Situation | Policy |
| --- | --- |
| causally ordered | preserve causal order |
| disjoint entity/measure scopes | commute; deterministic application order |
| concurrent structural or topology overlap | quarantine for explicit review |
| delete versus concurrent update | delete dominates |
| other concurrent overlap | deterministic last-writer policy by Lamport, actor ID, operation ID |

Structural/topology conflicts are never silently merged. A quarantined local
operation remains inspectable in the offline queue with an explicit error code.

This is an operation-log policy, not a character-sequence CRDT. It is aligned
with the score's existing atomic command and stable-identity model.

## 8.7 — Presence and review

Presence contains:

- actor/session identity;
- display name and color;
- active surface/instrument/measure;
- bounded note/measure/staff selection;
- optional rational cursor anchor;
- heartbeat and expiry.

Presence uses monotonic heartbeat replacement and TTL pruning. It never enters:

- canonical notation;
- edit history or `EditRevision`;
- checkpoints;
- persisted project data.

Review comments are separate collaboration metadata anchored by stable project,
measure, staff, note, or range identities. Commenters may create/reply/edit
their own messages. Editors/owners may resolve, reopen, or manage review
threads. Resolution records actor and timestamp.

## 8.8 — Offline, checkpoint, and persistence

The offline queue:

- is capacity-bounded;
- deduplicates exact operation retries;
- rejects divergent reuse of a pending operation ID;
- records explicit attempt count, next-attempt time, and error code;
- computes bounded exponential backoff without owning timers;
- moves conflicts to a reviewable quarantine list;
- removes acknowledged operations idempotently.

`CollaborationCheckpoint` binds:

- immutable canonical bootstrap snapshot;
- confirmed server sequence;
- acknowledged vector clock;
- review comments;
- creator/time metadata;
- deterministic checkpoint fingerprint.

Persisted collaboration state is intentionally narrow:

- schema version;
- enablement;
- project identity;
- review comments;
- optional last checkpoint fingerprint.

The parser rejects runtime/auth fields including tokens, transport state,
presence, pending/offline queues, and vector clocks.

## 8.9 — Transport, session, and surface

`CollaborationTransportAdapter` is the only provider boundary:

- `connect`;
- `send`;
- `close`;
- `subscribe`;
- connection status.

The core contains no concrete WebSocket, `fetch`, cloud URL, SDK, credential
store, timer, or reconnect loop. A deterministic in-memory adapter supports
tests and headless integration.

`CollaborationSessionState` coordinates:

- local identity and participant roster;
- connection state;
- clocks;
- confirmed operation log;
- offline/quarantine queues;
- confirmed remote applications awaiting command-bus completion;
- presence;
- comments;
- policy and diagnostics.

It never applies notation. The session returns `operationToApply`, and the host
passes that operation to the command-bus bridge. A confirmed remote operation
remains in `remoteApplications` until the host reports `applied`/`noop`.
Duplicate server delivery retries unfinished applications; a rejected
command-bus application moves the operation to quarantine instead of losing it.

The surface controller projects only UI-safe status:

- offline/synced/pending/conflict;
- participant/presence counts;
- pending/quarantine counts;
- open comment count;
- last server sequence;
- local edit/comment capability.

It contains no network or score-mutation logic and exposes a stable server
snapshot for hydration.

## Persistence and isolation

Phase 8 does not couple collaboration to:

- playback transport, scheduler, mixer, samples, or plugins;
- MusicXML, MIDI, PDF, publication packaging, or export jobs;
- automatic generation/provider logic;
- engraving geometry/render caches;
- UI selection history;
- legacy theme version manager.

Only command-bus application changes canonical notation. Presence, connection,
pending retry, and transport state are runtime-only.

## Security and trust boundaries

The core enforces structural safety, limits, authorization policy, canonical
serialization, fingerprints, project scope, and replay/fork detection.

A production provider remains responsible for:

- authenticated actor identity;
- authorization claims and server-side enforcement;
- encrypted transport;
- invitation/link lifecycle;
- durable operation/checkpoint storage;
- server sequence assignment;
- rate limiting and abuse controls;
- cryptographic signing when required.

Client-side role checks are defense in depth and user feedback, not a
replacement for server authorization.

## Gates

| Gate | Cases |
| --- | ---: |
| Phase 8.1 canonical model | 29 |
| Phase 8.2–8.3 identity/permissions/clocks/protocol | 35 |
| Phase 8.4–8.6 command/order/conflict/session | 42 |
| Phase 8.7–8.9 presence/review/offline/checkpoint/surface | 50 |
| Phase 8.10 integration and architecture | 70 |
| Phase 8.11 optional stress | 6 |
| Total Phase 8 | 232 |

Stress command:

```bash
npm run test:collaboration-stress
```

The stress gate covers 5,000 canonical operations, a 10,000-operation bounded
confirmed log, 20,000 conflict decisions, 2,000 offline acknowledgements, 1,000
presence records, and 1,000 protocol round trips.

## Deferred beyond Phase 8

- concrete hosted collaboration backend;
- production WebSocket/WebTransport implementation;
- account authentication, invitations, and share links;
- durable server database/object storage;
- cryptographic signatures and key rotation;
- cross-project federation;
- live synchronized playback clock;
- binary delta compression;
- native OS collaboration notifications;
- automatic semantic merge of concurrent structural/topology edits.
