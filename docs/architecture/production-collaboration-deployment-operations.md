# Production Collaboration Deployment and Operations

Phase 10 turns the Phase 9 authenticated collaboration provider into a
production-ready deployment surface: typed configuration, OIDC and session-ticket
authentication, PostgreSQL durability, operation-integrity receipts, multi-node
fan-out, long-lived WebSocket runtime, backup/restore, operations projection,
security hardening, and staged rollout.

No client claim is authoritative. Account identity, membership, role, server
sequence, project head, checkpoint watermark, integrity receipt chain, and audit
records belong to the server boundary.

## Production data flow

```text
OIDC bearer or session ticket
  → CollaborationAuthenticationProvider
  → credential-free AuthenticatedCollaborationPrincipal
  → strict origin allowlist + trusted proxy normalization
  → account + actor + project membership verification
  → WebSocket hello handshake
  → frame validation + malformed/fuzz rejection
  → server role/capability authorization
  → concurrent-conflict candidate query
  → headless canonical command-bus evaluation
  → atomic PostgreSQL transaction (CAS + operation + audit + receipt)
  → authoritative projection installation
  → confirmed operation broadcast (local peers)
  → multi-node fan-out publish (Redis pub/sub)
  → remote node delivery + sequence-gap recovery
  → ACK to originating session
```

The ACK occurs after durable commit. If the process stops after commit and
before ACK delivery, the client retries the same operation ID. Repository
uniqueness returns the original durable result without applying it twice.

Graceful shutdown uses the deployment `connectionTimeoutMs` as the bounded drain
window. Health transitions to `draining`, existing sessions complete or are
closed on backpressure, and readiness gates block new traffic when dependencies
are unavailable.

## Trust boundaries

| Boundary | Server-owned | Client-owned |
| --- | --- | --- |
| Identity | `accountId`, mapped `actorId`, `authSessionId` | display name, UI labels |
| Authorization | durable membership role and capabilities | none |
| Sequencing | `serverSequence`, project head revision/fingerprint | `clientSequence`, lamport, vector clock |
| Transport | origin allowlist, rate limits, frame size | canonical operation payloads |
| Persistence | operations, checkpoints, receipts, audit | durable outbox (browser-local retry queue) |
| Fan-out | Redis channel events (operation/presence only) | none |

OIDC subjects and session tickets never embed project roles. Membership is read
from the durable repository on every authorized request.

## Transaction ordering

`commitOperation` is the atomic unit. Within one database transaction it must:

1. compare project record version (CAS);
2. compare last server sequence;
3. insert the unique operation row;
4. insert the integrity receipt linked to the previous receipt digest;
5. update revision, fingerprint, and sequence on the project row;
6. insert the audit event.

Partial failure rolls back the entire transaction. The in-memory reference
repository models the same semantics for deterministic tests.

PostgreSQL uniqueness constraints:

```text
PRIMARY KEY (project_id, server_sequence)
UNIQUE (project_id, operation_id)
UNIQUE (project_id, actor_id, client_sequence)
```

## Receipt chain

Each committed operation receives an Ed25519-signed integrity receipt:

- `previousReceiptDigest` links to the prior receipt (genesis for sequence 1);
- `payloadDigest` covers disposition, revision, fingerprint, and operation identity;
- `signingKeyId` identifies the active or historical verification key;
- receipts are verified on backup validation and recovery drills.

Key rotation keeps retiring keys available for verification while new commits use
the active key only.

## Multi-node topology

```text
                ┌─────────────┐
                │  PostgreSQL │
                │  (shared)   │
                └──────┬──────┘
                       │
        ┌──────────────┼──────────────┐
        │              │              │
   ┌────▼────┐    ┌────▼────┐    ┌────▼────┐
   │ Node A  │    │ Node B  │    │ Node C  │
   │ gateway │    │ gateway │    │ gateway │
   └────┬────┘    └────┬────┘    └────┬────┘
        │              │              │
        └──────── Redis pub/sub ──────┘
```

Each node:

- owns a unique `nodeId`;
- publishes fan-out events after local durable commit;
- skips self-echo on its own bus;
- delivers remote events via `deliverRemoteFanout` without republishing;
- recovers missing sequences from PostgreSQL before delivering gaps;
- deduplicates events with a bounded event-id cache.

Redis disconnect degrades node health but does not delay ACK to the originating
client.

## Deployment lifecycle

Recommended staged rollout (`rollout.ts`):

1. `migration` — schema compatible;
2. `single-node` — one gateway with repository adapter;
3. `backup-drill` — validated backup bundle and recovery drill;
4. `invites` — controlled invite flow;
5. `two-nodes` — multi-node fan-out enabled;
6. `reconnect` — replay and session replacement verified;
7. `key-rotation` — auth and integrity keys rotated;
8. `failure-injection` — degraded dependency handling;
9. `wider-rollout` — expanded traffic.

