# Contributing to Converune

Converune is an early public alpha. Bug reports, small fixes and security reports are all welcome.

## Ground rules
- **No fake features.** Don't add UI that isn't backed by working server code, and don't claim a test passes unless you ran it.
- **No custom cryptography.** Use `node:crypto` primitives and well-known constructions only.
- **Server-side authorization.** Every write re-checks membership and role on the server. The client is never trusted.
- **Render user text as text.** No `innerHTML` with user data in the client.

## Setup
```
npm ci
npm run typecheck && npm test      # unit/integration (node:test, real server + real WebSockets)
npx playwright install chromium && npm run e2e   # real-browser tests, including voice
```
Needs Node 24+.

## Pull requests
- Keep changes focused; include tests for behaviour changes.
- Sign off every commit (`git commit -s`). This is the [Developer Certificate of Origin](https://developercertificate.org/): you certify you wrote the change or have the right to submit it under the project licence (AGPL-3.0-or-later). There is no CLA.
- Update `docs/LEDGER.md` if you change what is built or verified.

## Security
Please don't file public issues for vulnerabilities; see [SECURITY.md](SECURITY.md).

## Conduct
Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
