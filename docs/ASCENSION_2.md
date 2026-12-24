# Ascension, part II

Work after the release of 24 December 2026. Branch `feat/ascension-2`. **Nothing here is live**; each release needs the owner's approval.

| Area | What | State |
| --- | --- | --- |
| Encryption | Hidden channels with their own keys: `src/rooms.ts`, `client/e2ee.js`, tests in `test/rooms.test.ts` and `e2e/hidden-channels.e2e.ts` | Built and tested |
| Encryption | Key changes over 64 kB (large runes) | Built and tested |
| Speed | Channel rules are read once per channel, not once per person: with 1,000 people and 20 hidden channels a send went from about 330 ms to about 5 ms (`scripts/bench-rooms.ts`) | Built and measured |
| Administration | Many people or channels at once, with preview and undo: `src/bulk.ts`, `public/assets/bulk.js`, `test/bulk.test.ts`, `e2e/bulk.e2e.ts` | Built and tested |
| Getting around | Command palette, unread and last chat by keyboard, own shortcuts: `public/assets/palette.js`, `test/palette.test.ts`, `e2e/palette.e2e.ts` | Built and tested |

## Next
Onboarding and landing pages, Home and collections, calls, encrypted search and guides, discovery and libraries, mobile and desktop, splitting the largest files, public site.
