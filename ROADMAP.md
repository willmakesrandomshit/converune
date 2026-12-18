# Roadmap

Honest and unordered by promise: this is a one-person alpha. See [docs/LEDGER.md](docs/LEDGER.md) for what is built and verified today.

**Next**
- TURN relay support and documentation for voice behind strict NATs
- A media server (SFU) so video scales past a few people; TURN relay; voice/video E2EE; global push-to-talk and per-person volume (needs a desktop app)
- Message virtualisation for very large histories
- Email-free account recovery improvements; passkeys
- Accessibility audit with real assistive-technology testing
- Importers using only official, user-authorised exports of other platforms (never account tokens or scraping)

**Later**
- ~~End-to-end encrypted DMs, group chats, community channels and images~~ done (MLS, unaudited library). Next: adding devices and members to existing DMs, key backup, encrypted search index, independent audit
- Threads and forums, polls and events
- Optional Postgres backend and multi-node scaling
- Native apps, public bot SDKs
- Federation research

**Not planned:** ads, tracking, ID/face-scan age checks, selling data.
