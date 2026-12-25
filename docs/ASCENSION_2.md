# Ascension, part II

Work after the release of 24 December 2026. The table is the release of 25 December 2026, approved by the owner. Later work needs a new approval.

| Area | What | State |
| --- | --- | --- |
| Encryption | Hidden channels with their own keys: `src/rooms.ts`, `client/e2ee.js`, tests in `test/rooms.test.ts` and `e2e/hidden-channels.e2e.ts` | Built and tested |
| Encryption | Key changes over 64 kB (large runes) | Built and tested |
| Speed | Channel rules are read once per channel, not once per person: with 1,000 people and 20 hidden channels a send went from about 330 ms to about 5 ms (`scripts/bench-rooms.ts`) | Built and measured |
| Administration | Many people or channels at once, with preview and undo: `src/bulk.ts`, `public/assets/bulk.js`, `test/bulk.test.ts`, `e2e/bulk.e2e.ts` | Built and tested |
| Getting around | Command palette, unread and last chat by keyboard, own shortcuts: `public/assets/palette.js`, `test/palette.test.ts`, `e2e/palette.e2e.ts` | Built and tested |
| Calls | Quality of every connection in plain words, a report without names or addresses, connect again; follow a headset plugged in or out; move a call to another device; forwarded calls come back after a dropped connection: `public/assets/calls.js`, `test/calls.test.ts`, `e2e/call-panel.e2e.ts`, `e2e/forward.e2e.ts`. Hiding IP addresses is unchanged. Not tested with real headsets or on real mobile networks | Built and tested |
| Newcomers | Front page read before joining, up to six first steps, totals for admins from five newcomers on; Discover by word, topic and language; templates changed before use; the rune's name opens its menu: `src/front.ts`, `public/assets/front.js`, `test/front.test.ts`, `e2e/front-page.e2e.ts` | Built and tested |
| Personal | Collections and private notes over saved messages, arranged Home, channels kept on Home, unfinished messages on other devices (off until chosen). One box locked with the vault key: `src/shelf.ts`, `public/assets/shelf.js`, `test/shelf.test.ts`, `e2e/shelf.e2e.ts` | Built and tested |
| Community | Forums: list with author, beginning, replies and activity; posts kept at the top; similar posts while typing; drawer bug on phones. `src/forum.ts`, `public/assets/forum.js`, `test/forum.test.ts`, `e2e/forum.e2e.ts` | Built and tested |
| Encryption | Search through a whole encrypted rune or chat on the device, and a library of files, links and pins: `src/library.ts`, `public/assets/library.js`, `test/library.test.ts`, `e2e/library.e2e.ts`. 20,000 messages: 57 ms for the first list, under 1 ms after (`scripts/bench-library.ts`) | Built and tested |
| Public site | Real pictures instead of drawn examples (`scripts/shots-tour.ts`), wrong claim about cameras removed, guide for people and rune owners in the docs | Built and tested |

## Part III: built after that release, approved for release on 25 December 2026
On the branch `feat/ascension-3`. Needs its own approval.

| Area | What | State |
| --- | --- | --- |
| Speed | 10,000 threads and posts in a rune instead of 500. Channel list 28 ms, forum 47 ms, search 31 ms with 10,000 posts: `src/forum.ts`, `test/forum.test.ts` | Built and measured |
| Community | 17 role permissions, managing roles below your own, roles that end by themselves, reports without administrators: `src/roles.ts`, `public/assets/roles.js`, `test/role-rules.test.ts`, `e2e/roles.e2e.ts` | Built and tested |
| Community | Events with places and a waiting list, hosts, names shown or not, a reminder of your own: `src/events.ts`, `test/events.test.ts`, `e2e/events.e2e.ts` | Built and tested |
| Community | Projects: boards of tasks for a channel, two people at once without losing anything: `src/papers.ts`, `public/assets/projects.js`, `test/papers.test.ts`, `e2e/papers.e2e.ts` | Built and tested |
| Encryption | Guides and projects in encrypted runes, sealed and signed (`docs/adr/0005-encrypted-guides.md`): `client/e2ee.js`, `public/assets/papers.js`, `sealed-guides.js` | Built and tested, not reviewed by anybody outside |
| Personal | Levels rune by rune, @everyone off, words of your own, one list of exceptions, a test push: `public/assets/notices.js`, `test/push.test.ts`, `e2e/notices.e2e.ts` | Built and tested; push to real phones not |
| Personal | Mentions in encrypted runes are found on the device and counted. Before, they only counted in the channel that was open | Fixed and tested |
| Personal | Devices with names and the day they were used, sign out all others, a notice when somebody signs in. A device that was signed out no longer gets push notifications (it did before) | Built and tested |
| Desktop | Links open in the browser, the Dock brings the window back, unread count, `desktop/pack-mac.sh` packs an app and a disk image. Checked on one Mac; not signed for other people's | Built and tested on macOS |
| Code | Roles, rune settings, papers, notifications and the settings screen have files of their own | Done, `app.js` and `server.ts` are still large |

## Next
Signed desktop and mobile releases (needs paid developer accounts, so not while the budget is zero), updates of the desktop app by itself, Windows and Linux builds, tests on real phones and headsets, an outside review of the encryption, smaller `app.js` and `server.ts`.

## Release of 25 December 2026
Merged with four releases made on `main` meanwhile. Types clean, 210 of 210 server tests, 62 of 62 browser tests. The upgrade, the way back and forward again were rehearsed on a private copy of the real data: no row lost, no broken reference. Not tested: real headsets, real phones, mobile networks.

## Checkpoint, 25 December 2026, evening
`feat/ascension-3` is merged with `main` at `d62a258`. Types clean, 231 of 231 server tests, 67 of 67 browser tests, desktop unit tests pass. The upgrade, the way back and forward again were rehearsed on made-up data and on a private copy of the real data: no existing row changed, no broken reference. Way back: `d62a258`.
Not tested: real phones and headsets, push to real devices, mobile networks, the desktop hotkey on a keyboard, Windows and Linux.
The owner approved it the same evening. Release steps: the ones under "How to go live and back" in `docs/NEXT_RELEASE.md`.
