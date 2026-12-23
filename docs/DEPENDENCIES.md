# Dependencies and licences

Generated from `package-lock.json` (versions at time of writing).

**Runtime (shipped): one package.**
| Package | Version | Licence |
|---|---|---|
| ws | 8.23.3 | MIT |
| nodemailer | 11.1.0 | MIT-0 |

Everything else at runtime is Node's standard library (`node:http`, `node:sqlite`, `node:crypto`, `node:test`). The browser client uses no third-party code and makes no external requests, except the voice feature's optional STUN lookup (see privacy policy).

**Development only (not shipped):** typescript 7.1.2 (Apache-2.0) and its platform packages, @types/node and @types/ws (MIT), playwright and playwright-core 1.66.1 (Apache-2.0), undici-types (MIT).

All are compatible with AGPL-3.0-or-later distribution. CI runs `npm audit --omit=dev --audit-level=high`.
