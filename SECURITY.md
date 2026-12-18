# Security policy

Converune is a **public alpha** and has had **no independent security audit**.

## Reporting a vulnerability
Please use GitHub's private reporting: **Security → Report a vulnerability** on this repository
(https://github.com/willmakesrandomshit/converune/security/advisories/new). Do not open a public issue for security problems.

Include what you found, how to reproduce it, and the impact. Please test only against your own accounts and data. We'll acknowledge reports as soon as we can; this is a one-person project, so there is no formal response-time guarantee.

## Scope and design notes
See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md). Highlights: passwords are scrypt-hashed; session and invite tokens are stored only as hashes; authorization is checked server-side on every write and on every WebSocket delivery; uploads are type-sniffed and served with a restrictive CSP. **Messages are not end-to-end encrypted.**
