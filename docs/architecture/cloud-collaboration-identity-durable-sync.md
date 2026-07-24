# Cloud Collaboration, Identity, and Durable Sync

Phase 9 turns the provider-neutral Phase 8 collaboration model into an
authenticated, server-authoritative, durable collaboration provider core.

The implementation deliberately separates:

- browser-safe collaboration protocol and session logic;
- server-only identity, authorization, sequencing, and persistence;
- deploy-time authentication, SQL connection, and long-lived socket hosting.

No client claim is authoritative. Account identity, membership, role, server
sequence, project head, checkpoint watermark, and audit records belong to the
server boundary.

## Complete data flow

```text
provider credential
  → CollaborationAuthenticationProvider
  → credential-free AuthenticatedCollaborationPrincipal
  → account + actor + project membership verification
  → frame and operation validation
  → server role/capability authorization
  → concurrent-conflict candidate query
  → headless canonical command-bus evaluation
  → atomic project-head CAS + operation + audit commit
  → authoritative projection installation
  → confirmed operation broadcast
  → ACK to originating session
```

The ACK occurs after durable commit. If the process stops after the commit and
before ACK delivery, the client retries the same operation ID. Repository
uniqueness returns the original durable result without applying it twice.

## Phase map

| Phase | Capability | Primary modules |
| --- | --- | --- |
| 9.1 | Server identities, trust boundary, policies | `src/server/collaboration/types.ts`, `identity.ts` |
| 9.2 | Authentication and authoritative access | `auth.ts`, `access.ts` |
| 9.3 | Projects, memberships, roles, invitations | `projects.ts`, `invitations.ts` |
| 9.4 | Durable repository and reference SQL schema | `repository.ts`, `postgresSchema.ts` |
| 9.5 | Headless projection, sequencing, checkpoint/recovery | `projection.ts`, `sequencer.ts`, `checkpoints.ts` |
| 9.6 | Provider-neutral realtime gateway | `gateway.ts` |
| 9.7 | Browser WebSocket transport and durable outbox | `webSocketTransport.ts`, `durableOutbox.ts` |
| 9.8 | UI-safe production collaboration projection | `productionSurface.ts` |
| 9.9 | Rate limiting, origin policy, redaction, metrics | `security.ts`, `observability.ts` |
| 9.10 | Numbered integration/architecture gate | `phase910CloudCollaborationIntegrationGate.test.ts` |
| 9.11 | Optional provider stress gate | `phase911CloudCollaborationStressGate.test.ts` |

## 9.1 — Server identity and trust

Protocol actors and authenticated accounts are different identities:

```text
accountId      provider-owned human/account identity
actorId        stable collaboration operation author
authSessionId  revocable provider authentication session
sessionId      one realtime collaboration connection/session
```

The server accepts an operation only when:

1. the authentication principal is current;
2. its account is a project member;
3. its actor matches the member actor;
4. the operation actor matches the principal actor;
5. the durable member role has the required capability.

Display names and actor fields sent in protocol payloads never establish
identity.

## 9.2 — Authentication boundary

`CollaborationAuthenticationProvider` accepts a provider credential and
returns a credential-free principal.

The core does not:

- decode a specific vendor token;
- persist access/refresh tokens;
- place credentials in protocol frames;
- expose credentials to UI surfaces;
- log cookies or authorization headers.

The included in-memory provider is deterministic test/development
infrastructure. A deployment supplies a provider that verifies its signed
session or short-lived credential and returns the same principal contract.

## 9.3 — Projects, memberships, and invitations

Projects use compare-and-swap versions and retain:

- owner account;
- active/archived status;
- canonical score revision/fingerprint;
- last durable server sequence;
- last checkpoint sequence;
- timestamps and record version.

Project creation and its first owner membership are atomic.

Role mutations:

- require an authenticated owner;
- cannot use the generic role workflow to demote an owner;
- cannot remove the final owner;
- take effect on the next server request/frame because authorization reads the
  durable membership again.

Invitation secrets:

- use 32 cryptographically random bytes;
- are returned once;
- are stored only as SHA-256 digests;
- use constant-time digest comparison;
- have an expiry and explicit revocation state;
- cannot grant owner role;
- are accepted atomically with member creation.

## 9.4 — Durable repository and PostgreSQL schema

`CollaborationDurableRepository` defines the provider boundary. Its most
important method is `commitOperation`, which must atomically:

1. compare project record version;
2. compare last server sequence;
3. insert the unique operation;
4. update revision/fingerprint/sequence;
5. insert the audit event.

The in-memory repository models these semantics for deterministic tests. It is
not described as process-restart durable storage.

The PostgreSQL reference migration defines:

- `collaboration_projects`;
- `collaboration_members`;
- `collaboration_invites`;
- `collaboration_operations`;
- `collaboration_checkpoints`;
- `collaboration_comment_threads`;
- `collaboration_audit_events`.

Required database uniqueness:

```text
(project_id, server_sequence)
(project_id, operation_id)
(project_id, actor_id, client_sequence)
```

Credentials and presence are absent from the schema.

## 9.5 — Authoritative sequencing and recovery

`AuthoritativeCollaborationProjection` evaluates score edits against a
headless command-bus state.

Evaluation uses an isolated history adapter. It returns a candidate state but
does not install that state. The sequencer:

1. validates and authorizes the operation;
2. detects exact retry or divergent ID/sequence reuse;
3. queries concurrent overlapping conflict candidates;
4. applies Phase 8 deterministic conflict policy;
5. evaluates accepted edit transactions through
   `applyCollaborationEditOperation`;
6. commits operation/project/audit atomically;
7. installs the projection candidate;
8. returns the confirmed record.

