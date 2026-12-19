# Federation feasibility

Status proposed. Federation remains disabled. No remote server can request membership or read local rooms through this design.

## Which data could travel?

The smallest useful experiment is following public announcements between two consenting operators. Keep encrypted rooms, DMs, presence, account recovery, attachments, search, voice, invites and moderation reports local. A public listing alone cannot authorize publication of a room's messages.

| Option | What it supplies | Gap for Converune |
|---|---|---|
| [ActivityPub](https://www.w3.org/TR/activitypub/) | Actor inboxes, outboxes, follow and delivery semantics | A public announcement can map to a Note. Audience controls, deletion and moderator trust need explicit local policy. |
| [Matrix server-server](https://spec.matrix.org/latest/server-server-api/) | Signed events, room state, authorization and history synchronization | Mapping Converune roles, individual overrides and MLS membership to remote room state would require a separate state machine. |
| [MLS](https://www.rfc-editor.org/rfc/rfc9420.html) | Group key agreement and ordered membership changes | Operators must still agree on identity, delivery order, retention and authorization. |

## Proposed experiment

1. Start with an offline fixture between two test instances. Use synthetic posts and an operator-configured list of permitted domains. Require an administrator and the author to opt into each publication.
2. Use immutable origin-qualified IDs and retain a deduplication record per remote activity. Quarantine unknown senders. Reject redirects and private network destinations. Cap body size, queued work and retries. A remote post cannot execute commands, mention everyone, fetch a preview or inherit local privileges.
3. Record the origin and local moderator decisions separately. A deletion creates a tombstone that prevents late deliveries from restoring a post. State clearly that an external operator may keep copies.
4. Verify duplicate and out-of-order delivery, rotated server identity, clock skew, retries after partition, removal of trust and local blocks. Confirm zero outgoing requests for private content. Require privacy review before any network pilot.

Recommendation for this alpha is to keep local communities independent and evaluate a public-only ActivityPub adapter first. A bridge to encrypted conversations would need separate consent, device identity verification, conflict resolution and an independent audit.
