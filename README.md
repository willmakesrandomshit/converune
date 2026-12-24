# Converune

> **Connection without compromise.** Formerly Concord (and Hearthline before that). Brand and design system: [docs/DESIGN.md](docs/DESIGN.md). Website sources: `public/index.html`, `public/site/`.

Open-source, self-hostable community chat. **Public alpha.** No ads, no tracking, no ID or face scans, and you can export your data or run the whole thing yourself.

Hosted alpha: **https://converune.wilbot.link** (run by one person on one machine; no uptime promise).

![Converune on desktop](public/assets/img/desktop.png)

## What works (verified, see [docs/LEDGER.md](docs/LEDGER.md))
Accounts with optional TOTP 2FA and recovery codes · communities, text and voice channels with camera and screen sharing (peer to peer, small groups), invites, roles, kick/ban/timeouts, audit log · realtime messages with edit, delete, replies, reactions, Markdown, search, unread and mention badges, offline resync · image uploads · DMs and group chats, blocking · presence and status · **WebRTC calls** (mesh by default, optional server forwarding) · reports with one queue entry per message, and platform admin · bots and webhooks · public discovery (opt-in) · community structure export/import · personal data export and account deletion · automatic backups, and a whole backup with uploaded files · themes, density, font, high-contrast, reduced-motion.

Threads support manual archiving, forums have tags, and events can repeat. Open channels have timed polls. Search encrypted history locally, with an optional device index. **Home** gathers what is waiting for you across runes: replies, mentions, followed threads, saved messages and events. **Guides** keep the good answers of an open rune. **View as** and **Who can open it** explain who can see a channel, and why. Under **Home → Import a transcript**, browse and copy text from your own [Discord data package](https://support.discord.com/hc/en-us/articles/360004957991-Your-Discord-Data-Package) or authorized [Slack export](https://slack.com/help/articles/220556107-How-to-read-Slack-data-exports). Select up to 100 transcript files totaling at most 8 MiB and 50,000 rows. Closing the dialog clears the import. No files or history are posted.

Settings includes optional passkeys, recovery code replacement and encrypted backups of cached history. Open **People** in an encrypted DM or community to link or remove a device, request recovery or review a replacement. Group creators can add friends there too. Review [history and device limitations](docs/adr/0003-e2ee.md) first.

See [mobile builds](mobile/README.md), [bot helpers](docs/API.md) and the [remaining roadmap](ROADMAP.md). MLS remains unaudited. Bots and webhooks require open communities. **An operator who enables server forwarding can access call media.** See [deployment instructions](docs/DEPLOY.md).

## Run it yourself
Node 24+, one authoritative process and one SQLite file by default. Optional media forwarding, PostgreSQL uploads and stateless WebSocket gateways are documented in [deployment](docs/DEPLOY.md).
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
| `PUBLIC_URL` | *(empty)* | the address people use, such as `https://chat.example.com` |
| `MOVED_FROM` | *(empty)* | the full address it used to have, on the same domain and with a path; old links and sign-ins carry over (needs `PUBLIC_URL` and no `BASE_PATH`) |
| `LEGACY_BASE_PATH` | *(empty)* | redirect an old prefix (for example `/concord`) to `BASE_PATH` |
| `OFFSITE_DIR`, `OFFSITE_PASSPHRASE` | *(off)* | after each backup, also write an AES-256-GCM encrypted copy here (point it at a synced or external drive); passphrase must be 12+ chars; newest 30 kept |
| `GIPHY_API_KEY` | *(off)* | turns on the GIF picker (or paste the key on the `/admin` page); check GIPHY's terms for your use |
| `TRUST_PROXY` | off | `1` to trust `CF-Connecting-IP`/`X-Forwarded-For` **only** from a loopback proxy |
| `REGISTRATION` | `open` | `closed` disables sign-ups |
| `ICE_SERVERS` | Cloudflare STUN | JSON array of WebRTC ICE servers (add a TURN server for strict NATs) |

A wrong setting stops the start with a plain reason; `node src/ops.ts check` tells you beforehand. `/healthz` says the process answers, `/readyz` that it can read and write its data.

Back up everything, uploaded files included, while the server runs: `node src/ops.ts backup <new-folder>`. Check it with `verify <folder>`; stop the server and put it back with `restore <folder>`. A single automatic database backup works with `verify <file>` and `restore <file>` too; decrypt an off-site copy: `OFFSITE_PASSPHRASE=… node src/ops.ts decrypt <file.enc> <out.db>`. A restore keeps the previous database beside it as `*.pre-restore-*`.

Make someone a platform admin (can suspend users, read platform reports): `node src/cli.ts make-admin <username>`.

## Develop
```
npm run typecheck && npm test      # against a real server and real WebSockets
npx playwright install chromium && npm run e2e   # two real browsers: signup → chat → voice audio → DM …
npm run bench                      # see docs/BENCHMARKS.md
node scripts/rehearse-upgrade.ts <folder with the old version>   # upgrade and way back, with made-up data
```
Bots to start from: [JavaScript](examples/bot.mjs), [Python](examples/bot.py). Changes: [CHANGELOG](CHANGELOG.md). State of the next release: [docs/NEXT_RELEASE.md](docs/NEXT_RELEASE.md).

Docs: [API](docs/API.md) · [Threat model](docs/THREAT_MODEL.md) · [Ledger](docs/LEDGER.md) · [Research](docs/RESEARCH.md) · [Dependencies](docs/DEPENDENCIES.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Licence
[AGPL-3.0-or-later](LICENSE), provisional, see [ADR 0002](docs/adr/0002-licence.md). "Converune" is a working name that has **not** been cleared as a trademark ([docs/RESEARCH.md](docs/RESEARCH.md)).
