# Roadmap

Honest and unordered by promise: this is a one-person alpha. See [docs/LEDGER.md](docs/LEDGER.md) for what is built and verified today.

**Next**
- Verify relay-only calls behind strict NATs with an operator-configured TURN server
- A media server (SFU), enforced Stage permissions and independent media encryption review
- Profile the windowed timeline on large encrypted histories and bound in-memory history
- Email-free account recovery improvements; passkeys
- Accessibility audit with real assistive-technology testing
- Importers using only official, user-authorised exports of other platforms (never account tokens or scraping)

**Later**
- ~~End-to-end encrypted DMs, group chats, community channels and images~~ done (MLS, unaudited library). Next: adding devices and members to existing DMs, key backup, encrypted search index, independent audit
- Thread archive controls, forum tags, durable polls, recurring events and reminders
- Optional Postgres backend and multi-node scaling
- Native apps, public bot SDKs
- Federation research

**Not planned:** ads, tracking, ID/face-scan age checks, selling data.