Rollback decisions are deterministic and content-free: failed stage gates or
readiness checks produce a `reasonCode` and `failedGateId` without score,
notation, or credential payloads.

## Backup and restore

Backup bundles include:

- manifest with schema version, checksum, and watermarks;
- sanitized project, member, operation, checkpoint, and receipt snapshots;
- redacted invite token placeholders.

Restore validates checksum continuity, receipt chains, sequence gaps, and
collision policy (`abort`, `skip-existing`). Corrupted bundles fail closed.

Compaction maintenance acquires a per-project lease, commits a checkpoint first,
and never compacts below the checkpoint watermark.

## Health and readiness

Health states: `starting`, `ready`, `degraded`, `draining`, `stopped`.

Readiness is true only when all gates pass:

- schema compatible;
- auth keys usable;
- signing keys usable;
- repository reachable;
- fan-out subscription ready;
- recovery smoke check passed.

The production operations surface projects health, drain status, replay lag,
checkpoint age, fan-out gap counts, and rejection counters without secrets.

## Security model

Production security primitives:

- strict normalized-origin allowlist;
- trusted-proxy header normalization (`X-Forwarded-For` hop counting);
- redaction of JWT-like strings, connection strings, cookies, and Authorization values;
- bounded caches, handshake registry, and message queues;
- per-account, per-project, and per-IP handshake rate limits;
- maximum pending handshakes;
- clock-skew tolerance and replay policy;
- malformed/fuzz frame rejection before gateway parsing.

Audit events and operational metrics retain IDs, actions, dispositions, and
counts only — never command transactions, notation content, or credentials.

## Phase map

| Phase | Capability | Primary modules |
| --- | --- | --- |
| 10.1 | Deployment configuration and health | `deploymentConfig.ts`, `health.ts` |
| 10.2 | OIDC and session-ticket authentication | `oidcAuthentication.ts`, `sessionTickets.ts`, `sessionRevocation.ts` |
| 10.3 | PostgreSQL repository and migrations | `postgres/`, `postgresSchema.ts` |
| 10.4 | Operation integrity receipts | `operationIntegrity.ts` |
| 10.5 | Multi-instance fan-out | `fanout.ts`, `redisFanout.ts` |
| 10.6 | Node WebSocket runtime | `nodeWebSocketRuntime.ts`, `runtimeLifecycle.ts` |
| 10.7 | Backup, restore, maintenance | `backupRestore.ts`, `maintenance.ts` |
| 10.8 | Production operations surface | `productionOperationsSurface.ts` |
| 10.9 | Security hardening and rollout | `productionSecurity.ts`, `rollout.ts` |
| 10.10 | Production deployment integration gate | `phase110ProductionDeploymentIntegrationGate.test.ts` |
| 10.11 | Optional production deployment stress gate | `phase111ProductionDeploymentStressGate.test.ts` |

## Gates

| Gate | Cases |
| --- | ---: |
| Phase 10.1 deployment configuration | 20 |
| Phase 10.2 OIDC and session tickets | 20 |
| Phase 10.3 PostgreSQL repository | 16 |
| Phase 10.4 operation integrity | 17 |
| Phase 10.5 multi-instance fan-out | 12 |
| Phase 10.6 Node WebSocket runtime | 17 |
| Phase 10.7 backup and maintenance | 12 |
| Phase 10.8 production operations surface | 8 |
| Phase 10.9 security and rollout | 12 |
| Phase 10.10 production deployment integration | 80 |
| Phase 10.11 optional production deployment stress | 6 |
| Phase 9.10 cloud collaboration integration (regression) | 70 |
| Phase 8.10 client collaboration integration (regression) | 70 |
| Total Phase 10 | 220 |

Stress commands (optional):

```bash
npm run test:collaboration-stress
npm run test:collaboration-provider-stress
npm run test:collaboration-deployment-stress
```

Integration gate command:

```bash
npx vitest run src/server/collaboration/__tests__/phase110ProductionDeploymentIntegrationGate.test.ts
```

## Deferred

The following items are intentionally deferred beyond Phase 10:

- hosted observability exporter adapters (Datadog, Prometheus scrape endpoints);
- automatic cross-region failover and active-active write routing;
- managed secret rotation integrations (Vault, cloud KMS schedulers);
- browser IndexedDB outbox encryption at rest;
- collaborative offline merge beyond exact-retry semantics;
- production load balancer WebSocket sticky-session automation;
- continuous backup streaming to object storage;
- admin UI for rollout stage control.

Phase 10 completes the production collaboration provider core. Deployments still
choose process supervision, TLS termination, secrets storage, and external
monitoring integrations.
