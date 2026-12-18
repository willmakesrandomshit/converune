# Phase 0 research (first pass, 2026-12-18)

Sources are tech-press and blog summaries found via web search: directional, not rigorous. Items marked *unverified* need primary-source checks.

## Why people leave Discord
- Identity/age verification plans and privacy worries; EFF criticised mandatory verification ([EFF](https://www.eff.org/deeplinks/2026/02/discord-voluntarily-pushes-mandatory-age-verification-despite-recent-data-breach)); Discord delayed and revised the rollout ([PC Gamer](https://www.pcgamer.com/software/platforms/discord-delays-its-global-age-verification-rollout-and-cuts-ties-with-peter-thiel-backed-verification-vendor-after-upsetting-almost-everyone-on-earth-weve-made-mistakes)).
- A third-party ID-vendor breach exposed data of up to ~70,000 users (as reported by the EFF piece).
- Paywalls on basics (e.g. upload size) and dependence on a platform whose rules change ([Soapbox](https://soapbox.pub/blog/best-discord-alternatives-2026)).

## Why alternatives struggle
- **Stoat (ex-Revolt):** closest UX match, but capacity problems when users surged ([TechRadar](https://www.techradar.com/computing/social-media/so-many-discord-users-are-flocking-to-this-alternative-platform-its-making-stoat-crash)); renamed Oct 2025 after a trademark dispute ([AlternativeTo](https://alternativeto.net/news/2025/10/chat-app-revolt-rebrands-to-stoat-keeps-all-services-features-and-core-values-unchanged)). Lesson: **name clearance and surge capacity are product risks.**
- **Matrix/Element:** strong privacy and institutional adoption, but setup friction, "clinical" UX, uneven client features ([Engadget](https://engadget.com/2193599/open-source-discord-alternatives-what-stoat-and-element-actually-fix)). Lesson: federation is costly; do not lead with it.
- **Guilded:** shut down by Roblox, Dec 2025 (same Soapbox article). Lesson: community data must be exportable and self-hostable so a vendor's decision cannot kill a community.
- **Network effect:** quality alone does not move communities; migration tooling and low-friction joining matter more.

## Positioning implications
1. Own-your-data: self-host + full export from day one.
2. No identity gating by default; privacy-preserving, optional safety tooling for operators.
3. Easy onboarding: invite link -> usable in under a minute, web first.
4. Migration only via supported exports/APIs/bot-authorised flows. Never tokens, self-bots or scraping.
5. Honest capacity story: voice/video/storage costs are real (see below).

## Costs to expect (not yet measured)
Voice/video SFU bandwidth and object storage dominate. A £0 budget means self-hosted LiveKit on user hardware or free tiers; hosted voice at scale will need funding. *No cost figures are claimed here until benchmarked.*

## Naming
History: "Hearthline" → "Concord" → **"Converune"** (2026-12-18, at the owner's direction).

**"Concord" was dropped for a real reason:** a quick web search found several existing products using that name in this exact space, including a Discord-style community chat app on the App Store / Product Hunt, a Discourse "Discord alternative" theme, and a Discord TUI client crate. Stoat/Revolt was forced to rename over a trademark dispute (see above), so collisions here are a real risk.

**"Converune" has had only a light check:** a single web search for the exact term (2026-12-18) returned no product, company or project using it. That is not a clearance. No trademark register (UKIPO, USPTO, EUIPO; classes 9, 38, 42), domain or GitHub-organisation search has been run, and the name is a coinage close to "converge", which trademark examiners may treat as descriptive. Before any wider public launch: run those searches and decide whether to keep the name.
