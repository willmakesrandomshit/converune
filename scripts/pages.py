#!/usr/bin/env python3
"""Generates public/site/*.html from the content below. Run: python3 scripts/pages.py"""
import os
HEAD = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="base" content="%BASE%">
<title>{title} · Converune</title><meta name="description" content="{desc}"><meta name="theme-color" content="#0A0F22">
<meta property="og:title" content="{title} · Converune"><meta property="og:description" content="{desc}"><meta property="og:image" content="%URL%/assets/brand/share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Friends around a glowing stone in a snowy forest, under northern lights. Converune: the chat that minds its own business."><meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="%BASE%/assets/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="%BASE%/assets/brand/icon-32.png"><link rel="apple-touch-icon" href="%BASE%/assets/brand/apple-touch-icon.png"><link rel="manifest" href="%BASE%/manifest.webmanifest">
<link rel="stylesheet" href="%BASE%/assets/site.css">
</head><body class="inner" data-page="{name}"><a class="skip" href="#main">Skip to content</a>
<header class="hero subhero">
<svg class="voices-sub" viewBox="0 0 600 400" preserveAspectRatio="none" aria-hidden="true">
<path d="M300 0 C 260 90, 200 160, 150 200" stroke="#FFB347"/><path d="M520 0 C 400 90, 260 170, 150 200" stroke="#6FA0FF"/>
<path d="M600 110 C 440 150, 280 190, 150 200" stroke="#FF8F5E"/><path d="M600 300 C 440 250, 280 210, 150 200" stroke="#B58CFF"/>
<path d="M440 400 C 340 300, 240 230, 150 200" stroke="#FF6B8B"/><path d="M220 400 C 200 310, 175 250, 150 200" stroke="#3DDC97"/>
</svg><span class="voices-node" aria-hidden="true"></span>
<div class="wrap">%NAV%<div class="subhero-body">{intro}</div></div></header>
<div class="wrap"><main id="main" class="page">
"""
TAIL = "</main></div>\n%FOOT%\n</body></html>\n"
pages = {}

pages['compare'] = ("Converune compared with Discord", "An honest comparison: what Converune does better, what Discord does better, and what is not built yet.", """
<h1>Converune and Discord, side by side.</h1>
<p>Discord is a mature product used by hundreds of millions of people. Converune is a one-person public alpha. This page says where each one is ahead. Discord details come from Discord's own announcements as of December 2026; check them before relying on them.</p>
<p class="legend"><span><span class="dot" aria-hidden="true"></span>Ahead or done</span><span><span class="dot partial" aria-hidden="true"></span>Partial</span><span><span class="dot hollow miss" aria-hidden="true"></span>Missing or behind</span></p>
<div class="tablewrap"><table class="versus-table">
<thead><tr><th>Area</th><th>Converune</th><th>Discord</th></tr></thead><tbody>
<tr><th>Text messages</th><td class="y">End-to-end encrypted by default in communities, DMs and groups</td><td class="n">Not end-to-end encrypted. Discord has said it does not plan to change this for text.</td></tr>
<tr><th>Voice calls</th><td class="p">Default mesh supports eight participants. Optional server forwarding provides transport encryption and lets the operator access call media.</td><td class="y">End-to-end encrypted (DAVE) outside stage channels, plus a global relay network</td></tr>
<tr><th>Voice controls</th><td class="p">Speaking indicators, mute, deafen, push-to-talk, microphone, speaker and camera pickers, echo, noise and gain toggles, per-person volume and a soundboard. Push-to-talk only works while the tab is focused; no voice effects.</td><td class="y">All of these, plus global push-to-talk in the desktop app</td></tr>
<tr><th>Video and screen sharing</th><td class="p">Camera, screen share and Stages. With addresses hidden they are forwarded by this server at up to 720p, without screen audio. Forwarded Stages allow up to 25 people, tested on loopback.</td><td class="y">Mature, scales to large audiences, end-to-end encrypted</td></tr>
<tr><th>Server-side search</th><td class="p">Works in unencrypted communities only. In encrypted ones search runs on your device, over everything it can read there.</td><td class="y">Full search</td></tr>
<tr><th>Bots and integrations</th><td class="p">Bot tokens and webhooks work in unencrypted communities. No bot library ecosystem yet.</td><td class="y">Large ecosystem</td></tr>
<tr><th>Apps</th><td class="p">Installable web app and desktop, Android and iOS shells in source. No signed releases.</td><td class="y">Desktop, mobile, console</td></tr>
<tr><th>Source code</th><td class="y">AGPL-3.0, all of it</td><td class="n">Closed source</td></tr>
<tr><th>Self-hosting</th><td class="y">One Node process and one SQLite file</td><td class="n">Not possible</td></tr>
<tr><th>Data export and deletion</th><td class="y">Self-serve export and real account deletion</td><td class="p">Data package on request</td></tr>
<tr><th>Ads, tracking, ID checks</th><td class="y">None. No ID or face scans.</td><td class="p">Varies by region and feature</td></tr>
<tr><th>Scale and reliability</th><td class="n">One Mac mini. No uptime promise.</td><td class="y">Global infrastructure</td></tr>
<tr><th>Community size</th><td class="n">Just starting</td><td class="y">Where your friends already are</td></tr>
</tbody></table></div>
<h2>The honest summary</h2>
<p>If you need a large bot ecosystem, store-distributed mobile apps or your friends are already there, use Discord today. If you want private text, a codebase you can read and a server you can run, Converune is an alpha worth trying. We do not claim performance wins over Discord: no head-to-head benchmark has been run, and until one is, none is claimed. Our own load numbers are in the <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/BENCHMARKS.md">benchmarks document</a> with their limits.</p>
<p>Sources: <a href="https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted">Discord on call encryption</a> · <a href="https://www.techrepublic.com/article/news-discord-dave-end-to-end-encryption/">TechRepublic on text chats</a></p>
""")

pages['security'] = ("Privacy and security", "Exactly what Converune encrypts, what it cannot hide, and what has and has not been verified.", """
<h1>Privacy and security, with the limits stated.</h1>
<p>We would rather tell you what does not work than sell you a promise. Everything here matches the <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/adr/0003-e2ee.md">encryption design record</a> and the <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/THREAT_MODEL.md">threat model</a>.</p>
<h2>What is end-to-end encrypted</h2>
<ul><li>Messages, edits, reactions and images in encrypted communities (the default), DMs and group chats.</li>
<li>Uses MLS (RFC 9420) via the open-source <code>ts-mls</code> library. We did not invent any cryptography.</li>
<li>Images are encrypted in your browser with AES-256-GCM; the key travels inside the encrypted message.</li>
<li>Safety codes let two people compare keys out of band.</li></ul>
<h2>What the server can still see</h2>
<ul><li>Who is in which community, DM or group, and when messages are sent and how large they are.</li>
<li>Usernames, account creation time and, for voice, which accounts are connected.</li>
<li>Calls hide your IP address unless you choose otherwise. Voice, camera and screen then pass through this server, locked in your browser for each person in the call, and are not stored. Under-18s, and people who have not given an age, share camera and screen with friends only. WebRTC protects direct calls in transit. Mesh calls can expose participant IP addresses to each other. On servers using optional media forwarding, the operator can access call media. The app asks before your first forwarded call.</li></ul>
<h2>Known limits</h2>
<ul><li><strong>Not audited.</strong> No independent security review of the MLS library or of Converune exists yet.</li>
<li>New members read only messages sent after they join, and another member must be online to add them.</li>
<li>Link another device from an existing encrypted DM. History backups include cached text and attachment keys. Keep the file and key separate. Active encryption sessions cannot be recovered from that file.</li>
<li>Trust on first use: nothing proves a key belongs to a person unless you compare safety codes.</li>
<li>A community that turns encryption off lets the server read its messages, and says so on screen.</li></ul>
<h2>Accounts and abuse</h2>
<ul><li>Passwords hashed with scrypt; optional authenticator-app two-factor; recovery code; session list with remote sign-out.</li>
<li>Rate limiting on sign-up, sign-in and writes; strict content security policy with no inline scripts.</li>
<li>Reporting, community moderation tools and an audit log. No ID or face scans.</li>
<li>Export your data, and delete your account for real.</li></ul>
<h2>Report a vulnerability</h2>
<p>Use GitHub's private vulnerability reporting on the <a href="https://github.com/willmakesrandomshit/converune/security">repository's Security tab</a>. See <a href="https://github.com/willmakesrandomshit/converune/blob/main/SECURITY.md">SECURITY.md</a> for scope and timelines.</p>
""")

pages['docs'] = ("Documentation", "Self-hosting, configuration, backups and the developer API for Converune.", """
<h1>Documentation</h1>
<div class="toc"><a href="#self-host">Self-host</a><a href="#config">Configuration</a><a href="#docker">Docker</a><a href="#admin">Admin and backups</a><a href="#api">Developer API</a><a href="#dev">Develop</a></div>
<h2 id="self-host">Self-host</h2>
<p>You need Node.js 24 or newer. There is one runtime dependency and no database server.</p>
<pre><code>git clone https://github.com/willmakesrandomshit/converune
cd converune
npm ci --omit=dev
PORT=8080 DATA_DIR=./data node src/main.ts</code></pre>
<p>Put it behind a TLS-terminating reverse proxy or tunnel and set <code>TRUST_PROXY=1</code> so rate limits see real client addresses. Voice needs HTTPS.</p>
<h2 id="config">Configuration</h2>
<div class="tablewrap"><table><thead><tr><th>Variable</th><th>Meaning</th></tr></thead><tbody>
<tr><td><code>PORT</code>, <code>HOST</code></td><td>Listen address. Default loopback.</td></tr>
<tr><td><code>DATA_DIR</code></td><td>Where the SQLite database, uploads and automatic backups live.</td></tr>
<tr><td><code>BASE_PATH</code></td><td>Serve under a prefix such as <code>/converune</code>.</td></tr>
<tr><td><code>LEGACY_BASE_PATH</code></td><td>Redirect an old prefix (for example <code>/concord</code>) to <code>BASE_PATH</code>.</td></tr>
<tr><td><code>TRUST_PROXY</code></td><td>Set to <code>1</code> behind one reverse proxy.</td></tr>
<tr><td><code>REGISTRATION</code></td><td><code>closed</code> disables new sign-ups.</td></tr>
</tbody></table></div>
<h2 id="docker">Docker</h2>
<pre><code>docker compose up -d</code></pre>
<p>The repository includes a <code>Dockerfile</code> and <code>docker-compose.yml</code>. The image is built in CI; it has not been run on every platform.</p>
<h2 id="admin">Admin and backups</h2>
<pre><code>DATA_DIR=./data node src/cli.ts make-admin &lt;username&gt;</code></pre>
<p>The database is backed up automatically every six hours (last 14 kept) into <code>DATA_DIR/backups</code>. Copy them off the machine yourself. A restore has not been rehearsed, so test yours.</p>
<h2 id="api">Developer API</h2>
<p>A JSON REST API with a WebSocket for live events. Every endpoint, with examples, is in <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/API.md">docs/API.md</a>. Bots and webhooks work only in communities that opted out of encryption, because a bot cannot read messages the server cannot read. There is no public bot SDK yet.</p>
<h2 id="dev">Develop</h2>
<pre><code>npm ci
npm run typecheck
npm test
node e2e/two-users.e2e.ts   # two real browsers
npm run build:e2ee          # rebuild the browser encryption bundle</code></pre>
<p>See <a href="%BASE%/contribute">Contribute</a>.</p>
""")

pages['roadmap'] = ("Roadmap", "What Converune is building next, honestly ordered, and what it will not build.", """
<h1>Roadmap</h1>
<p>One person is building this. Nothing here is a date. Items move when they are done and verified, and the <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/LEDGER.md">engineering ledger</a> records what has been tested.</p>
<h2>Next</h2><ul>
<li>Test relay-only calls behind strict networks and server-forwarded Stages across real networks</li>
<li>Review call encryption independently and verify desktop push-to-talk on real hardware</li>
<li>Device removal, independent review and recovery after loss of every device</li>
<li>Accessibility audit with real assistive technology</li>
<li>Head-to-head benchmarks against other chat servers, published with method and limits</li></ul>
<h2>Later</h2><ul>
<li>Signed desktop and mobile releases and physical-device push testing</li>
<li>Expand the local Discord transcript importer to other authorised exports</li>
<li>A WilBot integration as an optional bot, and tooling to help port Discord bots</li>
<li>Optional Postgres backend; federation research; independent security audit</li></ul>
<h2>Will not build</h2><ul><li>Ads, tracking, selling data, ID or face-scan age checks.</li></ul>
""")

pages['changelog'] = ("Changelog", "Every notable change to Converune.", """
<h1>Changelog</h1>
<div class="release"><h3>Optional Stage forwarding, mobile shells, local search and import</h3><time>2026-12-19</time><p>Operators can turn on server forwarding for Stages, which lets larger audiences watch (tested locally with up to 25 synthetic participants, not across real networks); the app asks before your first forwarded call, and an operator who enables forwarding can access call media. Encrypted history can be searched on your device, with an optional local index. Threads can be archived, forums have tags, events can repeat and open channels have timed polls. You can browse and copy your own messages from one Discord data-package transcript; nothing is uploaded and closing the dialog clears it. Desktop, Android and iOS shells are in the source and build in CI, but have not been run on real devices and are not signed or distributed.</p></div>
<div class="release"><h3>Roles, private channels, threads, forums, stages, events and more</h3><time>2026-12-18</time><p>Custom roles with colours and permissions (pin, delete messages, timeout, kick, manage channels), per-channel view/send overrides and private channels. Threads, forum channels, stage channels with raise-hand, scheduled events with RSVPs, rules that new members accept before posting, auto-moderation for unencrypted communities, stickers, a voice soundboard, polls (<code>/poll</code>), bot slash commands and buttons, calls in direct messages, opt-in link previews fetched with SSRF protections, and content-free Web Push. Search in encrypted channels now runs on your device across history it loads. Not yet verified on real phones, with real push services or at large voice sizes; stage speaking is not server-enforced; sounds, stickers and previews are not end-to-end encrypted.</p></div>
<div class="release"><h3>Categories, friends, avatars, emoji picker and volume</h3><time>2026-12-18</time><p>Admins can group channels into categories and drag to reorder, and create announcement channels that only admins can post in. You can add friends, upload an avatar and banner (stored on the server, so not end-to-end encrypted), view profile cards, pick emoji and react with custom emoji, type :name: to autocomplete, forward a message into another conversation, and set a per-person volume in calls. Not yet built: threads, forums, stage channels, custom roles and private channels, polls, link previews, slash commands, soundboard, large-audience streaming, calls in DMs, a mobile app, push notifications, search in encrypted channels, auto-moderation and scheduled events. See docs/PARITY.md.</p></div>
<div class="release"><h3>Channel settings, profiles, formatting and quick switcher</h3><time>2026-12-18</time><p>Admins can rename channels, set a topic and set slowmode (admins are exempt). Members can set a bio, a per-community nickname and a presence mode (online, idle, do not disturb, invisible). Messages support spoilers, headings, bullet lists and underline. Ctrl/Cmd+K opens a quick switcher and Ctrl/Cmd+/ lists shortcuts. A full feature comparison with Discord, including what is still missing, is in docs/PARITY.md in the repository.</p></div>
<div class="release"><h3>Typing indicators, pinned messages and custom emoji</h3><time>2026-12-18</time><p>You can see who is typing. Admins can pin up to 50 messages per channel (anyone can pin in a direct conversation) and everyone can open the pinned list. Admins can add up to 50 custom emoji per community and use them as :name: in messages. Custom emoji images are stored on the server, so unlike messages they are not end-to-end encrypted.</p></div>
<div class="release"><h3>Start-up errors, badges and a Rust desktop shell</h3><time>2026-12-18</time><p>If the app cannot start, you now get an error panel with Reload and reset buttons instead of a blank page. Verified and OG badges appear next to names; only the operator can grant them. A Rust desktop shell (source in <code>desktop/</code>, no published binaries yet) wraps the web app and adds a global push-to-talk hotkey and a tray icon.</p></div>
<div class="release"><h3>Voice controls, member list and a new look for the app</h3><time>2026-12-18</time><p>Speaking indicators light up around whoever is talking, measured on your own device. Mute and deafen show to everyone in the call. Push-to-talk (a key you choose, or a hold-to-talk button), a device picker for microphone, speaker and camera with a live level test, and echo, noise and gain switches. The app also gets a call card, a user panel, a member list with online status, and icons throughout.</p></div>
<div class="release"><h3>Camera and screen sharing</h3><time>2026-12-18</time><p>Turn on a camera or share a screen (with its audio, where the browser allows) in any voice channel. Click a video to enlarge it. The sidebar shows who is live. Video is peer to peer, so it works best with a few people; there is no relay or media server yet. Tested with two Chromium browsers using Chromium's built-in test camera and screen sources.</p></div>
<div class="release"><h3>Rename to Converune</h3><time>2026-12-18</time><p>The project is now Converune. New logo, app icon, colours and website. The old <code>/concord</code> address redirects to <code>/converune</code>, existing accounts and data carry over, and your encrypted-message keys stay in your browser unchanged.</p></div>
<div class="release"><h3>End-to-end encrypted communities and images</h3><time>2026-12-18</time><p>Channels in communities are encrypted by default, along with images. Members join and leave encrypted groups automatically.</p></div>
<div class="release"><h3>End-to-end encrypted DMs and group chats</h3><time>2026-12-18</time><p>MLS (RFC 9420) conversations with safety codes.</p></div>
<div class="release"><h3>Public alpha</h3><time>2026-12-18</time><p>Accounts with two-factor, communities, roles, replies, reactions, uploads, search, voice channels, moderation, bots and webhooks, data export and deletion, admin panel.</p></div>
""")

pages['contribute'] = ("Contribute", "How to help build Converune: code, testing, design, documentation and security review.", """
<h1>Help build it.</h1>
<p>This is a small project, so every contribution is visible. The most useful things right now:</p>
<ul><li><strong>Break it.</strong> Use the alpha, then open an issue with steps to reproduce.</li>
<li><strong>Review the encryption.</strong> The design is in a short record. Independent eyes matter more than anything else here.</li>
<li><strong>Test on your network.</strong> Voice across different NATs and browsers is the least tested part.</li>
<li><strong>Accessibility.</strong> Screen reader and keyboard reports from real users.</li>
<li><strong>Code.</strong> Pick anything under <a href="%BASE%/roadmap">Next</a>, and open an issue first so we do not overlap.</li></ul>
<p>Read <a href="https://github.com/willmakesrandomshit/converune/blob/main/CONTRIBUTING.md">CONTRIBUTING.md</a> and the <a href="https://github.com/willmakesrandomshit/converune/blob/main/CODE_OF_CONDUCT.md">code of conduct</a>. The project is licensed AGPL-3.0; the licence choice is provisional and explained in <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/adr/0002-licence.md">ADR 0002</a>. Contributions are accepted under the same licence.</p>
<p><a class="btn" href="https://github.com/willmakesrandomshit/converune/issues">Open an issue</a></p>
""")

pages['download'] = ("Download", "Converune runs in your browser and can be installed as a web app. Native apps are not built yet.", """
<h1>Download</h1>
<p>There are no native apps yet, and we will not pretend otherwise. Converune runs in any modern browser and can be installed as a web app:</p>
<ul><li><strong>Chrome, Edge:</strong> open <a href="%BASE%/app">the app</a> and choose Install in the address bar.</li>
<li><strong>Safari on iPhone or iPad:</strong> Share, then Add to Home Screen.</li></ul>
<p>Want to run the server instead? See <a href="%BASE%/docs#self-host">self-hosting</a>. Desktop and mobile apps are on the <a href="%BASE%/roadmap">roadmap</a>.</p>
""")

pages['brand'] = ("Brand and design system", "The Converune logo, colours, type and design principles.", """
<h1>Brand and design system</h1>
<p>The mark is three strokes converging on one bright point: separate voices meeting in one place. It is original, drawn for this project, and free to use for describing or linking to Converune.</p>
<h2>Logo</h2>
<div class="logos">
<figure><img src="%BASE%/assets/brand/mark.svg" alt="Converune mark" width="84" height="84"><figcaption>mark.svg</figcaption></figure>
<figure class="darkbg"><img src="%BASE%/assets/brand/mark-light.svg" alt="Converune mark for dark backgrounds" width="84" height="84"><figcaption>mark-light.svg</figcaption></figure>
<figure><img src="%BASE%/assets/brand/wordmark.svg" alt="Converune wordmark" width="220" height="43"><figcaption>wordmark.svg</figcaption></figure>
<figure class="darkbg"><img src="%BASE%/assets/brand/wordmark-light.svg" alt="Converune wordmark for dark backgrounds" width="220" height="43"><figcaption>wordmark-light.svg</figcaption></figure>
<figure><img src="%BASE%/assets/brand/icon-512.png" alt="Converune app icon" width="84" height="84"><figcaption>icon-512.png</figcaption></figure>
</div>
<p>The wordmark is lowercase, heavy and tightly tracked. On this site it is live text in the system font, so the SVG file depends on the viewer's installed fonts. Custom lettering is future work.</p>
<h2>Colour</h2>
<div class="swatches">
<div class="sw c2D5BFF"><b>Converune blue</b>#2D5BFF</div><div class="sw c0A0F22"><b>Midnight</b>#0A0F22</div><div class="sw c7CF2FF dk"><b>Signal</b>#7CF2FF</div><div class="sw cF4F6FD dk"><b>Paper</b>#F4F6FD</div>
<div class="sw cFFB347 dk"><b>Amber voice</b>#FFB347</div><div class="sw c3DDC97 dk"><b>Green voice</b>#3DDC97</div><div class="sw cFF6B8B dk"><b>Rose voice</b>#FF6B8B</div><div class="sw cB58CFF dk"><b>Violet voice</b>#B58CFF</div>
</div>
<p>Blue carries actions; signal marks the meeting point; the voice colours tell people apart in a conversation. Light, dark and high-contrast themes ship in the app.</p>
<h2>Principles</h2>
<ul><li>Content first: conversation is the interface, not chrome around it.</li><li>Colour carries meaning, never decoration alone.</li><li>One memorable thing per screen, and quiet everything else.</li><li>Keyboard, screen-reader and reduced-motion support are requirements, not extras.</li><li>Words say what happens, in plain language.</li></ul>
<p>Full tokens and rules: <a href="https://github.com/willmakesrandomshit/converune/blob/main/docs/DESIGN.md">docs/DESIGN.md</a>. Social image and avatar: <a href="%BASE%/assets/brand/share.jpg">share.jpg</a>, <a href="%BASE%/assets/brand/avatar.png">avatar.png</a>.</p>
""")

os.makedirs('public/site', exist_ok=True)
import re
for name, (title, desc, body) in pages.items():
    # The page's first heading, and the paragraph right after it, move into the dark header band.
    m = re.match(r'\s*(<h1>.*?</h1>)\s*(<p>.*?</p>)?', body, re.S)
    intro = m.group(1) + (m.group(2).replace('<p>', '<p class="lede">', 1) if m.group(2) else '') if m else ''
    rest = body[m.end():] if m else body
    open(f'public/site/{name}.html', 'w').write(HEAD.replace('{intro}', intro).format(title=title, desc=desc, name=name) + rest + TAIL)
print('wrote', ', '.join(pages))
