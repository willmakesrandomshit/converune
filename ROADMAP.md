# Roadmap

Honest and unordered by promise: this is a one-person alpha. See [docs/LEDGER.md](docs/LEDGER.md) for what is built and verified today.

## Available in source

- Opt-in server forwarding with server-enforced Stage publishing. Default mesh relies on cooperative clients.
- Device-only encrypted search snapshots, windowed history and live history trimming.
- Thread archiving, forum tags, timed polls in open channels, recurring events and in-app RSVP reminders.
- Join limits and pauses, role ordering, typed bot interactions and JavaScript and Python SDK source.
- Android and iOS web shells, mobile navigation and swipe replies. Local browsing of a single official Discord messages transcript.

## Still open

- Verify relay-only calls behind strict NATs with operator TURN. Test distributed load, simulcast and recovery from media worker failures. Obtain an independent media privacy review.
- Bound history during continuous backward paging and profile long encrypted sessions on phones.
- Improve email-free recovery, add passkeys, support additional devices and members in existing encrypted DMs and provide encrypted key backup. Obtain an independent MLS audit.
- Test with assistive technology and physical phones. Verify background delivery, mobile call handling and signed releases.
- Expand import coverage using only official, user-authorised exports. Publish SDK packages and add application authorization.
- Optional PostgreSQL storage, coordinated multi-node delivery and federation research.

**Not planned:** ads, tracking, ID/face-scan age checks, selling data.
