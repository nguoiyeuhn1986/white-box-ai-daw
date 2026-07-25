# Synchronized Collaborative Rehearsal Playback

Phase 11 adds synchronized rehearsal playback on top of the Phase 8–10
collaboration stack and the Phase 6 playback runtime. Members rehearse
together against a pinned playback projection while the server remains
authoritative for transport epochs, conductor control, and confirmed
broadcasts.

The design deliberately separates:

- browser-safe rehearsal protocol, client synchronization, and UI surfaces;
- server-only conductor leases, authoritative musical clock, and ephemeral
  recovery state;
- Phase 6 playback scheduling through a narrow rehearsal bridge.

Rehearsal never mutates score state, edit history, export pipelines,
generators, mixer graphs, or plugin hosts.

## Scope

Phase 11 delivers:

- a canonical rehearsal session model with pinned score/projection/tempo
  fingerprints;
- a rehearsal protocol extension negotiated through collaboration hello;
- an authoritative server musical clock and transport epoch model;
- client clock sync, drift estimation, and bounded correction planning;
- a playback bridge that maps server targets to local Phase 6 audio time;
- conductor lease and transport control with idempotent command receipts;
- gateway wiring, security hardening, recovery, and observability;
- numbered integration gates proving end-to-end synchronized rehearsal.

## Non-goals

Phase 11 does not:

- author score edits or advance `editRevision`;
- persist live clock samples, raw audio, or credential material;
- replace local offline playback or export rendering;
- provide multi-room rehearsal mixing or per-participant stem routing;
- ship production Redis/Postgres adapters beyond test harnesses;
- add UI chrome beyond the rehearsal readiness surface;
- implement Phase 12 live-session product features.

## Clock domains

Rehearsal uses four distinct clocks:

| Domain | Owner | Purpose |
| --- | --- | --- |
| Wall clock (`auditAtUnixMs`) | Server audit | Immutable transport audit metadata |
| Server monotonic (`monotonicAnchorMs`) | Authoritative clock | Epoch scheduling anchor |
| Collaboration RTT samples | Client estimator | Offset and jitter estimation |
| Local audio clock | Playback bridge | Phase 6 scheduler execution time |

Wall-clock timestamps are never used to schedule note playback. The client
maps server monotonic targets into local audio seconds through the latency
estimator and playback bridge.

## Epoch model

A rehearsal epoch pins:

- `sourceRevision`
- `scoreFingerprint`
- `playbackProjectionFingerprint`
- `tempoMapFingerprint`

Each transport mutation bumps `transportGeneration` and may bump
`schedulingGeneration`. The server emits `epochAnchor` frames after confirmed
control so clients discard stale anchors after failover or reconnect.

Active transport rejects further mutation when live project pins diverge from
the pinned epoch (`STALE_SOURCE`).

## Conductor lease

Exactly one conductor lease exists per active rehearsal session per project.
Only the lease holder may issue transport control commands. Lease generation
increments on grant, takeover, or revocation.

Viewers and commenters may report readiness but cannot control transport.
Editors may request or take over the lease only when policy allows.

## Protocol negotiation

Clients advertise the `rehearsal` hello extension. Unsupported versions
disable rehearsal on that connection while preserving v1 collaboration
compatibility for peers without the extension.

Rehearsal traffic travels inside `rehearsal` wrapper frames scoped to project
and collaboration session identifiers. Confirmed server frames eligible for
local broadcast are:

- `controlConfirmed`
- `transportState`
- `epochAnchor`

## Fan-out flow

Collaboration operations and presence continue to use the Phase 10 fan-out bus.
Rehearsal confirmed broadcasts are delivered locally on the owning gateway
node to peers that negotiated the extension.

When Redis or fan-out is unavailable, the gateway does not claim synchronized
readiness and degrades to pause per policy.

## Client estimator

The client controller:

1. negotiates the rehearsal extension;
2. exchanges bounded clock ping/pong samples;
3. maintains a latency estimator with outlier filtering;
4. ingests confirmed control, transport state, and epoch anchors;
5. measures drift against mapped server position;
6. plans soft rate correction, hard resync, or pause-and-request-epoch.

No raw clock sample arrays are persisted in snapshots or operational logs.

## Drift correction

| Drift magnitude | Action |
| --- | --- |
| Within deadband | No correction |
| Moderate | Bounded soft rate adjustment |
| Large | Hard resync at safe boundary |
| Impossible | Pause and request fresh epoch |

Corrections never exceed the audible rate limit configured in the drift
policy.

## Playback bridge

The bridge is the only lib/playback entry point used by synchronized rehearsal.
It:

- validates pinned fingerprints before arming;
- emits `armAt`, `startAt`, `pauseAt`, `seekAt`, `resumeAt`, and `stopAt`
  against the Phase 6 scheduler;
