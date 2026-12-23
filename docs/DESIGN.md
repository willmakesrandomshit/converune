# Converune design system

Source of truth for the brand and the interface. The same tokens are in `public/assets/app.css` (app) and `public/assets/site.css` (website). Brand source files are in `brand/`; `npm run brand` renders the PNGs (icons, social image, avatar) with Chromium.

## Idea
A northern night: lights over a pine forest, and a rune for everyone. `public/assets/rune.js` draws a name as a few carved strokes that meet at a point, always the same for the same name. It is the default picture for people and the centre of the front page. The generator never draws a mirrored pair of branches or a shape that looks the same upside down, because the historical runes misused by hate groups all have one of those properties; `test/rune.test.ts` checks this. Keep that rule if you change it.

## Assets
| File | Use |
|---|---|
| `brand/mark.svg` | Mark on light backgrounds (blue strokes, signal node) |
| `brand/mark-light.svg` | Mark on dark backgrounds |
| `brand/mark-mono.svg` | One colour via `currentColor` |
| `brand/icon.svg`, `icon-*.png` | App icon, favicon, PWA icons, apple-touch-icon |
| `brand/wordmark*.svg` | Mark plus lowercase "converune". Uses system fonts, so it renders with whatever heavy sans the viewer has. Custom lettering is future work. |
| `share.jpg`, `banner.png`, `avatar.png` | Social preview (1200x630), banner (1500x500), avatar (800x800) |

Clear space: at least the width of one stroke around the mark. Minimum size 16 px (favicon). Do not recolour the strokes or the node, stretch, outline or add effects.

## Colour
| Token | Light | Dark | Role |
|---|---|---|---|
| Action (`--ember` in the app, `--act` on the site) | `#0B6B4F` | `#5CF2B8` | actions, focus, links, the open channel |
| Signal | `#0B8A66` | `#FFD166` | live, yours to notice, the point of the mark |
| Timeline / list / rail | `#FFFFFF` / `#EDF5F0` / `#DAE9E0` | `#0E2B25` / `#0A211C` / `#051512` | deeper means further from the conversation |
| Ink / muted | `#08211C` / `#4A6A5F` | `#EAF6EF` / `#97BDAE` | text |
| Voices `--v1..--v6` | amber, green, rose, blue, violet, orange (darker in light mode) | `#FFD166 #5CF2B8 #FF9DBB #8ED8FF #B7A8FF #FF9B6A` | tell people apart |

## Type
Two open fonts, served from this server (SIL Open Font License, texts in `public/assets/fonts`): **Anybody**, heavy and slightly condensed, for headlines and names of places; **Familjen Grotesk** for everything else. Nothing is loaded from third parties.

## App layout
The structure is the one people know from other community chat apps: rail, channel list, timeline, members. What is ours: the navy depth order above, person colours, sentence-case labels, and the **reply stroke**, a line from the replier's avatar that ends in the signal point of the mark. Red numbers mean someone mentioned you; a small mark means something is unread. Role colours are mixed with ink in light mode so they stay readable.

## Principles
1. The conversation is the interface; chrome stays quiet.
2. Colour carries meaning (people, actions, state), not decoration.
3. One memorable thing per screen. On the landing page it is the live encryption demo.
4. Words say what happens, in plain language and sentence case. Errors say what went wrong and what to do.
5. Keyboard, screen-reader and reduced-motion support are requirements. The content security policy forbids inline styles and scripts, so all styling is in CSS files.
6. Never show anything that is not real: screenshots come from the running app (`npm run shots`) with real encrypted messages decrypted by a real browser.
