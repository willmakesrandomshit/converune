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
