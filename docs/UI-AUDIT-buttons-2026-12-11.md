# FORGE buttons and palette: what they are today

Measured on 2026-12-11 from the live page (`public/index.html`, served as build `forge-vab8b440`), at
390x844 in dark mode, by reading `getComputedStyle` in a real browser rather than by reading the
stylesheet. The screenshot this was read from is `forge-ui-dark.png` (same day).

## The palette

| token | dark | light |
| --- | --- | --- |
| `--bg` | `#121413` | `#f5f6f2` |
| `--fg` | `#eef0ea` | `#151813` |
| `--mut` | `#9aa196` | `#5a6055` |
| `--card` | `#1b1e1c` | `#ffffff` |
| `--line` | `#2b302b` | `#dfe2da` |
| `--acc` | `#a3e635` | `#4d7c0f` |
| `--acc2` | `#65a30d` | `#3f6212` |
| `--in` / `--bg2` | `#171a18` | `#eff1ea` / `#eceee6` |

Glass layer: `--glass: rgba(18,20,19,.82)` dark, `rgba(247,248,243,.74)` light, with an edge at
`rgba(163,230,53,.22)` dark and `rgba(77,124,15,.26)` light. Radius token: `--r: 14px`.

## The buttons

Measured, resting state, 390 wide:

| what | size | font | padding | radius | background | text |
| --- | --- | --- | --- | --- | --- | --- |
| `.chip` (39 of them on the page; "Sign in" measured) | 90 x 30 | 12px / 700, `ui-monospace` | 5px 9px | 999px | `#a3e635` solid | `#10140a` |
| `.chip.sm` | - | 13px | 3px 10px | 999px | as `.chip` | as `.chip` |
| `.chip.on` | - | 14px / 700 | 5px 9px | 999px | `#65a30d` | `#f4ffd7` |
| `#cxsend` ("Send") | 54 x 46 | 14px / 700, `ui-monospace` | 5px 9px | 12px | `rgba(163,230,53,.86)` | `#10140a` |
| `#chatstart` | full width | 14px / 700, `ui-monospace` | 12px | 999px | glass `rgba(14,16,15,.72)` | `#10140a` |

States: hover `#baf45c` background and border, no shadow, no transform (an earlier `translateY(-1px)` plus a
lime glow is overridden later in the file); active and `.on` `#a3e635` background with `#121413` text;
disabled transparent with `--mut` text; `.danger` `#7f1d1d` background with `#fecaca` text.

Every chip also carries `text-transform: lowercase` and, on the page, a leading emoji or symbol glyph inside
the label (`sign in`, `settings`, `files`, `publish`, `undo`, `shop`, `send`).

## What is wrong with it, plainly

1. **Everything is one button.** Thirty-nine chips share one size, one radius, one weight and one colour.
   A person cannot see, at a glance, which is the main action and which is a minor toggle. On the screen I
   looked at, `preview`, `files`, `publish`, `undo`, `whatsapp` and `shop` are the same pill in a row.
2. **Two geometries that do not belong together.** Chips are fully round (999px) and the send button is
   12px, in the same composer, a few pixels apart. Either everything is a pill or the actions are boxes;
   both at once reads as unfinished.
3. **Monospace as the UI face.** Every button label is `ui-monospace` at 12px while the page's prose is
   system-ui. Monospace is wider per character, so a row of labels looks crowded, and the terminal feel
   fights the "friendly builder" copy around it.
4. **Lowercase on actions.** `publish`, `files`, `send` in lowercase, on buttons, reads as placeholder text
   rather than as a decision.
5. **Emoji as icons.** The icons are text glyphs of different sizes and styles sitting inside the label, so
   the optical size of each button varies even though the box does not.
6. **The colour scheme is one colour.** Lime on graphite is the brand, but at the button level lime is used
   for outline, fill, hover, active and the accent bar alike, so state changes are all the same hue at
   different brightnesses. There is no neutral secondary style and no destructive style in normal use.
7. **Five cascade layers with `!important`.** `.chip` is declared at least five times (`134`, `207`,
   `2481`, `2538` and inside JS-injected styles) and the last one wins by weight, not by intent. The hover
   glow defined at `2416` never renders because `2484` overrides it. That is why the current look cannot be
   described from the file: the file no longer says what the page does.

## What this audit does not answer

Whether FORGE's buttons are the same size and shape as the other products'. That needs the same measurement
against each live page (`lucid-aethon.pages.dev`, `prism-axd.pages.dev`, `aethon-eon.pages.dev`, cortex),
and a script injected into a page cannot be used cross-origin - it needs the browser's own debugging
protocol, not a `--dump-dom` probe. That is the next step, and it is the same probe, run four more times.

No change has been made to any of this. This file is the measurement, not the redesign.
