# Converune

> **Connection without compromise.** Formerly Concord (and Hearthline before that). Brand and design system: [docs/DESIGN.md](docs/DESIGN.md). Website sources: `public/index.html`, `public/site/`.

Open-source, self-hostable community chat. **Public alpha.** No ads, no tracking, no ID or face scans, and you can export your data or run the whole thing yourself.

Hosted alpha: **https://wilbot.link/converune** (run by one person on one machine; no uptime promise).

![Converune on desktop](public/assets/img/desktop.png)

## What works (verified, see [docs/LEDGER.md](docs/LEDGER.md))
Accounts with optional TOTP 2FA and recovery codes · communities, text and voice channels with camera and screen sharing (peer to peer, small groups), invites, roles, kick/ban/timeouts, audit log · realtime messages with edit, delete, replies, reactions, Markdown, search, unread and mention badges, offline resync · image uploads · DMs and group chats, blocking · presence and status · **WebRTC voice** (audio only, peer-to-peer mesh, ≤8 people) · reports and platform admin · bots and webhooks · public discovery (opt-in) · community structure export/import · personal data export and account deletion · automatic backups · themes, density, font, high-contrast, reduced-motion.

## What does not exist yet
independent audit of the encryption (it uses the **unaudited** `ts-mls` library); encrypted search/bots/webhooks (they only work in communities with encryption turned off), SFU for big video calls, TURN relay, native apps, push/email notifications, threads/forums/polls/events, passkeys, federation, importers, horizontal scaling, independent security or accessibility audits. See [ROADMAP.md](ROADMAP.md).

## Run it yourself
Node 24+, one process, one SQLite file, one runtime dependency (`ws`).
```
git clone https://github.com/willmakesrandomshit/converune && cd converune
npm ci
PORT=8080 node src/main.ts            # http://127.0.0.1:8080
```
Or `docker compose up -d` (binds to 127.0.0.1:8080; put a TLS reverse proxy in front for anything public).

| Env var | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | `8080`, `127.0.0.1` | listen address (the Docker image sets `HOST=0.0.0.0`) |
| `DATA_DIR`, `DB_PATH`, `BACKUP_DIR` | `data`, `data/converune.db`, `data/backups` | storage; backups every 6 h, last 14 kept |
| `BASE_PATH` | *(empty)* | serve under a prefix such as `/converune` |
| `LEGACY_BASE_PATH` | *(empty)* | redirect an old prefix (for example `/concord`) to `BASE_PATH` |
| `TRUST_PROXY` | off | `1` to trust `CF-Connecting-IP`/`X-Forwarded-For` **only** from a loopback proxy |
| `REGISTRATION` | `open` | `closed` disables sign-ups |
| `ICE_SERVERS` | Cloudflare STUN | JSON array of WebRTC ICE servers (add a TURN server for strict NATs) |

Make someone a platform admin (can suspend users, read platform reports): `node src/cli.ts make-admin <username>`.

## Develop
```
npm run typecheck && npm test      # 18 integration tests against a real server and real WebSockets
npx playwright install chromium && npm run e2e   # two real browsers: signup → chat → voice audio → DM …
npm run bench                      # see docs/BENCHMARKS.md
```
Docs: [API](docs/API.md) · [Threat model](docs/THREAT_MODEL.md) · [Ledger](docs/LEDGER.md) · [Research](docs/RESEARCH.md) · [Dependencies](docs/DEPENDENCIES.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Licence
[AGPL-3.0-or-later](LICENSE), provisional, see [ADR 0002](docs/adr/0002-licence.md). "Converune" is a working name that has **not** been cleared as a trademark ([docs/RESEARCH.md](docs/RESEARCH.md)).
