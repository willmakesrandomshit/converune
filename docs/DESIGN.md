# Converune design system

Source of truth for the brand and the interface. The same tokens are in `public/assets/app.css` (app) and `public/assets/site.css` (website). Brand source files are in `brand/`; `npm run brand` renders the PNGs (icons, social image, avatar) with Chromium.

## Idea
Three strokes converge on one bright point: separate voices meeting in one place. The mark is original and was drawn for this project. Tagline: **Connection without compromise.**

## Assets
| File | Use |
|---|---|
| `brand/mark.svg` | Mark on light backgrounds (blue strokes, signal node) |
| `brand/mark-light.svg` | Mark on dark backgrounds |
| `brand/mark-mono.svg` | One colour via `currentColor` |
| `brand/icon.svg`, `icon-*.png` | App icon, favicon, PWA icons, apple-touch-icon |
| `brand/wordmark*.svg` | Mark plus lowercase "converune". Uses system fonts, so it renders with whatever heavy sans the viewer has. Custom lettering is future work. |
| `og.png`, `banner.png`, `avatar.png` | Social preview (1200x630), banner (1500x500), avatar (800x800) |

Clear space: at least the width of one stroke around the mark. Minimum size 16 px (favicon). Do not recolour the strokes or the node, stretch, outline or add effects.

## Colour
| Token | Light | Dark | Role |
|---|---|---|---|
| Blue (`--ember` in the app, `--blue` on the site) | `#2D5BFF` | `#5B86FF` | actions, focus, links |
| Signal | `#0A9FC0` (site) / `#7CF2FF` (mark) | `#7CF2FF` | the meeting point, highlights |
| Timeline / list / rail (app) | `#FFFFFF` / `#EFF2FB` / `#E1E7F7` | `#161C36` / `#0F142A` / `#090C1C` | deeper means further from the conversation |
| Background / panel / raised (site) | `#F4F6FD` / `#E8ECFA` / `#FFFFFF` | `#0A0F22` / `#101734` / `#19224A` | surfaces |
| Ink / muted | `#0B1233` / `#566090` | `#EEF2FF` / `#9AA6D6` | text |
| Voices `--v1..--v6` | amber, green, rose, blue, violet, orange (darker in light mode) | `#FFB347 #3DDC97 #FF6B8B #6FA0FF #B58CFF #FF8F5E` | tell people apart in a conversation |

The app also ships a high-contrast theme. Contrast has been reasoned about from the palette; a formal WCAG audit with assistive technology has **not** been done.

## Type
System fonts only, nothing loaded from third parties: `"Avenir Next","SF Pro Display","Segoe UI",system-ui,sans-serif`; mono for code. Headlines are heavy (800-850) with tight tracking (-0.035em); body 17 px / 1.6; measure under 70 characters.

## App layout
The structure is the one people know from other community chat apps: rail, channel list, timeline, members. What is ours: the navy depth order above, person colours, sentence-case labels, and the **reply stroke**, a line from the replier's avatar that ends in the signal point of the mark. Red numbers mean someone mentioned you; a small mark means something is unread. Role colours are mixed with ink in light mode so they stay readable.

## Principles
1. The conversation is the interface; chrome stays quiet.
2. Colour carries meaning (people, actions, state), not decoration.
3. One memorable thing per screen. On the landing page it is the live encryption demo.
4. Words say what happens, in plain language and sentence case. Errors say what went wrong and what to do.
5. Keyboard, screen-reader and reduced-motion support are requirements. The content security policy forbids inline styles and scripts, so all styling is in CSS files.
6. Never show anything that is not real: screenshots come from the running app (`npm run shots`) with real encrypted messages decrypted by a real browser.
