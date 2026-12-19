# Engineering ledger

## Latest verification

- `npm run bench:phone` checks the first message after reconnecting to an empty encrypted channel, opens 50 recent rows, pages through 1,321 encrypted messages and jumps back to the present. One local run in desktop Chromium with a 390 by 844 touch viewport rendered the latest message in 816 ms and completed navigation in 4,653 ms. JavaScript heap after forced garbage collection went from 3,562 to 3,840 KiB. This excludes browser process memory and disk usage. It does not measure a physical phone or sustained use. The timeline limit applies to displayed history in memory. MLS sync can still process earlier events.

- Local tests cover linking and removing devices in encrypted communities and DMs, including replacement after losing every device for one account, cancellation, owner nomination and unreadable prior history. A regression test checks that the MLS delivery log skips private-channel ciphertext while allowing later messages. These are functional checks of an unaudited implementation.
- `e2e/forward.e2e.ts` stops an active local test worker. Both clients disconnect and deliberately rejoin with audio on a replacement worker. The separate TURN run checks the receiving server's selected UDP ports against a disposable relay's allocation range.


- `npm test` passed 55 local tests. Added coverage for DM commits across multiple devices, scoped app access and revocation, backup authentication, worker supervision and two gateway processes sharing one origin.
- [GitHub Actions on 76f5e0e](https://github.com/willmakesrandomshit/converune/actions/runs/50441452765) tested PostgreSQL uploads, access checks, restart and durable deletion. It packaged and installed the JavaScript and Python SDKs. SQLite remains the primary database.
- The local Chromium suites exercised a virtual WebAuthn authenticator, single-use recovery, encrypted history backup and restore, 1,321-row paging, JSON transcript import and two transmitted camera encodings. `STAGE_LOAD=1` exercised 25 Stage participants across four local browser processes with synthetic streams. The 23 extra viewers reported zero lost packets during startup. This is not a network capacity estimate.
- `e2e/accessibility.e2e.ts` tests login, the chat view, keyboard switcher and a 390-pixel viewport with axe. `e2e/background.e2e.ts` injects a synthetic Chromium push with the app page closed and checks the service worker's notification request. The OS notification sink is simulated. No physical-device or native delivery claim.
- `test/media-recovery.test.ts` uses an injected worker lifecycle to simulate failure, a failed restart and subsequent recovery. It does not kill a live production media process.

## Earlier roadmap checks

- [CI on e7609b7](https://github.com/willmakesrandomshit/converune/actions/runs/50439401198) passed server tests, type checking, dependency audit, Docker build, browser suites, Android debug and unsigned iOS simulator builds. Device behavior and production deployment remain unverified.
- `e2e/forward.e2e.ts` verified forwarded audio, camera frames and speaker removal. The optional local Stage test exercised 2, 8 and 25 participants with synthetic streams. This was a local fan-out test.
- `e2e/workspace.e2e.ts` checks paging, drafts, mobile navigation, synthetic touch replies and safe text import. `e2e/two-users.e2e.ts` exercises encrypted search reuse.
- `node scripts/bench-history.ts` ran 1,500 real MLS DM sends in a local test server. One Windows run measured 887 ms for first recipient processing, 4 ms for a cached view and 2 ms for the newest 1,050 cached entries. This uses a memory store and excludes rendering, IndexedDB and network latency. During live chat the client trims above 1,200 rows to 1,050 at the latest position. Paging and search can exceed this.

The following entries are historical snapshots. Their feature limits and test totals describe earlier builds.

## Verified (evidence)
| Area | Evidence |
|---|---|
| Server regressions: 18 tests (accounts, DMs, sessions, replies/reactions/search, unread, presence, uploads, 2FA/recovery, lockout, proxy IP, export/delete, reports/timeouts/admin, bots/webhooks/discovery/import, voice signalling, base-path hosting, restart/resync, rate limits, CSP) | `npm test` 18/18 pass locally; also pass in GitHub Actions on Linux |
| Type safety | `npm run typecheck` clean (local + CI) |
| Real-browser flow, two isolated Chromium contexts: landing → signup + one-time recovery code → invite/join → live chat both ways → XSS payload inert → mention → reply → reaction → image upload decoded → search → unread badge → **voice: both peers `connected` and receiving audio bytes** → offline resync without duplicates → report → DM → theme | `npm run e2e` passes locally and in GitHub Actions (Linux). Voice test uses Chromium's fake mic and loopback ICE flags, so it proves signalling + media path, **not** behaviour across real NATs |
| Docker image builds | GitHub Actions `docker` job (`docker build`) succeeded. **The image has not been run** (no local Docker daemon) |
| Hosted deployment | LaunchAgent `com.wilbot.converune` on loopback :8790; Cloudflare tunnel rule `/converune`. `e2e/live-smoke.ts` against https://wilbot.link/converune: landing, legal pages, signup, authenticated WebSocket through Cloudflare, realtime delivery between two browsers, cleanup all passed. `verify-server.sh` green afterwards; other wilbot sites still 200 |
| Performance (loopback, one process) | docs/BENCHMARKS.md: 1,000 sockets / 100,000 deliveries, 0 lost, p99 14.7 ms |
| Dependency audit | `npm audit --omit=dev --audit-level=high` passes in CI; one runtime dependency (ws) |

## Built (feature list)
Accounts (scrypt, sessions with device list and revoke, TOTP 2FA, recovery codes, password change, lockouts) · communities/channels (text+voice), invites, roles, kick/ban/timeout, audit log, ownership transfer · messages (edit/delete/reply/reactions/Markdown/search/idempotent send/resync/unread/mentions) · image uploads · DMs and groups, blocks · presence/status · WebRTC audio mesh (≤8) · reports + platform admin/suspension (API only, no admin UI) · bots + webhooks · opt-in discovery · structure export/import · user data export · account deletion · 6-hourly backups · themes/accent/density/font/contrast/motion, keyboard shortcuts, quiet hours, muted channels · landing page and Terms/Privacy/Guidelines.

## Not verified / known weak spots
- Voice across real networks (no TURN; symmetric NAT/CGNAT users will fail), more than 2 participants (mesh code written, only the 2-peer path tested), Safari/Firefox (only Chromium tested).
- Desktop notifications, quiet hours, bot tokens via a real bot client, webhook posting from an external service: implemented; covered only by API tests or not at all in a browser.
- Accessibility: keyboard use, `<dialog>` focus trapping, ARIA labels and reduced-motion/high-contrast are implemented; **no screen-reader testing and no formal audit**.
- Message list is capped at 400 DOM rows with "Load older"; not virtualised; not tested with very large histories.
- Backups are written but **a restore has never been rehearsed**.
- No admin UI; moderation of the hosted instance is via API/CLI. No automated abuse or illegal-content detection.
- Mobile layout checked only at 390 px in Chromium emulation.
- Single node, single SQLite file on a personal Mac: no failover, no off-site backups.

## Not built
TURN, SFU for large video calls, native apps, push/email, threads/forums/polls/events, custom emoji, passkeys, federation, importers, SDKs/OAuth, Postgres, scheduled messages, appeals workflow, independent security audit.

## Decisions / risks needing the owner
- **Licence:** AGPL-3.0 added provisionally (ADR 0002). Owner to confirm.
- **E2EE:** implemented for DMs, group chats, community channels (default for new communities) and images (ADR 0003, MLS via unaudited `ts-mls`; images AES-256-GCM via WebCrypto). Tested with a real MLS client against the server, SQLite byte scans, tampering, non-member, kick/leave/rejoin, concurrent-epoch and two real Chromium browsers. Not built: adding devices to an existing account's groups, key backup, encrypted search/bots/webhooks, adding members to existing DMs. Late joiners cannot read history from before they joined. No independent audit. Pre-existing plaintext DMs are read-only.
- **Name:** "Converune" (renamed from Concord on 2026-12-18 because Concord collided with existing products, docs/RESEARCH.md). One web search for the exact term found no product or company using it. That is **not** a trademark clearance; no trademark register was searched. Owner to decide whether to clear it before wider promotion.
- **Brand:** original mark, icon, palette, social images and design system added (docs/DESIGN.md). The wordmark is system-font text, not custom lettering. No contrast audit with tools has been run.
- **Hosting:** open public signups on a home machine means the owner is the de-facto operator/moderator (illegal-content reports, takedowns, abuse). Legal pages name no contact other than the GitHub repo. Consider `REGISTRATION=closed` or an invite-only phase if that is too much.
- The earlier static page at `/converune` in the Next.js release directory is now shadowed by the tunnel rule and can be removed.

## Typing, pins, custom emoji (2026-12-18)
Typing: WebSocket `typing` event, rebroadcast only to channel members, 3 s throttle per channel (a global throttle bug was caught by the E2E and fixed), 6 s expiry. Pins: `pins` table, admins only in communities, any participant in DMs, 50 per channel, `message.update` broadcast; encrypted channels list only pinned messages already decrypted on the device. Custom emoji: `emojis` table, admin upload of PNG/GIF/WebP up to 256 KB with the type sniffed from content (not trusted from the client), 50 per community, unique case-insensitive names, membership checked on every download, served with a sandbox CSP; rendered by replacing `:name:` after decryption. **Verified:** 3 new server tests (permissions, outsiders get 404, bad uploads refused, cap/duplicates, typing reaches only members) and the two-browser E2E (typing line, admin pins, member sees no Pin button, pinned list, emoji upload and rendering in an encrypted community). **Limits:** custom emoji bytes are visible to the server; no emoji in reactions; no emoji autocomplete picker; no animated-emoji checks; threads, stickers, forums remain unbuilt.

## Start-up watchdog, badges, desktop shell (2026-12-18)
A report that `/converune/app` "is not working" could not be reproduced: production returned 200 for every asset, a fresh Chromium rendered the sign-in page, and a copy of the production database signed in as an existing account rendered normally. Real weakness found and fixed: every start-up failure (slow `/me`, hung encryption set-up, an exception while drawing, a blocked script) left a blank page. Now a classic-script watchdog (`watchdog.js`) and a hardened `boot()` show an error panel with Reload and reset buttons; verified in Chromium for blocked-script, signed-in and signed-out starts. **Not tested: Safari and Firefox** (not installed here), so the reporter's actual cause is unconfirmed. Badges (`verified`, `og`): `users.badges`, operator-only CLI (`grant-badge`/`revoke-badge`), shown in messages and member lists; covered by a unit test. Granted on production to `wil` and `Eyebux` after a database backup; `wil` also made platform admin. Desktop: `desktop/` Rust (Tauri 2) shell, builds, opens a native window loading the app, global push-to-talk via one-way event (page side E2E-verified; the physical hotkey, signing, installers and Windows/Linux are not verified).

## Voice controls, member list, UI pass (2026-12-18)
Speaking indicators (a level meter on each microphone stream, measured locally; sidebar, call strip and camera tiles), mute and deafen (state relayed so others see it), push-to-talk (chosen key with release delay, or a hold button; **only while the tab has focus**, a browser limit), device picker for microphone, speaker (where `setSinkId` exists) and camera with live switching, a microphone test meter, output volume, echo/noise/gain toggles. UI: inline SVG icons, call card, user panel, right-hand member list with presence and roles, refined rail and channel list. **Verified in the two-browser E2E:** bob sees alice's speaking indicator from the fake microphone; mute shows a marker and stops her indicator; deafen mutes incoming audio; push-to-talk keeps the track disabled until the key is held and closes it after release; switching microphones mid-call keeps audio flowing; camera and screen steps still pass. **Not verified:** real microphones and speakers (Chromium fake devices only), speaker selection (`setSinkId` not exercised), Firefox/Safari, screen readers, the member list at scale, mobile layout beyond the 390 px screenshot. No per-person volume, soundboard or voice effects.

## Video and screen sharing (2026-12-18)
Built on the existing WebRTC audio mesh, now using "perfect negotiation" so either side can add or remove tracks at any time. Camera (up to 720p30, capped ~1 Mbps) and screen share (up to 1080p30 with audio where the browser provides it, capped ~2.5 Mbps) appear as tiles in a stage above the chat; click to enlarge, full-screen button; the sidebar shows who is live. The server only relays signalling and a share-state flag. **Verified:** two real Chromium browsers using Chromium's fake camera and screen sources: camera tile appears, bob decodes real frames, screen share adds a second tile (both tiles show a decoded picture), enlarging, stopping each, and rejoining mid-share all work; audio still flows. **Not verified:** a real desktop capture or real camera, more than two peers (mesh glare handling is by design, untested with 3+), Firefox/Safari, mobile browsers, strict NATs (no TURN), bandwidth behaviour. Media is DTLS-SRTP in transit, not MLS end-to-end encrypted. Known gaps vs Discord: no SFU/Go Live audiences, stage channels, stream-quality choice, speaking indicators, push-to-talk, device picker.

## Rename to Converune (2026-12-18)
Done and verified on the renamed tree: typecheck clean, 32 unit/integration tests pass (28 earlier plus 4 new: legacy `/concord` redirect, `converune.db`/`concord.db` fallback, website pages, demo-account sweep), two-browser E2E passes (including encrypted DM and community). The website's live demo was run in Chromium against a real server: two throwaway accounts, real MLS encryption, ciphertext shown next to plaintext, accounts deleted. Screenshots are regenerated from the running app with real encrypted messages decrypted by a real browser.
Deployed 2026-12-18: DB and tunnel config backed up first; LaunchAgent `com.wilbot.converune` (with `LEGACY_BASE_PATH=/concord`); tunnel rule for `/converune` added and `cloudflared` restarted; GitHub repo renamed to `converune`. Afterwards: `/converune/` 200, `/concord/app` 301 to `/converune/app`, `/`, `/chat`, `/code` 200, `/beta/cocode` 401 as before, `verify-server.sh` all green, `e2e/live-smoke.ts` against `https://wilbot.link/converune` PASS (signup, WebSocket, encrypted community and DM through Cloudflare, cleanup), and the website demo passed live in Chromium. Existing production database (`concord.db`, auto-detected) was carried over unchanged.
Compatibility by design: the old database file is auto-detected; the browser key store keeps its legacy IndexedDB name so existing encrypted-message keys survive; structure exports in either format import.

## History
Pass 1 foundation → pass 2 DMs/sessions/dialogs/mobile → pass 3 (this) the public-alpha build, repo, CI, hosting. Commit history in git.
