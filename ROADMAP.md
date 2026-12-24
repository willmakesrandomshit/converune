# Roadmap

Honest and unordered by promise: this is a one-person alpha. See [docs/LEDGER.md](docs/LEDGER.md) for what is built and verified today.

## Available in source

- Default mesh calls and opt-in server forwarding with enforced Stage publishing, two camera quality layers and worker restart. A disconnected call requires a deliberate rejoin.
- Local encrypted search snapshots and windowed timelines. Backward paging trims loaded rows over 1,200 to 1,050 and labels historical snapshots that may omit later encrypted edits.
- Thread archiving, forum tags, timed open-channel polls, recurring events, RSVP reminders, join limits and role ordering.
- Optional passkeys, email-free recovery code replacement, per-conversation device linking, removal and approved replacement in DMs and communities, adding a friend to an existing group DM and [encrypted cache backups](docs/adr/0003-e2ee.md). Backups exclude live sending state.
- Channel-scoped command apps and installable [SDK packages](docs/API.md) published as GitHub Actions artifacts.
- Android and iOS web shells with downloadable debug APK and simulator builds in GitHub Actions. Mobile shortcuts and swipe replies. Local browsing of authorized Discord and Slack JSON transcripts.
- Optional PostgreSQL attachment storage and separate WebSocket gateways with one authoritative SQLite application process. See [deployment](docs/DEPLOY.md) and [federation research](docs/adr/0004-federation.md).

- Home across runes, guides for open runes, an access inspector with a preview of permission changes, called-off and changed events with calendar files, accepted forum answers, upload progress with stop and retry.
- Checked settings, readiness, an admin view of what is switched on, and whole backups with uploaded files.

## Still open

- Verify strict NATs with operator TURN, cross-host load and worker failures on production hardware. Obtain independent media privacy and MLS reviews.
- Test prolonged encrypted sessions, calls, notification delivery and assistive technology on physical phones. Verify signed distributions and background call integration.
- Separate cryptographic groups for private channels: today every member's device holds the keys of the whole encrypted rune, and the server alone keeps a hidden channel from the others (see the [threat model](docs/THREAT_MODEL.md)). Guides in encrypted runes need this first. Recovery still requires a participant with working keys. See the [device and isolation review](docs/adr/0003-e2ee.md).
- Full relational PostgreSQL storage and independent application writers. Public package registries and general third-party OAuth authorization require separate rollout decisions. Federation remains research only.

**Not planned:** ads, tracking, ID/face-scan age checks, selling data.
