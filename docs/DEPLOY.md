# Hosted alpha deployment notes (wilbot.link/converune)

No secrets are stored in the repository or in these notes.

- Code: `git clone` of this repo at `~/.wilbot_state/converune/app`, `npm ci --omit=dev`. To update: `git pull && npm ci --omit=dev`, then `launchctl kickstart -k gui/$(id -u)/com.wilbot.converune`.
- Service: LaunchAgent `com.wilbot.converune` (loopback `127.0.0.1:8790`, `BASE_PATH=/converune`, `TRUST_PROXY=1`, `DATA_DIR=~/.wilbot_state/converune/data`; logs in `~/Library/Logs/Converune/`).
- Edge: Cloudflare Tunnel ingress rule `hostname: wilbot.link, path: ^/converune(/.*)?$ → http://127.0.0.1:8790`, placed before the `wilbot.link` catch-all. Config backup taken before the change (`config.yml.before-converune-*`). Rollback: restore that file and `launchctl kickstart -k gui/$(id -u)/com.wilbot.cloudflared`; stop the service with `launchctl bootout gui/$(id -u)/com.wilbot.converune`.
- The data directory was moved from `~/.wilbot_state/concord` to `~/.wilbot_state/converune` (a `concord` symlink remains). The production database file is still named `concord.db`; it is detected automatically, so nothing was copied or renamed.
- Old address: `LEGACY_BASE_PATH=/concord` redirects `/concord/*` to `/converune/*`, so keep the `/concord` tunnel rule.
- Data: SQLite at `$DATA_DIR/converune.db`, backups every 6 h in `$DATA_DIR/backups` (last 14). Back up off-machine yourself; a restore has not been rehearsed.
- Platform admin: `cd ~/.wilbot_state/converune/app && DATA_DIR=~/.wilbot_state/converune/data node src/cli.ts make-admin <username>`.
- Close sign-ups: add `<key>REGISTRATION</key><string>closed</string>` to the plist env and re-bootstrap.
- Smoke test: `node e2e/live-smoke.ts` (creates and deletes two throwaway accounts).

## Optional media forwarding

The default remains peer-to-peer WebRTC with up to eight people per call. On a test machine, install optional dependencies with `npm ci`, then run `SFU_IP=127.0.0.1 SFU_PORT=44444 npm start`. Without the optional mediasoup worker, leave `SFU_IP` unset.

For remote clients choose the local bind address and set `SFU_ANNOUNCED_ADDRESS` to the externally reachable address. Forward the same `SFU_PORT` over UDP and TCP through the firewall and container mapping. A web reverse proxy or tunnel alone does not expose these media ports. Use HTTPS for the app. Verify calls from outside your network. `SFU_STAGE_CAP` defaults to 8 and is clamped to 8–25 for Stages. Ordinary calls retain their limit.

**Privacy** — The worker terminates WebRTC encryption. The operator can access forwarded audio, camera and screen streams, including calls in encrypted DMs. Notify members before enabling this. The client requests consent and labels forwarded calls. Mesh Stage permissions depend on client cooperation. Forwarded Stages enforce speaker permissions at the server. TURN and the SFU are separate settings.

Run `npm run build:media` after changing the browser transport. Run `STAGE_LOAD=1 node e2e/forward.e2e.ts` with Chromium installed for a local fan-out check. This measures loopback delivery with synthetic sources, without real NATs or mobile devices.
