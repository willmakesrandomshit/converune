# Threat model (alpha; **no independent audit**)

**Assets:** accounts, message content, uploads, availability. **Not protected:** message confidentiality from the server operator or host. Encrypted communities (default), DMs and group chats are E2EE (MLS via the unaudited `ts-mls`, images AES-256-GCM, see ADR 0003) with visible metadata; communities created with encryption off are plaintext; TLS (via Cloudflare) protects transit only.

## Controls in place (most are exercised by tests in `test/`; WS frame-size, quota and heartbeat limits are implemented but not specifically tested)
| Threat | Control |
|---|---|
| Credential stuffing / brute force | scrypt hashes; per-IP and per-username lockout; constant-time verify incl. unknown users |
| Stolen DB | sessions, invites, recovery codes, bot tokens, webhook tokens stored as SHA-256 hashes of 256-bit random values; TOTP secret is stored plain (needed to verify) so DB access exposes 2FA seeds |
| Optional sign-in (email, Google, Discord) | links and tickets are random, hashed, short-lived and used once; links are built from an address an admin saved, never from the Host header; a provider answer needs a secret held by the browser that began it; accounts are never merged by address; two-factor still applies; provider and mail secrets sit in `signin.json` (mode 600), outside the database and its backups |
| Session theft/lingering | ends 30 days after the last visit (a year for guests, who have no other way in), device list, remote revoke closes live sockets (code 4401); password change revokes others |
| 2FA replay | accepted TOTP step recorded; reuse rejected |
| Broken access control | role + membership re-checked on every REST call and every WS delivery; DMs have no admin role; file download checks membership each time |
| XSS | no `innerHTML` with user data; Markdown built with DOM nodes; links `noopener nofollow`, http(s) only; strict CSP (`script-src 'self'`) |
| Malicious uploads | magic-byte sniff, allowlist PNG/JPEG/GIF/WebP, no SVG, size and per-user quota, served `nosniff` with sandbox CSP behind auth |
| Spam / abuse | registration and message rate limits, global signup cap, timeouts, bans, reports with snapshots |
| Proxy spoofing | forwarded-IP headers trusted only when enabled **and** the TCP peer is loopback |
| WS abuse | 64 KB frames, 200 msgs/10 s, per-IP socket cap, 5 s auth deadline, heartbeat |
| Data loss | `VACUUM INTO` backups every 6 h (last 14) |

## Known gaps / residual risk
- Operator can read all content; hosted instance is a single personal machine (availability, physical security, no failover).
- Calls hide IP addresses by default. Without a TURN relay no `RTCPeerConnection` is opened at all: voice goes through the server, encrypted per listener, and camera and screen are off. With one, only relay candidates are gathered, sent and used. People who choose "Visible" in Settings **do show their address**, also to hidden people in the same call. Keys are agreed through the server's signalling and are not verified, so a malicious server could place itself in the middle. Mesh limits rooms to 8.
- When two people cannot connect directly, their speech (not video) goes through the server's WebSocket, sealed with AES-GCM keys from an ephemeral ECDH exchange between the two browsers. The server sees who is speaking to whom, when and how much. As with direct calls, the exchange itself passes through the server, so a server that actively swaps keys could listen; one that only watches cannot.
- With a Cloudflare TURN key set, blocked calls (video too) go through Cloudflare, still under WebRTC encryption. Browsers get sign-ins for it that last six hours.
- In-memory rate limits reset on restart. No CAPTCHA or proof-of-work: determined spam bots could still register slowly.
- No audit log tamper-proofing; no automated content scanning (e.g. CSAM hash matching). Moderation is manual.
- Dependencies are few but unaudited; CI runs `npm audit`.

## Contact from strangers, and young people

- With `safety` on (always, in `src/main.ts`), a direct message from a non-friend is a request: three short messages, no files or calls, until accepted. Guests can only reach friends.
- Everyone is asked for month and year of birth once. The server keeps "adult" or the month somebody turns 18. Under 18, or not answered yet: requests from strangers are kept back, friend requests show only from people in a shared private community, and age-restricted channels do not exist. The sender gets the same answers as for anyone else, so none of this tells them someone is young.
- Limits: ages are self-declared, and encrypted messages are only seen when someone reports them. Three encrypted messages can still carry a link to somewhere else.
- Child safety reports go to platform admins only (a community's own admins may be who the report is about), block the person for the reporter, and email the operator without names or content. Two reports from established accounts stop someone from starting new conversations until an admin closes them.

**Leaving a group chat:** the server stops handing over messages at once, but the group's keys are not renewed at that moment, so somebody who left and also got hold of the server's stored ciphertext could still read messages until the keys next change. Encrypted communities do renew their keys when somebody leaves. A group chat's name is visible to the server.

**Waiting keys:** a device's one-time key packages last 115 days and are renewed every 30 days it is used. If a person's have run out, a new conversation starts without their device, which then joins by itself (an external commit) when it is next opened.
