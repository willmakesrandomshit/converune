# Engineering ledger (last updated 2026-12-18, second pass)

## Verified working
Automated: `npm run typecheck` clean; `npm test` 6/6 pass; `npm run e2e` passes (real Chromium, two isolated browser contexts + a 390px phone viewport).
- Register / login / logout, scrypt hashing, hashed session tokens, case-insensitive unique usernames.
- Session management: list devices, revoke any session; revoking or logging out closes that session's live WebSockets (tested); heartbeat also drops sockets whose session vanished.
- Communities, default #general, admin-created channels, expiring/limited hashed invites.
- Roles owner/admin/member; kick and ban (ban blocks rejoin); role changes (owner only); audit log (admin-readable).
- Direct messages (1:1, idempotent, from either side) and group chats (up to 10 people). Third parties get 404. DMs/groups have no invites, channels, kick or admin-delete. Recipients learn of new DMs live.
- Blocking: blocks DM creation in either direction and mutes sending in an existing DM; unblock restores it.
- Messages: send, edit (author only), delete, SQLite persistence, restart-safe; idempotent sends and `?since=rev` resync (no loss/duplicates; browser-tested with offline then reload).
- Real-time over WebSocket to members only; kicked users stop receiving immediately.
- Rate limits; CSP + security headers; message text rendered via textContent (browser-tested with an `<img onerror>` payload).
- UI: native `<dialog>` modals replace `prompt()`; settings panel (devices, blocklist); mobile drawer for the sidebar; AA-contrast accent in light theme.

## Written but NOT verified
- `Dockerfile`, `docker-compose.yml`: the Docker daemon was not running, so the image has **never been built or run**.
- `.github/workflows/ci.yml`: never executed (no remote repository yet).

## Not built yet
Voice/video/screen share, threads/forums, reactions/emoji, uploads, search, notifications, presence, friends, scheduled messages, polls/events, workspaces, themes/extensions, discovery, migration tooling, bots/OAuth/webhooks/SDKs, passkeys/2FA, data export/delete, reports/appeals/automod, E2EE, virtualised list, Postgres, desktop app, formal accessibility audit, performance benchmarks.

## Known defects / caveats
- Group chats cannot be left or renamed; no adding people afterwards.
- Message list not virtualised; initial load capped at 50; no unread indicators or notifications.
- Settings dialog: Cancel button wraps onto its own row.
- In-memory rate limiter resets on restart; client IP is the socket address (not proxy-aware).
- Dark theme only checked in pass one; light theme in pass two. No formal accessibility audit.
- Name **Concord** is uncleared with known conflicts (docs/RESEARCH.md). No logo. No licence file.

## Decisions
ADR 0001 (stack), ADR 0002 (licence: recommended, unapproved). Name changed Hearthline -> Concord at owner request.

## Next actions
1. Owner: approve licence; decide whether to keep the name. 2. Build the Docker image and prove a clean self-host. 3. Secure uploads, then search, notifications, presence. 4. LiveKit voice spike (needs a media server; not started). 5. Postgres data layer. 6. Passkeys/2FA.
