# Design kit: Lucide icons

Added 25 Dec 2026 at the owner's request. Nothing in this folder is served to visitors.
It is a toolbox for whoever builds the next page: paste what a page needs into `public/`.

## Icons (Lucide, ISC licence, free for any use)

Use Lucide icons for every new icon. Do not add new emoji as icons, and do not mix icon sets on one page.

    node design-kit/lucide/icon.mjs --find coffee          # which icons match a word
    node design-kit/lucide/icon.mjs coffee --size 20        # prints the inline SVG to paste into HTML
    node design-kit/lucide/icon.mjs --js save printer       # prints a JS object of SVG strings, for pages built in JS

- Icons take the text colour (`stroke="currentColor"`), so they follow every theme. Size them with `--size` or CSS.
- Usual sizes: 16 to 18 px inside buttons and lists, 20 to 24 px for features. Stroke 2 by default; 1.75 looks finer at 24 px.
- A decorative icon is hidden from screen readers by default. For an icon that stands alone as a button, add `--label "Print"` or put an `aria-label` on the button.
- `lucide/icons.json` holds all 2,537 icons (version 1.96.0). To update: `npm pack lucide-static`, then rebuild the file the same way (name to inner SVG markup).
- In the Expo apps use `lucide-react-native` with `react-native-svg` instead; that needs a new app build.

## Motion effects

Twelve small motion effects (text that comes into focus, counting numbers, a light that follows the pointer,
an aurora background and others) are kept outside this repository, in the owner's Claude project files
under `design-kit/effects/`. They are added to this site only where a page actually uses them.

A change that visitors would see still needs the owner's yes first.
