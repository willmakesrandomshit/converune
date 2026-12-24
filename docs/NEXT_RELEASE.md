# Release of 24 December 2026

Live since 24 December 2026, 23:28 UTC, as `8954f93`, on top of `978b9a4`. What changed for people: [CHANGELOG](../CHANGELOG.md).

## Done and tested
| Part | Accepted when | Where |
|---|---|---|
| Lost and doubled messages | A repeated send is answered before slowmode, spam and key checks; a waiting message survives closing the page and arrives once | `src/server.ts`, `public/assets/outbox.js`, `test/retry.test.ts`, `e2e/signal.e2e.ts` |
| One permission decision | Server, inspector, View as and preview use the same function | `src/access.ts`, `src/inspector.ts`, `public/assets/access.js`, `test/access.test.ts` |
| Home, saved, follow, snooze | Works in open and encrypted runes; encrypted mentions are found on the device only | `src/catchup.ts`, `public/assets/catchup.js`, `test/home.test.ts` |
| Guides | Nobody reads a guide or quote they could not open in the chat, also in search, history and export | `src/guides.ts`, `public/assets/guides.js`, `test/guides.test.ts` |
| Events | Maybe and no, change, call off, calendar files, repeats across clock changes | `src/events.ts`, `src/when.ts`, `public/assets/events.js` |
| Forums, uploads, reports | Accepted answers; progress, stop, retry; one report entry for each message | `public/assets/app.js`, `e2e/together.e2e.ts` |
| Running a server | Wrong settings stop the start; readiness; capability view; full backup and restore into an empty place | `src/config.ts`, `src/backup-tools.ts`, `src/ops.ts`, `test/operate.test.ts` |
| Upgrade and way back | Old to new, back to old, forward again, full restore, on made-up data | `scripts/rehearse-upgrade.ts` |
| Example bots | Run as they are in the tests, including a refused request | `examples/`, `test/examples.test.ts` |
| Accessibility of the new pages | No axe findings (WCAG 2.1 AA rules) in nine themes and at 360 px | `e2e/accessible-pages.e2e.ts` |

## Last full check (24 December 2026, one Mac)
Type check clean. 172 of 172 server tests and 51 of 51 browser files passed on the first go. `npm audit --omit=dev`: 0. The version this started from had 150 and 49. The upgrade rehearsal from `978b9a4` passed. Speed: [BENCHMARKS](BENCHMARKS.md).

## Partly done
- `src/server.ts` and `public/assets/app.js` are still large. New parts live in their own files; the old ones were not split further.
- Hidden channels in encrypted runes share the rune's keys. The exact limit is in the [threat model](THREAT_MODEL.md).

## Not done in this release
- Bulk administration with a preview, new rune templates, and a new onboarding flow. The existing ones are unchanged.
- Calls: no change in this release. The existing browser tests still cover them.
- Website pages and new screenshots for it.

## Not verified
- Physical phones, screen readers, real push delivery, calls across strict networks, long use, and the size of the real database. Encryption has had no outside review.

## What happened at the deployment
A whole backup was made, verified and restored into an empty place; the new and the old version both opened that copy of the real data with no row lost, no broken reference and a clean integrity check. A second backup was made just before the restart. The server was ready again after about a second. `node e2e/live-smoke.ts` passed against the public address with two temporary accounts, which it removed: sign-up, encrypted rune and direct message, repeated send, files, hidden channel, inspector, guide, event, Home.

## How to go live and back
1. In the live folder, with the new code checked out beside it: `node src/ops.ts check` with the live settings, then `node src/ops.ts backup <new folder>` and `verify` it.
2. Merge the branch into `main`. That push starts the repository's checks. In the live folder `git pull --ff-only && npm ci --omit=dev`.
3. Restart the service. People reconnect by themselves within seconds.
4. Check `/readyz`, the admin page and a message between two accounts.

**Going back:** check out `978b9a4` in the live folder and restart. The old version opens the upgraded database; rehearsed. Only if data itself were damaged: stop, `node src/ops.ts restore <folder>`, which loses what was written since the backup.

## Next step for whoever continues
Bulk administration with a preview, built on `POST /channels/:id/access/preview`; then a review of calls on real devices.
