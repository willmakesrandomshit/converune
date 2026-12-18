# Converune vs Discord: feature matrix

Status key: **Yes** = built and covered by a test or the browser E2E. **Partial** = works with stated limits. **No** = not built.
This was audited against the code in this repository on 2026-12-18. Discord's feature set changes; this list is from the author's knowledge, not an official Discord inventory, so treat it as a working checklist.

## Accounts and identity
| Feature | Status | Notes |
|---|---|---|
| Register / log in / log out | Yes | Username + password (scrypt). No email required. |
| Two-factor authentication (TOTP) + recovery code | Yes | |
| Active sessions list + revoke | Yes | |
| Change password, export data, delete account | Yes | |
| Platform admin + badges (verified, OG) | Yes | Granted by operator CLI only. |
| Presence: online, idle, do-not-disturb, invisible + custom status text | Yes | Do-not-disturb is a displayed state only; it does not yet silence notifications. Idle is set manually (no automatic idle detection). |
| Profile bio | Yes | 300 characters. Shown via the profile API; no profile card UI yet. |
| Avatar / banner images | No | Initial-letter avatars only. |
| Per-server nickname | Yes | Shown in the member list. Message authors still show the username. |
| Pronouns, connections, linked accounts | No | |
| Phone / email verification | No | Deliberately absent (no email/phone collected). |
| Account switching | No | |

## Servers (communities)
| Feature | Status | Notes |
|---|---|---|
| Create / rename / delete / leave / transfer ownership | Yes | |
| Invites (expiry, max uses, hashed) | Yes | |
| Public discovery | Yes | |
| Server icon / banner | No | |
| Roles: owner / admin / member | Yes | |
| Custom roles with colours and per-permission toggles | No | Needs a schema change to drop the role CHECK constraint. |
| Channel permission overrides / private channels | No | Complicated by the one-MLS-group-per-community design. |
| Kick / ban / timeout | Yes | |
| Audit log | Yes | |
| Reports + moderation queue | Yes | |
| Auto-moderation rules, raid protection | No | |
| Onboarding / rules screening / membership screening | No | |
| Server boosts, premium tiers | No | Out of scope (no payments). |
| Server templates | No | |
| Community export | Yes | |
| Scheduled events | No | |
| Vanity URLs | No | |

## Channels
| Feature | Status | Notes |
|---|---|---|
| Text and voice channels | Yes | |
| Create / delete channel | Yes | |
| Rename channel, topic, slowmode | Yes | Admins only; members are throttled, admins exempt. |
| NSFW flag | Partial | Stored and sent to clients; no age gate or warning screen yet. |
| Categories and drag-reorder | No | |
| Threads | No | |
| Forum channels | No | |
| Stage channels | No | |
| Announcement channels / follow | No | |
| Voice channel text chat | No | |

## Messaging
| Feature | Status | Notes |
|---|---|---|
| Send, edit, delete | Yes | |
| Replies | Yes | |
| Reactions (unicode) | Yes | |
| Reactions with custom emoji | No | |
| Markdown: bold, italic, strike, inline code | Yes | |
| Code blocks, block quotes, headings, bullet lists, underline, spoilers | Yes | Rendered with DOM APIs, not innerHTML. No syntax highlighting. |
| Mentions (@user, @everyone) with unread badge | Yes | Detected on the client, so it also works for encrypted channels. |
| Role mentions, channel links | No | |
| Pins | Yes | |
| Typing indicators | Yes | |
| Attachments / images (E2EE) | Yes | |
| Image previews inline | Yes | |
| Link previews / embeds | No | Server-side fetching creates SSRF risk; would need a hardened design. |
| Custom emoji | Yes | Stored server-side, not E2EE. |
| Stickers | No | |
| GIF picker | No | Needs a third-party API key. |
| Emoji picker / `:name:` autocomplete | No | |
| Polls | No | |
| Message forwarding, bookmarks, drafts | No | |
| Search (unencrypted channels) | Yes | |
| Search in encrypted channels | No | Server cannot read them; client-side index not built. |
| Message history paging | Yes | |
| Read state / unread badges | Yes | |
| Slash commands / interactions / components | No | |
| Voice messages | No | |

## Direct messages
| Feature | Status | Notes |
|---|---|---|
| 1:1 DMs, group DMs (E2EE) | Yes | |
| Block users | Yes | |
| Friends list / friend requests | No | |
| Message requests | No | |

## Voice, video, streaming
| Feature | Status | Notes |
|---|---|---|
| Voice channels (WebRTC mesh, up to 8) | Yes | Unverified at larger sizes or on strict NATs. |
| Video, screen share | Yes | |
| Speaking indicators, mute, deafen | Yes | |
| Push-to-talk, device picker | Yes | |
| Per-user volume | No | |
| Noise suppression toggle | No | |
| Soundboard, voice effects | No | |
| Go Live / stream to many viewers (SFU) | No | |
| Direct voice/video calls in DMs | No | |
| TURN relay | No | Operator-configurable ICE servers only. |

## Notifications and UX
| Feature | Status | Notes |
|---|---|---|
| Desktop notifications, quiet hours, mute channel | Yes | |
| Ctrl+K search | Yes | |
| Quick switcher (Ctrl/Cmd+K), shortcut list (Ctrl/Cmd+/) | Yes | Search moved to Ctrl/Cmd+Shift+F. |
| Themes / accent colour | Yes | |
| Compact mode / font scaling | No | |
| Mobile app | No | The web app is responsive but not natively verified on phones. |
| Push notifications when closed | No | |
| Desktop app | Partial | Rust/Tauri shell builds and launches; unsigned, no installers. |
| Accessibility audit | No | |

## Developer platform
| Feature | Status | Notes |
|---|---|---|
| Bots with tokens | Yes | |
| Incoming webhooks | Yes | |
| Outgoing webhooks / gateway for bots | Partial | Bots use the same REST + WebSocket as users. |
| Slash commands, OAuth2 apps, embeds | No | |
| Public API docs | Yes | |

## Security and privacy (where Converune differs on purpose)
End-to-end encryption by default using an **unaudited** MLS implementation. Voice/video use DTLS-SRTP, not MLS. Custom emoji images are server-readable.
