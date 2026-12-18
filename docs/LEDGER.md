# Engineering ledger (last updated 2026-12-18)

## Verified working (automated tests, `npm test`: 4/4 pass; plus manual browser check)
- Register / login / logout, scrypt hashing, hashed session tokens, case-insensitive unique usernames.
- Communities, default #general, admin-created channels, expiring/limited hashed invites.
- Roles owner/admin/member; kick and ban (ban blocks rejoin); role changes (owner only); audit log (admin-readable).
- Messages: send, edit (author only), delete (author or admin), persistence in SQLite, restart-safe.
- Real-time over WebSocket to members only; kicked users stop receiving immediately.
- Idempotent send (nonce) and `?since=rev` resync -> no loss/duplicates after reconnect (API-level test; UI reconnect path **not** browser-tested).
- Rate limits on auth, community creation, joins, messaging. Security headers + CSP on static client.
- Real browser: registered, saw live message from a second account, sent a reply, HTML escaped. Tested at one viewport only; dark theme only observed.

## Not built yet (everything else in the directive)
DMs/groups, voice/video/screen share, threads/forums, reactions/emoji, uploads, search, notifications, presence, friends/blocking, scheduled messages, polls/events, workspaces, themes/extensions, discovery, migration tooling, bots/OAuth/webhooks/SDKs, passkeys/2FA, session management UI, export/delete, reports/appeals/automod, E2EE, virtualised list, Postgres, Docker, CI, desktop app, accessibility audit, performance benchmarks.

## Known defects / caveats
- Client uses `prompt()` for create/join/invite: placeholder UX, to be replaced by real dialogs.
- Message list not virtualised; initial load capped at 50.
- WS auth is first-frame token; sockets are not re-validated if a session is revoked (logout leaves open sockets alive).
- In-memory rate limiter resets on restart.
- Logo and visual identity not created; name uncleared.
- No tsc typecheck, no CI, no lint, no licence file.

## Decisions
ADR 0001 (stack), ADR 0002 (licence: recommended, unapproved).

## Next actions
1. Owner: approve licence and name direction. 2. Fix: close WS on logout; session list/revoke. 3. Replace prompt() UX with real dialogs; Playwright E2E with two browser contexts. 4. Docker + CI. 5. DMs, then uploads, then LiveKit voice spike.
