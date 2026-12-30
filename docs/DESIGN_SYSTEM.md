# Design system

Values live in two files: `tailwind.config.js` (colours) and `src/index.css` (type scale, controls). Screens use names, never raw values.

## Type

| | Font | Source | Licence |
|---|---|---|---|
| Arabic | IBM Plex Sans Arabic, 400, 500, 600, 700 | `src/assets/fonts`, from the package `@fontsource/ibm-plex-sans-arabic` 6.0.0 | SIL OFL 1.1 |
| French, English, figures | Inter, variable (100 to 900) | `src/assets/fonts`, from `@fontsource-variable/inter` 6.0.1 | SIL OFL 1.1 |

Each letter comes from the font made for it, including in mixed lines. A browser downloads only the weights it shows; all are kept for offline use. Fallbacks: Noto Sans Arabic, Segoe UI, Tahoma. No third font.

Eight sizes, `text-2xs` to `text-3xl`. Arabic has its own size and line height for each (body 15/25 px, French and English 14/22). Letter spacing is always zero in Arabic, because it separates joined letters.

| Use | Class |
|---|---|
| Page title | `text-2xl font-bold` |
| Dialog title | `text-lg font-semibold` |
| Section and card title | `text-sm font-semibold` |
| Table cell, field, label, button, menu | `text-sm` |
| Table heading, badge, hint | `text-xs` |

## Colour

Blue and green come from the official logo. `success-900` deep green: menu and sign-in. `brand-500` blue: main action, one per screen. `success-300` light green: current page. `ink`: greys and text. Red and orange only mean a problem or something waiting. The logo is never redrawn and always sits on white.

## Direction

- Use `ms`, `me`, `ps`, `pe`, `start`, `end`; never `left` or `right`. Arrows that show direction take `rtl:rotate-180`.
- Codes, coordinates and measures are isolated (`dir="ltr"` or `<bdi>`); dates from `useL()` already are. Files (CSV, Excel) are written without these marks.

## Behaviour

Fields and buttons are at least 44 px high (map tools and tabs 40). Focus is always visible, stays inside an open dialog and returns to the control that opened it. Movement stops when the system asks for less motion. A missing field says so in words, not only in red.
