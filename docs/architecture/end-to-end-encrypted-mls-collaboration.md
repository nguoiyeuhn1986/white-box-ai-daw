# End-to-end encrypted MLS collaboration

Phase 14 closes the collaboration security boundary by encrypting operations
and checkpoints on trusted clients before they cross the realtime gateway.
Servers authenticate, bound, sequence, persist, and fan out opaque envelopes;
only MLS group members can project or semantically merge their contents.

## Threat model and visible metadata

The design protects score operations and checkpoint contents from a curious or
compromised collaboration service, passive network observers, removed members,
and replay or ciphertext substitution. It does not hide traffic timing, frame
size, account/device attribution, project/session/group identifiers, MLS epoch,
operation identifier, client/server sequence, content class, protocol and
ciphersuite identifiers, or ciphertext fingerprint. Availability attacks,
compromised active endpoints, browser memory inspection, and endpoint screen or
audio capture remain outside the cryptographic boundary.

## Cryptographic profile and identity

The client uses RFC 9420 MLS through OpenMLS 0.8.1, protocol version 1, and
ciphersuite `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` (suite `0x0001`).
The Rust implementation is compiled to WebAssembly and its release artifact is
pinned by `openmls-wasm/pkg/artifact-manifest.json`.

Each MLS credential identity length-prefix/binds the authenticated account,
actor, Device Trust key, and project. A non-extractable Ed25519 Device Trust
key signs an attestation over the public OpenMLS credential and KeyPackage
fingerprints, reference, protocol, suite, lifetime, and all identity bindings.
Revoked, lost, or retiring devices cannot issue new KeyPackages.

## End-to-end operation path

```text
deterministic operation serialization
  -> MLS private application message (routing header is authenticated data)
  -> Device Trust signature over routing + ciphertext + fingerprint
  -> blind gateway validation
  -> blind authoritative sequencing and opaque persistence/fan-out
  -> receiving client verifies signature and ciphertext fingerprint
  -> MLS unprotect and authenticated-routing comparison
  -> deterministic client projection
  -> client-side semantic merge
```

The gateway has no OpenMLS, vault, unprotect, projection, or semantic-merge
dependency in its encrypted branch. Rejection happens before sequencing and
therefore cannot mutate durable records, projection state, fan-out, or ACK
state. Exact offline retries reuse the original ciphertext and signature; the
operation ID and actor sequence make replay idempotent and forks fail closed.

## Group lifecycle and epochs

Active, attested KeyPackages enter through add proposals and a valid member
delivers the resulting Welcome. Update, add, and remove commits advance epochs
monotonically. Future-epoch messages are quarantined with fixed count, byte,
delta, and TTL bounds, then drained in server-sequence order. Stale messages,
conflicting duplicates, commits too far in the future, invalid attestations,
and reordered membership commits fail closed. A removed member cannot decrypt
application messages protected after its removal transition.

Encrypted checkpoints follow the same outer signature, fingerprint, MLS
authenticated-data, and scope checks as operations. The server stores them as
opaque bytes. Restore and semantic reconciliation happen only after client-side
unprotect.

## Sealed client state and secure rejoin

OpenMLS provider records remain private in WASM. The provider implements the
official versioned storage traits and serializes only through their prescribed
key/entity traits. It zeroizes deleted record bytes and all remaining record
bytes on disposal.

Durable client state is sealed inside WASM with AES-256-GCM and a fresh 96-bit
IV. AAD binds schema/storage version, account, device, project, group, and
epoch. The wrapping key is a non-extractable WebCrypto `CryptoKey`, stored in
production by IndexedDB structured clone; clone failure is fatal. TypeScript
receives only ciphertext, IV, bindings, versions, epoch, and a key reference.
It never receives raw provider bytes, private OpenMLS state, or exporter
secrets.

After a security-relevant epoch transition, a new wrapping key and snapshot are
written successfully before the previous snapshot/key reference is removed.
Only one current snapshot is retained. Losing the key, a binding mismatch,
tamper, wrong key, or failed group load requires a fresh attested KeyPackage
and Welcome from a valid member. There is no plaintext or raw-state fallback.

Forward secrecy relies on OpenMLS secret deletion, provider-record zeroization,
single-snapshot retention, and cryptographic erasure by deleting the old
wrapping-key reference. Browsers and storage hardware do not promise physical
erasure of IndexedDB pages, so the implementation makes no such claim.

## Downgrade, compatibility, and deployment

Plaintext projects retain the Phase 8–13 protocol. MLS E2EE requires explicit
enablement and clients in one project must agree on the mode. An MLS project
cannot downgrade to plaintext or accept mixed-mode operations. Ciphertext,
signature, routing, AAD, epoch, replay, and vault-binding failures are closed
failures with content-free diagnostics.

Production deployment must build the locked Rust crate for
`wasm32-unknown-unknown` in release mode, run `wasm-bindgen`, regenerate the
manifest SHA-256, serve the exact WASM artifact, and require WebCrypto plus
IndexedDB CryptoKey structured cloning. Node/Vitest uses real WebCrypto and an
in-memory CryptoKey store; the harness uses seeded randomness and an injected
clock without network, PostgreSQL, or Redis.

## Non-goals and residual risks

Phase 14 does not start Phase 15, add server-side content search or merge,
provide multi-device history escrow, hide routing metadata, guarantee physical
storage erasure, defend a currently compromised group member, or replace
application authorization and Device Trust. Traffic analysis, denial of
service, malicious endpoint code, browser/runtime vulnerabilities, dependency
supply-chain compromise, and loss of every valid member remain residual risks.

## Closure gates

The integration gate contains 60 numbered lifecycle, encrypted delivery,
projection, recovery, compatibility, and architectural cases. The deterministic
stress gate contains six fixed workloads: 10,000 deliveries, 5,000 exact
offline retries, 500 membership/device transitions, 250 vault rotations, 5,000
four-node fan-out frames, and 20,000 malformed/tampered/replayed rejections.
