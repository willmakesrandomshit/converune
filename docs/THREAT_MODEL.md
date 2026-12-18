# Threat model (initial, Phase 1 scope)

| Threat | Current mitigation | Gap |
|---|---|---|
| Credential stuffing / brute force | scrypt hashes, per-IP auth rate limit (in-memory), min 10-char password | No lockout, 2FA, passkeys; limiter not shared across processes; IP taken from socket (not proxy-aware) |
| Session theft | 256-bit random tokens, only SHA-256 stored, logout revokes | Token in localStorage (XSS-exposed; strict CSP + textContent rendering mitigate); no expiry, no device-revoke UI |
| AuthZ bypass | Membership/role checked on every REST call and on every WS delivery; non-members get 404 | Needs fuzz/property tests; ban list is per community only |
| Invite abuse | Codes are bearer secrets, hash-only storage, expiry, max uses | No per-invite revoke endpoint yet |
| XSS | Client never uses innerHTML; CSP `script-src 'self'` | CSP `style-src 'self'` untested across browsers |
| DoS | 64 KB body cap, 4 KB WS frame cap, per-user message rate limit | No global connection limits, no upload handling yet (no uploads exist) |
| Data at rest | None beyond OS permissions | No encryption at rest, no export/delete endpoints yet |
| Privacy | No telemetry, no third-party requests | Server stores user agent per session |
| E2EE | **Not implemented. No encryption claims are made.** | Evaluate MLS (RFC 9420) / Matrix Olm-Megolm for DMs |
| TLS | Not terminated by the app | Deploy behind a TLS reverse proxy |
