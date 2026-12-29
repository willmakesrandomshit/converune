# Hosted alpha deployment notes (converune.wilbot.link)

No secrets are stored in the repository or in these notes.

- Code: `git clone` of this repo at `~/.wilbot_state/converune/app`, `npm ci --omit=dev`. To update: `git pull && npm ci --omit=dev`, then `launchctl kickstart -k gui/$(id -u)/com.wilbot.converune`.
- Service: LaunchAgent `com.wilbot.converune` (loopback `127.0.0.1:8790`, `PUBLIC_URL=https://converune.wilbot.link`, `MOVED_FROM=https://wilbot.link/converune`, no `BASE_PATH`, `TRUST_PROXY=1`, `DATA_DIR=~/.wilbot_state/converune/data`; logs in `~/Library/Logs/Converune/`).
- Edge: Cloudflare Tunnel ingress rule `hostname: converune.wilbot.link → http://127.0.0.1:8790`, with a proxied DNS record made by `cloudflared tunnel route dns`. The rule for the old address stays: `hostname: wilbot.link, path: ^/converune(/.*)?$ → http://127.0.0.1:8790`, placed before the `wilbot.link` catch-all. Config backup taken before the change (`config.yml.before-converune-*`). Rollback: restore that file and `launchctl kickstart -k gui/$(id -u)/com.wilbot.cloudflared`; stop the service with `launchctl bootout gui/$(id -u)/com.wilbot.converune`.
- The data directory was moved from `~/.wilbot_state/concord` to `~/.wilbot_state/converune` (a `concord` symlink remains). The production database file is still named `concord.db`; it is detected automatically, so nothing was copied or renamed.
- Old addresses: with `MOVED_FROM`, pages at `/converune/*` and `/concord/*` forward to `PUBLIC_URL`; the API, WebSocket and assets keep answering there for bots; Google and Discord still return to the address they know. On a first visit to the new address, `carry.js` asks a hidden frame at the old one for this browser's sign-in and message keys. Keep both tunnel rules. Old copies are removed a day later. Going back to the old address after people have moved needs the same hand-over in reverse, so fix forward instead.
- Data: SQLite at `$DATA_DIR/converune.db`, backups every 6 h and at every start in `$DATA_DIR/backups` (the newest 8, and the last one of each day for 14 days). For off-machine copies set `OFFSITE_DIR` and `OFFSITE_PASSPHRASE`. Restore with the service stopped (`launchctl bootout`), then `node src/ops.ts restore <file>`; it refuses while any process has the database open.
- Platform admin: `cd ~/.wilbot_state/converune/app && DATA_DIR=~/.wilbot_state/converune/data node src/cli.ts make-admin <username>`.
- Someone locked out with no recovery code: check it is really them, then in a terminal run `cd ~/.wilbot_state/converune/app && DATA_DIR=~/.wilbot_state/converune/data node src/cli.ts reset-code <username>`. The code works once, under *Forgot password?*, and signs out their other devices. It cannot unlock encrypted messages saved under the old password.
- Owner account: put one account's id in `$DATA_DIR/owner-account` and it ranks as owner in every rune it has joined. Restart after changing it.
- Close sign-ups: add `<key>REGISTRATION</key><string>closed</string>` to the plist env and re-bootstrap.
- Smoke test: `node e2e/live-smoke.ts` (creates and deletes two throwaway accounts).

## Optional media forwarding

The default remains peer-to-peer WebRTC with up to eight people per call. On a test machine, install optional dependencies with `npm ci`, then run `SFU_IP=127.0.0.1 SFU_PORT=44444 npm start`. Without the optional mediasoup worker, leave `SFU_IP` unset.

For remote clients choose the local bind address and set `SFU_ANNOUNCED_ADDRESS` to the externally reachable address. Forward the same `SFU_PORT` over UDP and TCP through the firewall and container mapping. A web reverse proxy or tunnel alone does not expose these media ports. Use HTTPS for the app. Verify calls from outside your network. `SFU_STAGE_CAP` defaults to 8 and is clamped to 8–25 for Stages. Ordinary calls retain their limit.

**Privacy** — The worker terminates WebRTC encryption. The operator can access forwarded audio, camera and screen streams, including calls in encrypted DMs. Notify members before enabling this. The client requests consent and labels forwarded calls. Mesh Stage permissions depend on client cooperation. Forwarded Stages enforce speaker permissions at the server. TURN and the SFU are separate settings.

