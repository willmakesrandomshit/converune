# ADR 0001: Initial stack
**Status:** accepted for Phase 1 (revisit before Phase 2).

**Decision:** Node 24 + TypeScript (native type stripping), `node:sqlite`, `ws`, vanilla web client. One runtime dependency, zero cost, clone-and-run.

**Why:** fastest route to a verified multi-user slice at £0; scrypt, sha256 and SQLite are built in.

**Known limits / reconsider when:** (1) SQLite is single-writer: move to PostgreSQL before multi-node or large communities, keep SQL portable behind a small data layer (not yet extracted). (2) Single Node process: Rust/Go for hot paths only if benchmarks demand. (3) `node:sqlite` is still flagged experimental-ish upstream: pin Node version. (4) No tsc type-check wired yet. (5) Voice/video: plan LiveKit (open-source SFU), not yet integrated. (6) Desktop: Tauri wrapper later; web first.

**Realtime design:** REST for writes, WebSocket for push. Every message mutation gets a global monotonically increasing `rev`; clients resync with `?since=rev` after reconnect. Sends carry a client `nonce` (unique per author), making retries idempotent. This gives no-loss/no-duplicate delivery.
