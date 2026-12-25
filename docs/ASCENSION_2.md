# Ascension, part II

Work after the release of 24 December 2026. Branch `feat/ascension-2`. **Nothing here is live**; each release needs the owner's approval.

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
| Public site | Real pictures instead of drawn examples (`scripts/shots-tour.ts`), wrong claim about cameras removed, guide for people and rune owners in the docs | Built, not live |

Known limit: a rune can have 500 threads and posts in all, archived ones included. Raising it needs the channel list to stop loading every post.

## Next
Encrypted guides (design in `docs/adr/0005-encrypted-guides.md`), project spaces, recurring and richer events, finer roles, mobile and desktop builds, splitting the largest files.

## Checkpoint, 25 December 2026
Branch `feat/ascension-2`, from the released `8954f93`. Nothing here is live. Last full run: types clean, 199 of 199 server tests, 59 of 59 browser tests, then the export, privacy text and comparison page changed and the server tests and five affected browser tests passed again. Upgrade from `8954f93`, going back and a full restore were rehearsed with made-up data. Not tested: real headsets and mobile networks, real phones, a deployment.

Next action: ask the owner before going live. After that, start with the first item under Next.