Run `npm run build:media` after changing the browser transport. Run `STAGE_LOAD=1 node e2e/forward.e2e.ts` with Chromium installed for a local fan-out check. This measures loopback delivery with synthetic sources, without real NATs or mobile devices.

## Passkey sign-in

Set `PASSKEY_ORIGIN` to the exact trusted public origin such as `https://chat.example.org`, without a path or trailing slash. Use a dedicated hostname even when serving under `BASE_PATH`. Local development can use `http://localhost:8080`. Leave the setting unset to disable enrollment and login. Options and verification must reach the same process within two minutes. Use modern browser support for the WebAuthn JSON APIs. Keep password login available. Recovery resets registered passkeys and other sessions.

## Upload storage

The default remains local files. To store **new attachment bytes** in PostgreSQL set `UPLOAD_BACKEND=postgres` and configure the standard node-postgres connection environment for a dedicated database and restricted role. Use a protected local socket or verified TLS. The application creates `converune_uploads` on startup. Existing files stay in the uploads directory. The primary SQLite database still holds attachment references, access control, chat and account state.

Take consistent backups of SQLite, the uploads directory and PostgreSQL during a write pause. Restore them as one set. SQLite tracks pending PostgreSQL deletes, including incomplete writes. Startup, a 30-second timer and graceful shutdown drain batches of up to 500 records. Access ends when the metadata is removed. Monitor cleanup failures. Do not disable this backend while it holds live attachments.

## Realtime gateways

`GATEWAY_UPSTREAM=http://127.0.0.1:8080/ws PORT=8081 npm run gateway` starts a loopback WebSocket gateway. For a remote origin use HTTPS and include its exact base path and `/ws`. The public reverse proxy should terminate TLS and distribute only that WebSocket route among gateways. Send HTTP requests to the primary application. No credentials belong in the upstream URL. Gateway `/healthz` measures the gateway process only.

Each client has one upstream connection. The primary checks authentication, revocation and membership and coordinates delivery. This is a single-writer deployment. Do not start multiple writers against the SQLite file. Protect the origin against direct public ingress. Only trust forwarding headers from a controlled loopback proxy that replaces client-supplied headers. Without trusted forwarding the primary counts connections against the gateway address, with a 30-socket limit per address.

Forwarded cameras use two VP8 layers. If the media worker dies, participants disconnect and must rejoin after restart. Failed restarts back off to 30 seconds. There is no automatic switch to peer-to-peer calls.

## Encrypted off-site backups
`src/offsite.ts` runs as its own scheduled process, never inside the server. It snapshots the database, adds the uploads, encrypts the set with the password from the admin page (AES-256-GCM, scrypt), checks that the file opens, and attaches it to a release in a **private** repository with `gh`. It refuses a repository that is not private, keeps the newest 14, and reports to the admin page. Env: `DATA_DIR`, `BACKUP_REPO=owner/name`, `GH_PATH`. Restore with `node src/ops.ts unpack <file> <folder>`, then `restore`. The password sits in `$DATA_DIR/backup.pass` (owner-only) and is not part of any backup. PostgreSQL uploads are not covered.
- Email, Google and Discord sign-in: set up in the admin page under *Ways to sign in*. Return addresses are `<origin><base>/api/auth/google/callback` and `.../discord/callback`. Any SMTP service with TLS works.

## Checking, backing up and going back
- `node src/ops.ts check` reads the settings as the server would and says what is wrong. The server refuses to start (exit code 78) with a wrong one.
- `node src/ops.ts backup <new-folder>` copies the database and every uploaded file while the server runs, with a checksum of each, and checks the copy. `signin.json`, `giphy.key`, `turn.json`, `bridge-secret` and `backup.pass` are left out on purpose. The folder is not encrypted. With `UPLOAD_BACKEND=postgres` it refuses: back up both databases together.
- `node src/ops.ts restore <folder>` checks the set first, needs the server stopped, and moves what was there aside as `*.pre-restore-*`.
- Upgrades only add tables and columns. `node scripts/rehearse-upgrade.ts <folder with the old version>` fills a database with the old version, opens it with the new one, goes back to the old one and forward again, and restores the backup. Run it before an upgrade.
- To go back: check out the old version and restart. What was written since stays readable; what only the new version knows (guides, saved messages, called-off events) waits unseen.