Non-score collaboration operations are sequenced without changing score
revision or fingerprint.

Manual structural/topology conflicts receive no server sequence. They remain
review work and are never silently merged.

Checkpoint creation requires:

- `checkpoint` capability;
- a contiguous durable operation range;
- authoritative snapshot revision/fingerprint equal to the durable project
  head;
- valid canonical checkpoint fingerprint.

Operation compaction occurs only after checkpoint commit succeeds.

Recovery returns either:

```text
operations after client watermark
```

or, when the watermark is behind compaction:

```text
latest checkpoint + operations after checkpoint
```

The recovery plan must end exactly at the current project sequence.

## 9.6 — Realtime gateway

`CollaborationRealtimeGateway` is independent of a concrete socket library. A
long-lived Node process adapts its socket implementation to
`CollaborationGatewayPeer`.

The gateway owns:

- credential verification at open;
- project read authorization;
- connection capacity;
- session replacement on reconnect;
- checkpoint/operation replay;
- protocol parsing and frame-size limits;
- operation rate limits;
- authoritative sequencing;
- confirmed broadcast and ACK;
- ephemeral authenticated presence;
- explicit presence expiry sweep;
- safe close reasons and audit lifecycle.

Client frames may send only:

- edit/comment operation;
- presence.

Hello is accepted during connection open. ACK, error, snapshot, and
server-sequenced operation frames are server-owned.

The gateway contains no concrete `WebSocket` constructor. This prevents the
core from depending on a specific process manager, socket package, or cloud
host.

## 9.7 — Browser transport and durable outbox

`createWebSocketCollaborationTransport` implements the Phase 8 transport
interface using an injectable WebSocket factory.

It provides:

- secure endpoint validation (`wss`, with `ws` limited to localhost);
- scoped hello/resume;
- versioned frame parsing;
- backpressure rejection;
- bounded exponential reconnect with jitter;
- terminal explicit close;
- no credential serialization.

Authentication is expected through a secure same-site cookie or a short-lived
handshake mechanism owned by the endpoint/factory.

The durable outbox is stored separately from `PersistedScoreProject`.

- It stores canonical operations and retry metadata only.
- It reuses the original operation ID.
- Divergent key reuse is rejected.
- ACK removal is idempotent.
- Sign-out clears actor-scoped entries.
- It never accepts an auth/token/cookie field.

The in-memory implementation supports tests. The IndexedDB implementation
survives browser reload without polluting portable score files.

## 9.8 — UI surface boundary

`ProductionCollaborationSurface` projects:

- sync announcement;
- online/offline members;
- role and permitted management actions;
- open comment threads;
- explicit conflict actions.

Conflict actions are:

- discard;
- retry on latest revision;
- open manual editor.

This projection contains no network, repository, credential, or score-mutation
logic. Components can render it without gaining authority over canonical
state.

## 9.9 — Security and operations

Included primitives cover:

- exact normalized-origin allowlists;
- per-key fixed-window operation limits;
- close-reason sanitation;
- metadata redaction;
- content-free counters;
- bounded ACK latency summaries;
- bounded recent operational events.

Sensitive metadata keys include credentials, cookies, tokens, secrets, score
content, notation content, and payloads.

Audit events retain IDs, action, time, role/disposition, counts, and sequence
information. They do not retain command transactions or score content.

## Deployment wiring

A production deployment still chooses and wires:

- authentication provider;
- PostgreSQL connection/pool implementing the repository contract;
- database migration runner;
- long-lived WebSocket process/library;
- TLS termination and allowed origins;
- process supervision and multi-instance fan-out;
- secrets management;
- backup schedule and restore drills;
- metrics/log exporters.

The collaboration gateway should run in a long-lived process. Next.js Route
Handlers may proxy ordinary HTTP project/invitation requests, but a
serverless/lambda Route Handler must not be assumed to support a persistent
WebSocket connection.

Recommended deployment sequence:

1. apply and verify schema migration;
2. configure auth verification and allowed origins;
3. start one gateway instance with repository adapter;
4. run recovery/replay smoke test;
5. enable invitations for an internal project;
6. inspect rejected-operation and reconnect metrics;
7. enable multiple gateway instances/fan-out;
8. execute backup restore and stress gates;
9. expand rollout.

## Gates

| Gate | Cases |
| --- | ---: |
| Phase 9.1–9.4 server foundation | 26 |
| Phase 9.5–9.6 sequencing/gateway | 26 |
| Phase 9.7–9.9 provider/surface/security | 29 |
| Phase 9.10 integration/architecture | 70 |
| Phase 9.11 optional stress | 6 |
| Total Phase 9 | 157 |

Stress command:

```bash
npm run test:collaboration-provider-stress
```

The optional stress gate covers:

- 1,000 contiguous canonical operations;
- 250 concurrent submissions;
- 50 authenticated realtime sessions;
- checkpoint plus 100-operation recovery;
- 5,000 durable outbox records;
- 20,000 rate-limit decisions.

## Isolation

Phase 9 does not couple server collaboration to:

- playback clock, scheduler, mixer, samples, or plugins;
- MusicXML, MIDI, PDF, publication packages, or export jobs;
- automatic generation or AI provider logic;
- engraving render caches;
- UI selection history;
- portable project authentication data.

Only the headless canonical command bridge evaluates score mutations.

## Deferred beyond the provider core

- a vendor-specific authentication implementation;
- a concrete PostgreSQL driver/pool adapter;
- a specific Node WebSocket process entry point;
- Redis/database multi-instance fan-out;
- synchronized playback clock;
- automatic semantic merge of structural/topology edits;
- end-to-end signatures and key rotation;
- cross-project federation;
- native OS notifications;
- binary operation compression.