- clamps schedule times to minimum lead time;
- leaves local transport state unchanged until explicit server targets arrive.

The bridge does not import collaboration server modules and does not mutate
score command-bus state.

## Reconnect and failover

Gateway reconnect resumes by session and generation. `suppressStartReplay`
prevents duplicate start broadcasts after reconnect.

Node failover recovers the current session epoch from shared ephemeral store,
verifies lease generation, emits a fresh epoch anchor, and instructs clients
to discard stale anchors.

Session TTL cleanup is idempotent and removes expired ephemeral epoch records.

## Persistence boundaries

| Data | Persisted | Store |
| --- | --- | --- |
| Rehearsal session pins | Ephemeral in-memory / Redis TTL | Session store |
| Conductor lease | Ephemeral TTL | Lease store |
| Epoch recovery snapshot | Ephemeral TTL | Ephemeral store |
| Transport audit metadata | Content-free audit events | Session service |
| Clock samples | Never | — |
| Raw score/audio/credentials | Never | — |
| Edit history / `editRevision` | Unchanged by rehearsal | Durable project head |

## Security and observability

Security coordinator responsibilities:

- separate rate limits for clock ping, join, readiness, and control;
- replay rejection for command identifiers and stale sequences;
- stale lease generation rejection;
- bounded dedupe and timing caches;
- redacted operational logs.

Observability counters include active sessions, joined participants,
conductor turnovers, rejected controls, RTT/jitter buckets, soft/hard
corrections, stale-source pauses, fan-out gaps, and session recoveries.
Counters and diagnostics remain content-free.

## Deployment considerations

- Provision Redis or equivalent ephemeral store before claiming synchronized
  readiness.
- Run rehearsal gateway extensions on every collaboration node that accepts
  rehearsal hello traffic.
- Keep fan-out publisher/subscriber clients separate per Phase 10 guidance.
- Monitor `runtime.fanout.redis` health checks when Redis degrades.
- Project rehearsal counters through the Phase 10 operations surface using
  `runtime.rehearsalCounters`.

## Test table

| Phase | File | Tests |
| --- | --- | ---: |
| 11.1 | `phase111RehearsalModel.test.ts` | 14 |
| 11.2 | `phase112AuthoritativeClock.test.ts` | 18 |
| 11.3 | `phase113RehearsalClockSync.test.ts` | 16 |
| 11.4 | `phase114ConductorControl.test.ts` | 16 |
| 11.5 | `phase115RehearsalProtocolGateway.test.ts` | 18 |
| 11.6 | `phase116ClientRehearsalSync.test.ts` | 18 |
| 11.7 | `phase117RehearsalPlaybackBridge.test.ts` | 16 |
| 11.8 | `phase118RehearsalSurface.test.ts` | 12 |
| 11.9 | `phase119RehearsalHardening.test.ts` | 12 |
| 11.10 | `phase1110RehearsalIntegrationGate.test.ts` | 74 |
| 11.11 | `phase1111RehearsalStressGate.test.ts` | 6 |
| **Phase 11 total** | | **220** |

Focused suite before stress:

```bash
npx vitest run \
  src/lib/collaboration/__tests__/phase111RehearsalModel.test.ts \
  src/server/collaboration/__tests__/phase112AuthoritativeClock.test.ts \
  src/lib/collaboration/__tests__/phase113RehearsalClockSync.test.ts \
  src/server/collaboration/__tests__/phase114ConductorControl.test.ts \
  src/server/collaboration/__tests__/phase115RehearsalProtocolGateway.test.ts \
  src/lib/collaboration/__tests__/phase116ClientRehearsalSync.test.ts \
  src/lib/playback/__tests__/phase117RehearsalPlaybackBridge.test.ts \
  src/lib/collaboration/__tests__/phase118RehearsalSurface.test.ts \
  src/server/collaboration/__tests__/phase119RehearsalHardening.test.ts \
  src/server/collaboration/__tests__/phase1110RehearsalIntegrationGate.test.ts
```

Optional rehearsal stress gate:

```bash
npm run test:collaboration-rehearsal-stress
```

## Phase 12 exclusions

Phase 12 is reserved for live-session product features outside the Phase 11
rehearsal contract. The following are explicitly excluded from Phase 11:

- persistent rehearsal room history and analytics dashboards;
- per-participant stem mixing and spatial audio routing;
- automated score-follow highlighting tied to live conductor gestures;
- cross-project rehearsal templates and public discovery;
- billing/metering for rehearsal minutes;
- mobile-native low-latency audio drivers;
- VST/live-input rehearsal paths;
- server-side audio rendering or recording of rehearsal sessions.

Phase 11 stops at synchronized rehearsal playback with content-free security,
recovery, and observability suitable for production deployment hardening in
later phases.
