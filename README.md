# Concord (working name, uncleared: see docs/RESEARCH.md)

An open, self-hostable community chat platform. **Status: pre-alpha, Phase 1 foundation in progress.** See [docs/LEDGER.md](docs/LEDGER.md) for exactly what works and what doesn't.

The name is provisional and has known conflicts; no formal trademark search has been done.

## Run

Requires Node >= 24 (uses built-in `node:sqlite` and TypeScript type stripping; only runtime dependency is `ws`).

```bash
npm install
npm start          # http://localhost:8080, data in ./data/concord.db
npm test           # server integration tests
npm run typecheck
npm run e2e        # two-browser acceptance test (needs: npx playwright install chromium)
```

## Docs
- [Ledger](docs/LEDGER.md) · [Research](docs/RESEARCH.md) · [Threat model](docs/THREAT_MODEL.md) · [Security policy](SECURITY.md)
- ADRs: [stack](docs/adr/0001-stack.md), [licence](docs/adr/0002-licence.md)

No licence file is committed yet: the recommendation in ADR 0002 needs your sign-off first.
