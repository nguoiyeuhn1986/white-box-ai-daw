# End-to-end collaboration device trust

Phase 13 makes a collaboration operation trustworthy at two independent
boundaries: the client signs an immutable operation envelope, and the server
commits only an operation carrying a process-local verified-operation
capability.

## Trust flow

1. The authenticated account enrolls an Ed25519 public key through a
   nonce-bound proof. Private key material remains a non-extractable client
   `CryptoKey`.
2. The client binds account, actor, device, project, session, operation ID,
   client sequence, content fingerprint, signature version, and creation time
   into the canonical envelope before signing.
3. Offline work stores the original signed envelope in `SignedOutbox`. Retries
   and reconnects reuse that signature; they do not create a new identity for
   the operation.
4. The realtime gateway requires `SignedClientOperation`, checks request
   bindings, and asks the server-owned device registry to verify lifecycle
   policy and signature.
5. Successful verification issues an immutable, process-local capability bound
   to the operation fingerprint. The sequencer rejects booleans, copied
   objects, and capabilities rebound to different operation data.
6. The sequencer performs its existing authorization, conflict, projection,
   durable commit, integrity-receipt, broadcast, and ACK flow. Operation ID and
   actor-sequence indexes suppress duplicate retries.

## Lifecycle policy

`active` keys may sign and verify. `retiring` keys remain verifiable for
already-signed work but cannot sign new operations. `revoked` and `lost` keys
verify only historical operations whose client sequence is at or below their
recorded cutoff. Operations after the cutoff fail with a deterministic
lifecycle error.

## Rejection guarantees

Device-trust failures are mapped to:

- `DEVICE_SIGNATURE_REQUIRED`
- `DEVICE_KEY_UNKNOWN`
- `DEVICE_BINDING_MISMATCH`
- `DEVICE_KEY_REVOKED`
- `DEVICE_KEY_LOST`
- `DEVICE_SIGNATURE_INVALID`

A rejected operation cannot advance revision or server sequence, mutate the
canonical projection, write a durable operation, create an integrity receipt,
fan out, or receive an ACK. Its audit event contains only the error code,
operation ID, account/project attribution, timestamp, and client sequence. It
never stores a signature, enrollment nonce, JWK, or private material.

## Persistence and concurrency

The PostgreSQL registry persists public JWKs and lifecycle metadata with
parameterized queries. Enrollment finalization and lifecycle transitions use
transactional compare-and-set behavior, so concurrent enrollment,
rotation, revocation, and lost-device reports have a single durable winner.
The test harness uses deterministic in-memory repositories and PostgreSQL
fakes; it requires no network, database, Redis, or cloud service.

## Compatibility

Device trust is enforced only for production operation ingress. Presence,
recovery, rehearsal, and semantic-merge wrapper handling retain their existing
protocol behavior. The legacy sequencer entrypoint remains available to
internal compatibility paths, while the gateway uses only the
capability-protected sequencing entrypoint.

## Gates

The integration gate contains 60 numbered end-to-end and isolation cases. The
seeded stress gate contains six fixed workloads covering 10,000 sign/verify
envelopes, 5,000 rotation verifications, 5,000 offline retries, 1,000 lifecycle
races, 500 signed merge decisions, and 20,000 malformed/tampered rejections.
