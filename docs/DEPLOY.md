# Hosted alpha deployment notes (wilbot.link/concord)

No secrets are stored in the repository or in these notes.

- Code: `git clone` of this repo at `~/.wilbot_state/concord/app`, `npm ci --omit=dev`. To update: `git pull && npm ci --omit=dev`, then `launchctl kickstart -k gui/$(id -u)/com.wilbot.concord`.
- Service: LaunchAgent `com.wilbot.concord` (loopback `127.0.0.1:8790`, `BASE_PATH=/concord`, `TRUST_PROXY=1`, `DATA_DIR=~/.wilbot_state/concord/data`; logs in `~/Library/Logs/Concord/`).
- Edge: Cloudflare Tunnel ingress rule `hostname: wilbot.link, path: ^/concord(/.*)?$ → http://127.0.0.1:8790`, placed before the `wilbot.link` catch-all. Config backup taken before the change (`config.yml.before-concord-*`). Rollback: restore that file and `launchctl kickstart -k gui/$(id -u)/com.wilbot.cloudflared`; stop the service with `launchctl bootout gui/$(id -u)/com.wilbot.concord`.
- Data: SQLite at `$DATA_DIR/concord.db`, backups every 6 h in `$DATA_DIR/backups` (last 14). Back up off-machine yourself; a restore has not been rehearsed.
- Platform admin: `cd ~/.wilbot_state/concord/app && DATA_DIR=~/.wilbot_state/concord/data node src/cli.ts make-admin <username>`.
- Close sign-ups: add `<key>REGISTRATION</key><string>closed</string>` to the plist env and re-bootstrap.
- Smoke test: `node e2e/live-smoke.ts` (creates and deletes two throwaway accounts).
