# End-to-end encrypted media asset synchronization

Phase 15 extends the Phase 14 MLS collaboration boundary to media assets. A
trusted client encrypts media before upload; the service authorizes, verifies,
content-addresses, stores, and serves only ciphertext. Another authorized MLS
member obtains the per-asset key, verifies every encrypted object, decrypts in
order, validates media limits, and then uses the existing playback contract.

## Threat model and trust boundaries

The design protects filenames, codecs, media metadata, media bytes, plaintext
hashes, per-asset keys, and decoded buffers from the collaboration service,
object store, caches, passive observers, and unauthorized devices. WebCrypto,
OpenMLS WASM, the authorized endpoint, its memory, and its decoder are trusted.
Compromised endpoints, screen/audio capture, denial of service, browser/runtime
bugs, and dependency compromise remain outside this boundary.

Phase 14 supplies authenticated Device Trust identities, the RFC 9420 MLS group,
membership epochs, signed opaque envelopes, and durable sealed client state. An
asset-key announcement is an MLS application message whose routing and AAD bind
project, asset, revision, key identifier, group, and epoch. The server neither
unprotects that message nor imports OpenMLS, asset keys, or media decoders.

## Key, nonce, and manifest lifecycle

Each asset revision gets a fresh non-extractable AES-256-GCM key and a random
64-bit nonce prefix. Chunk nonce is `prefix || uint32be(chunkIndex)`. Index
`0xffffffff` is reserved exclusively for the encrypted private manifest, so a
chunk and manifest cannot reuse a nonce. Canonical AAD binds protocol, project,
asset, revision, key, chunk index/count, and plaintext chunk length; manifest
AAD additionally binds its opaque identifier.

The raw 32-byte asset key exists only briefly while imported, MLS-protected, or
sealed by a non-extractable wrapping key, then is zeroized. Recipient devices
import keys delivered through MLS and persist only structured-cloned CryptoKey
handles plus binding metadata. Missing keys trigger an authorized MLS
reannouncement or secure rejoin; there is no plaintext or raw-key fallback.
Escrow rotation decrypts only in client memory and zeroizes transient bytes.

The private manifest contains filename, media type/codec, duration, sample
rate, channel count, plaintext length, nonce-derived IVs, and ordered chunk
descriptors. It is encrypted. The blind public manifest contains only opaque
project/asset/revision identifiers, ciphertext digests, sizes, and ordering.

## Addressing and transfer protocol

SHA-256 of ciphertext is both integrity commitment and object-store address.
Clients stream-encrypt bounded chunks, open an authenticated upload lease, and
upload chunks and manifest independently. The server incrementally checks exact
size and SHA-256 into temporary storage, promotes only verified content, and
records a receipt. Exact retry is idempotent; conflicting retry fails closed.
Finalize is one transaction and publishes only when every receipt is present.

Resume returns missing chunk indices and manifest state. Cancellation or lease
expiry releases temporary/unreferenced objects. Download requires an active
device, project authorization, a finalized non-tombstoned publication, and an
opaque identifier present in that publication. Direct content keys, filenames,
paths, and arbitrary object identifiers are never download capabilities. This
uniform authorization and not-found behavior limits content-existence oracles.

## Client cache, recovery, and playback

The persistent IndexedDB cache is ciphertext-only: encrypted bytes, digest,
size, opaque scope, and LRU timestamps. Account/project/publication/revision are
part of every key. Reads recheck digest and exact size; corruption is deleted
and refetched. A byte quota, LRU eviction, and pins protect active playback and
bound storage. No localStorage, plaintext media, private manifest, filename,
waveform, raw key, or decoded buffer is persisted. Offline playback succeeds
only when all ciphertext and the local non-extractable CryptoKey exist.

The resolver verifies authorization, manifest size and digest, decrypts and
validates bindings, preflights every chunk digest/tag/AAD, and only then invokes
the existing decoder/playback bridge. Ordered lookahead defaults to two network
chunks and honors downstream backpressure and AbortSignal. Concurrent requests
are deduplicated. Transient plaintext is bounded and zeroized after downstream
consumption; stop/dispose also zeroizes decoded buffers and releases pins.

Media metadata remains hostile after decryption. Injectable limits constrain
media type, codec, duration, channel count, sample rate, frame count, decoded
bytes, and compatibility whole-file size. Decoder output must match declared
sample rate/duration within tolerance and contain finite samples. Display names
are sanitized and never become paths. Decoder failure cannot mutate canonical
project, publication, history, or playback state.

Revision rotation creates a new immutable reference, key, announcement, and
publication. Valid cached ciphertext supports interrupted download recovery;
missing escrow/key requires reannouncement or rejoin. Revoked, lost, or removed
devices cannot receive new keys or download new objects. Revocation is not
retroactive: a former member may retain keys or plaintext obtained earlier.

## Reference counting and garbage collection

Finalization increments content references, including shared ciphertext.
Publication deletion writes an idempotent tombstone and decrements references
transactionally. Paged GC uses an injected clock, a 24-hour default grace
period, bounded pages, and deletion leases/version checks. It expires abandoned
upload leases, aborts temporary objects, selects only zero-reference content,
acquires a lease, rechecks immediately before delete, deletes by content key,
and marks collection transactionally. A concurrent finalize changes the version
and wins the recheck; shared content is retained until its last reference ends.
There is no global filesystem scan or filename-based deletion.

## Quotas, deployment, and monitoring

Upload concurrency, object/chunk sizes, chunk count, outbox bytes, cache bytes,
lookahead, decoder allocation, temporary TTL, GC page size, and deletion grace
are bounded. Cancellation is propagated across streaming encryption, upload,
download, resolve, and playback. Production requires TLS, WebCrypto, IndexedDB
CryptoKey structured clone, the locked Phase 14 OpenMLS WASM artifact, durable
transactional metadata, and an object store with exact streamed reads/writes.

Metrics should cover authorization failures, digest/tag failures, retry rate,
cache hit/eviction/corruption, upload age, temporary bytes, tombstones, GC lease
conflicts, decoder rejection, and latency without logging opaque ciphertext,
signatures, keys, manifests, filenames, paths, or decrypted diagnostics. Logs
must redact request bodies and content identifiers where correlation is not
operationally necessary.

## Metadata leakage, residual risks, and non-goals

The service still observes account/device/project authorization, asset and
publication identifiers, revision, ciphertext sizes and digests, chunk count,
access timing, retry patterns, and traffic volume. Padding, ORAM, anonymous
access, transcoding, waveform generation, server-side search, malware scanning
of plaintext, retroactive revocation, physical erasure guarantees, and hiding
traffic analysis are non-goals. IndexedDB and object-store physical deletion
are platform-dependent; key/reference deletion provides cryptographic erasure
to the extent available. Phase 15 does not change plaintext collaboration,
export, or non-encrypted playback modes and does not begin Phase 16.
