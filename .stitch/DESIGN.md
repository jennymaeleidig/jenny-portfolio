---
name: "Jenny Leidig Portfolio"
description: "Monospace-web editorial sheet over a pixel-art sky with sharp 2px rules, burnt-orange accents, and a seven-square palette strip."
---

# Design System: Jenny Leidig Portfolio

Locked to the live site built from `assets/site.css`, `layouts/*.sh`, and `scripts/build.sh` (2026-12-17). This is a monospace-web editorial sheet: a single paper strip of Commit Mono text over a pixelated sky, with sharp 2px rules, no rounded corners, and a seven-square palette strip as the only chrome.

## 1. Visual Theme & Atmosphere

- **Core metaphor**: A sheet of paper printed with monospace type, pinned over a pixel-art sky. The page is one centered "sheet" (`max-width: 80ch`) with a `2px` border; navigation, tables, and prose are typeset like a printed terminal, not a card-based SaaS dashboard.
- **Light theme (default)**: Warm off-white paper (`#f4f4ed`) with near-black olive ink (`#14140f`), burnt-orange accents, and a pale-to-deep blue sky gradient behind the sheet. `color-scheme: light`.
- **Dark theme (`:root[data-theme="dark"]`)**: Muted warm charcoal paper (`#4a484b`) with warm light ink (`#ddd0c5`), peach accents (`#ffab77`), and a dusk sky that darkens to `#1b1a16`.
- **Background sky layer**: Fixed full-viewport `.sky` behind the sheet, `aria-hidden`, pointer-events none, never taking layout space; light gradient `sky-1 -> paper` at 55%, dark overlay `sky-4 -> paper`. A pixel-art canvas of dithered clouds drifts above it, with stars tinting only the clear band as the dark ramp fades in and birds fading out; static SVG posters are the fallbacks. See section 6.
- **Density**: Comfortable single-column reading rhythm on a 24px baseline, with a narrow 80-character measure. Tables and grids are compact and ruled; no empty decorative containers.
- **Materiality**: Flat surfaces, 2px borders, no shadows except focus rings, no rounded corners, no gradients on components. Color does the structural work: `sky-4` for major bars (header/footer/tabs/filters), `sky-2` for row/card/sheet rules, `ink` for catalogue table cells, `accent` for links.

## 2. Color Palette & Roles

All color tokens are CSS custom properties on `:root`, registered via `@property` so theme switches interpolate. Theme switching toggles `data-theme="dark"` and fades all tokens over `640ms cubic-bezier(0.33333, 0, 0.66667, 1)`.

### Primary Foundation

- **Paper (`--paper`, light `#f4f4ed` / dark `#4a484b`)**: Page and sheet surface, text backing for nav/footer links, default `html` background.
- **Ink (`--ink`, light `#14140f` / dark `#ddd0c5`)**: Primary text, headings, nav hover/current state, focus outlines, catalogue table cell borders.
- **Sheet border / soft rule (`--sky-2`, light `#c5d5e5` / dark `#777578`)**: `2px` sheet border, card top rules, catalogue row rules, `hr`, image borders, link-list closing rules, tag separators context.
- **Major bar rule (`--sky-4`, light `#2157cc` / dark `#1b1a16`)**: `2px` header bottom border, footer top border, tab bar bottom border, filter bar bottom border.

### Accent & Interactive

- **Burnt accent (`--accent`, light `#b83d05` / dark `#ffab77`)**: Links at rest, header link rest color, blockquote left border, print accent.
- **Bright accent (`--accent-bright`, light `#ff9767` / dark `#f8cd70`)**: Selection background, outer focus halo (`box-shadow` 4px), palette square #3.
- **Muted secondary text**: `color-mix(in srgb, var(--ink) 75%, var(--paper))` for card meta, tags, career meta/note/dates, image fallback color. Equivalent light: `#4f4f4a`; dark: `#b0a79f`.

### Supporting Sky & Surface Tones

- **Sky 1 (`--sky-1`, light `#dfe5e7` / dark `#c0bbac`)**: Top of light sky gradient, `<pre>` background, palette square #4.
- **Sky 2 (`--sky-2`, light `#c5d5e5` / dark `#777578`)**: Mid sky, structural soft rules, sheet/image/card borders.
- **Sky 3 (`--sky-3`, light `#9ec8e4` / dark `#414042`)**: Mid-deep sky, inline `<code>` background, palette square #6.
- **Sky 4 (`--sky-4`, light `#2157cc` / dark `#1b1a16`)**: Deep sky anchor, major bar rules, palette square #7.

### Functional / State Tones

- **Current page**: `aria-current="page"` links switch to `--ink` and drop underline; hover also `--ink`.
- **Focus**: `outline: 2px solid var(--ink)`, `outline-offset: 6px`, `box-shadow: 0 0 0 4px var(--accent-bright)`.
- **Selection**: background `--accent-bright`, color `--ink` (dark theme text `--sky-4`).
- **Print palette**: Light tokens pinned even in dark mode (`paper #fff`, `ink #000`, accent `#b83d05`, accent-bright `#ff9767`, sky-1 `#dfe5e7`, sky-2 `#c5d5e5`, sky-3 `#9ec8e4`, sky-4 `#2157cc`), `1px` borders, `16px` line-height, Letter page with `0.45in` margin.

```yaml
colors:
  light:
    paper: "#f4f4ed"
    ink: "#14140f"
    accent: "#b83d05"
    accent-bright: "#ff9767"
    muted: "#4f4f4a"
    sky-1: "#dfe5e7"
    sky-2: "#c5d5e5"
    sky-3: "#9ec8e4"
    sky-4: "#2157cc"
  dark:
    paper: "#4a484b"
    ink: "#ddd0c5"
    accent: "#ffab77"
    accent-bright: "#f8cd70"
    muted: "#b0a79f"
    sky-1: "#c0bbac"
    sky-2: "#777578"
    sky-3: "#414042"
    sky-4: "#1b1a16"
```

## 3. Typography Rules

- **Primary / only typeface**: `"Commit Mono"`, self-hosted variable WOFF2 at `/assets/fonts/CommitMonoV143-VF.woff2`, weight range `200 700`, `font-display: block`, with fallback `"Fira Code", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`. Italic is an oblique variant via `font-variation-settings: "ital" 1`. Monospace everywhere, including headings, metadata, tables, code, and numerals; no proportional display face.
- **Bundled font file**: The variable font is stored as a Stitch project file at `fonts/CommitMonoV143-VF.woff2` (uploaded from `assets/fonts/CommitMonoV143-VF.woff2`). Reference it from screen HTML with `@font-face { font-family: "Commit Mono"; src: url("../../fonts/CommitMonoV143-VF.woff2") format("woff2"); font-weight: 200 700; font-style: normal; font-display: block; }` and tell the Stitch agent to use the bundled file rather than a substitute monospace font.
- **Weights**: Regular `400` (body, prose), Medium `500` (header/nav, tab/filter links, link lists, table first column in Now, catalogue titles, summary, `strong` and `th` use bold instead), Bold `600` (headings `h1`–`h6`, `strong`/`b`/`th`, card titles). Global reset resets all elements to `400` before component rules.
- **Base metrics**: `16px` root font size, `--line-height: 1.5rem` (`24px`), `tabular-nums lining-nums`, normal letter-spacing.
- **Display / H1**: `2rem` (`32px`), `font-weight: 600`, `line-height: 3rem` (`48px`), uppercase, margin-top `3rem`, margin-bottom `0` with a single `1.5rem` step to the first following child (`main h1 + * { margin-top: 1.5rem }`).
- **H2**: `1rem` (`16px`), bold, uppercase, `line-height: 24px`, default margins `48px` top / `24px` bottom. Career section H2 overrides to `24px` top / `12px` bottom with a `sky-2` bottom rule and `12px` padding-bottom.
- **H3–H6**: bold, inherit body `1rem` / `24px` line-height, default heading margins.
- **Body / paragraphs**: `1rem` (`16px`) / `24px`, weight `400`, auto hyphenation and break-word, paragraph bottom margin `24px`. The `.lede` subtitle keeps regular weight and caps measure at `56ch`.
- **Meta / eyebrow**: `0.875rem` (`14px`), weight `500`, uppercase, `letter-spacing: 0.04em`, `24px` line-height. Used for site header brand/nav and footer-style labels.
- **Small meta**: Catalogue year column `.meta` is `0.75rem` (`12px`); header nav drops to `0.8125rem` (`13px`) at ≤560px; footer is `0.875rem` (`14px`), dropping to `0.75rem` at ≤560px and `0.625rem` at ≤360px.
- **Card blurb / catalogue blurb / tags / links lists / career dates / code / footer**: `0.875rem` (`14px`). Tags use muted secondary color and are set on one line with `·` separators (`1ch` margin each side).
- **Code / pre**: `0.875rem` (`14px`), same monospace family. Inline `code` weight `500` on `sky-3`; `pre` padding `24px` on `sky-1`, `white-space: pre`, horizontal scroll.
- **Headings rhythm**: Default heading margin `48px` top, `24px` bottom. `nav + *` and its first child collapse to `margin-top: 0` so the first content block sits directly under the bar.
- **Token fallback note**: `"Commit Mono"` (from the bundled `fonts/CommitMonoV143-VF.woff2`) is the canonical, correct typeface for all screens and components. The `typography:` YAML tokens below list `"Fira Code"` as the Google Fonts fallback so the Design System Visualizer renders a matching monospace preview.

```yaml
typography:
  display-lg:
    fontFamily: "Fira Code"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 48px
    letterSpacing: 0px
  headline-sm:
    fontFamily: "Fira Code"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Fira Code"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Fira Code"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Fira Code"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0.04em
  label-sm:
    fontFamily: "Fira Code"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
```

## 4. Component Stylings

- **Sheet (`.sheet`)**: The page canvas. `width: 100%`, background `--paper`, `padding: var(--line-height) 3ch` (`24px 3ch`), `border: 2px solid var(--sky-2)`. Owns `--sheet-pad-x: 3ch`, `--sheet-pad-y: 24px`, `--notch-size: 1.25rem`, `--sheet-font-size: 1rem`. No border-radius, no shadow.
- **Site header (`.site-header`)**: Flex row, space-between, wrap, gap `1ch`; bottom border `2px solid var(--sky-4)`, padding-bottom `12px`; uppercase, weight `500`, letter-spacing `0.04em`. Nav links are accent at rest and ink on hover/current; they carry a paper background + `0 0 0 0.1em var(--paper)` box-shadow so they stay legible when crossing the palette strip. On ≤560px it stacks, nav becomes one justified row at `0.8125rem` with `1ch` gap.
- **Site footer (`.site-footer`)**: Flex row, wrap, gap `2ch`, top border `2px solid var(--sky-4)`, padding-top `12px`, `0.875rem`. Email link at right (`margin-left: auto`) with paper backing; location separated by a `·` `aria-hidden` separator. On narrow widths it wraps and drops size steps (`0.75rem` at ≤560px, `0.625rem` at ≤360px).
- **Palette strip (`.palette-strip`)**: Signature chrome and theme toggle. Seven butted 1:1 squares (`1.25rem`, `--notch-size`) in token order: `ink`, `accent`, `accent-bright`, `sky-1`, `sky-2`, `sky-3`, `sky-4`. Absolute-positioned into the sheet's top-right of the header and bottom-left of the footer (reversed order in footer). It is a `<button>` with `aria-label="Dark theme"`, `aria-pressed="false"`, no visible border/background; tap padding expands the hit area to 24px without changing square size. During the wheel transition the static squares hide and a 3D wheel (900px perspective, 3D-preserved stage) paints notches in their place. At ≤560px it leaves the corner and becomes a full-width in-flow band (header after nav; footer as a first-row band).
- **Links (global `a`)**: Color `--accent`, inherit weight, `text-decoration-thickness: 2px`, underline offset `6px` (`line-height/4`). Hover turns `--ink` and doubles underline thickness to `4px`. No visited state. Header links override to no underline at rest, `2px` underline on hover; current page `aria-current="page"` is `--ink` and no underline.
- **Cards (`.featured` grid + `.card`)**: Front-page featured projects in a 3-column grid (`2` columns when exactly 2 children, via `:has`/`--grid-cells`; 1 column at ≤760px), gap `1ch`, no list bullets. Cards are flat with a `2px solid var(--sky-2)` top rule, padding-top `12px`; first three cards in a row (`:nth-child(-n+3)`) drop the top rule. Card children have zero margin except a `6px` (`line-height/4`) vertical step. Title link is bold `600` and no underline at rest; hover underlines. `.meta` line is muted secondary color; `.card-blurb` is `0.875rem` with paragraphs reset to zero margin and `12px` between paragraphs.
- **Tables (`.catalogue` and `.now-table`)**: Full-width collapsed table, `calc(round(down, 100%, 1ch))` width when supported. `th`/`td` use `border: 2px solid var(--ink)`, padding `12px 0.5ch 10px`, `line-height: 24px`, top-aligned, left-aligned; `th` bold. Catalogue rows override all cells to bottom-only `2px solid var(--sky-2)` rules; the last row drops its bottom border. Column widths: `.catalogue .meta` year `6ch` no-wrap at `0.75rem`; `.catalogue-category` `10ch` no-wrap at `0.875rem`; `.now-table` first column `14ch` no-wrap and weight `500`. Blurb cells `0.875rem`, paragraphs zero margin with `12px` between. At ≤640px the catalogue becomes stacked blocks: `thead` hidden, each `tr` a block with bottom rule (last row none), `td` display block, `12px` between stacked cells.
- **Tabs (`.tab-bar`) & filters (`.filters`)**: Ordinary link rows with a `2px solid var(--sky-4)` bottom rule and `12px` padding-bottom, `2ch` gap, weight `500`, no list bullets. Tab bar has `36px` (`1.5 * line-height`) bottom margin. Current state is `--ink` with no underline. Filters wrap in `2ch` gaps and shrink to `0.75rem` at ≤560px. At ≤560px filters gap becomes `1.5ch`.
- **Career disclosures (`.career-disclosure`)**: Native `<details>` rows, bottom rule `2px solid var(--sky-2)`, padding-bottom `12px`, `12px` gap between siblings. Summary is weight `500`, pointer; marker is a solid triangle `▶` (closed) / `▼` (open) with non-breaking space. Open summary gets `12px` gap before its body. `.career-meta` is a flex baseline row inset `2ch` with left place and right-aligned dates/note in muted secondary color; at ≤560px it collapses to block flow. `.career-body` children step by `12px`. `.skill-list` is a square-bullet list wrapped into flexible `30ch` columns with `2ch` column gap.
- **Project / article layout**: Cover figure (`margin: 0 0 36px`) with full-width image, `2px solid var(--sky-2)` border. `.links` list is a flex wrap row, `2ch` gap, top rule `2px solid var(--sky-2)` and `12px` padding-top; link text weight `500`; `.primary-links`/`.ruled` get a matching bottom rule + `12px` padding-bottom. `.tags` is a `0.875rem` muted inline list: zero gap, each subsequent item prefixed by `·` with `1ch` horizontal margins; top margin `12px`.
- **Portrait (`.portrait`)**: About photo floats right, `12rem` square, `object-fit: cover`, `2px solid var(--sky-2)` border, margin `0 0 24px 2ch`.
- **Lists**: Unordered lists are square-bullet, `2ch` left padding; ordered lists are numbered with `1. ` counters (decimal, `counters(item, ".")`) at weight `500`, no native marker. Nested lists indent `3ch` and zero vertical margin. List items themselves carry zero margin; vertical gaps come from list margins.
- **Blockquote**: `2px solid var(--accent)` left border, `12px` left padding, regular weight.
- **Images / media**: Block, max-width `100%`, height auto; image alt/fallback italic in muted ink mix.
- **HR**: Zero-height `2px solid var(--sky-2)` top rule, negative top margin `-12px`, bottom margin `12px`, no other border.

## 5. Layout Principles

- **Canvas / measure**: Desktop target viewport `1280x800` (Stitch capture standard); content sheet is a single centered column, `width: 100%`, `max-width: 80ch` (`--column`), snapped to whole character cells with `round(down, 100%, 1ch)` when supported so borders align to the monospace grid. Body horizontal padding is `2ch`, vertical padding is `2 * line-height` (`48px` top/bottom). `html` centers the sheet with flex column, background paper.
- **Spatial grid**: Base vertical unit is `--line-height: 1.5rem` (`24px`). Common steps are `6px` (`--line-height / 4`, tight intra-card/meta gaps), `12px` (`--line-height / 2`, padding inside bands and rule gaps), `24px` (paragraph, heading bottom, default block gap), `36px` (`1.5 * line-height`, cover bottom and tab-bar bottom), `48px` (`2 * line-height`, heading top and body vertical padding). Horizontal spacing is character-based: `1ch` tight grid/card gaps, `2ch` standard nav/filter/list gaps and list padding, `3ch` sheet horizontal padding, `14ch`/`10ch`/`6ch` fixed narrow table columns.
- **Border system**: `--border-thickness: 2px` globally; `1px` only in print. Borders are square (no radius) and always functional: `sky-4` separates major bars from content; `sky-2` separates repeated rows/cards/panels and frames media; `ink` defines catalogue table cell grid; `accent` marks blockquotes.
- **Vertical rhythm rule**: Adjacent blocks default to `margin-top: var(--line-height)` via `* + *`. A page ends on its last element: last-child selectors drop bottom borders/padding on catalogue rows, primary link lists, career sections, and article children. `main` has `12px` bottom padding, and its last child's final bottom margin is zeroed, so the gap to the footer rule is consistent regardless of final element type.
- **Responsive breakpoints**:
  - `≤760px`: Featured grid collapses to 1 column; every card after the first keeps a top rule (`:nth-child(-n+3)` rule re-enabled, first card drops it).
  - `≤640px`: Catalogue table becomes stacked blocks; `thead` hidden; each `tr` is a ruled block; cells lose inner borders and stack with `12px` steps.
  - `≤560px`: Sheet padding tightens to `12px 2ch`; `--notch-size` becomes `1rem`; header stacks and nav becomes one justified `0.8125rem` row; footer wraps at `0.75rem`; palette strip becomes a full-width in-flow band (header row after nav, footer row above text); filters drop to `0.75rem` with `1.5ch` gap; links/tags gap becomes `1ch`; career meta collapses to block flow.
  - `≤360px`: Footer drops to `0.625rem` so its justified line still fits.
- **Print**: Light palette always, black on white, `8pt` base, `16px` line-height (reset), `1px` borders, `body` max-width none, sheet border/padding removed, sky/nav/tab-bar/footer hidden, career disclosures forced open, Letter page `0.45in` margins, `break-inside: avoid` on disclosures, `break-after: avoid` on headings.

```yaml
spacing:
  step-xs: 6px
  step-sm: 12px
  step-md: 24px
  step-lg: 36px
  step-xl: 48px
```

```yaml
rounded:
  none: 0px
  DEFAULT: 0px
```

```yaml
motion:
  theme-swap:
    duration: 640ms
    delay: 0ms
    timingFunction: cubic-bezier(0.33333, 0, 0.66667, 1)
```

## 6. Background, Sky & Stars

The sky is the only full-bleed visual outside the paper sheet; it is decorative chrome (`aria-hidden="true"`), never a content surface, and `display: none` in print. It is generated from `assets/sky-config.mjs`, `assets/sky-core.mjs`, `assets/sky-field.mjs`, `assets/sky-stars.mjs`, `assets/sky-birds.mjs`, `assets/sky-tone.mjs`, and the renderers `assets/sky-renderer.mjs` / `assets/sky-webgl.mjs`, with the browser loop in `assets/sky.js`.

- **DOM and layer stack**: `.sky` is `position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none`. Its own background is the light gradient `linear-gradient(180deg, var(--sky-1) 0%, var(--paper) 55%)`; `.sky::after` sits at `z-index: -2` with the dark gradient `linear-gradient(180deg, var(--sky-4) 0%, var(--paper) 55%)` and `opacity: 0`, switching to `opacity: 1` under `:root[data-theme="dark"]`. The dark half is an overlay (not a second background) so it can crossfade; both gradients sit behind the canvas. The canvas is `position: fixed; top: 0; left: 0; z-index: -1; image-rendering: pixelated` and the poster is the same box at `z-index: -2` with `object-fit: cover; image-rendering: pixelated`. Markup is `<div class="sky" aria-hidden="true"><noscript><img class="sky-poster" src="/assets/sky-poster.svg" alt="" width="1440" height="900"></noscript><canvas class="sky-canvas"></canvas></div>`, loaded before the sheet, with `/assets/sky.js` as a module after content.
- **Pixel block**: Canvas and poster share `cell: 2` CSS px per block, snapped to whole device pixels (`round(cell * dpr) / dpr`), with a grid of `ceil(viewportWidth / cellPx)` columns by `ceil(viewportHeight / cellPx)` rows. The canvas is sized explicitly to exact multiples of the block, so nothing is fractionally stretched; every edge is a hard 2px (×DPR) square block with no anti-aliasing. On a 1440×900 poster that is a 720×450 block grid.
- **Ramp and theme crossing**: The field and stars only emit colours from the active four-tone ramp. Light ramp, lightest to deepest: `#DFE5E7`, `#C5D5E5`, `#9EC8E4`, `#2157CC` (the `--sky-1..4` tokens). Dark ramp: `#C0BBAC`, `#777578`, `#414042`, `#1B1A16` (the dark `--sky-1..4` tokens). Theme switching interpolates the two ramps channel by channel with a smoothstep over `640ms` (`TRANSITION_MS`, equal to the palette strip's wheel turn `TURN_MS`) so the clouds cross from day to dusk instead of cutting; a mid-flight toggle continues from the current mix, and reduced motion, a hidden tab, or an off-screen sky settles in one frame. Theme choice is stored in `localStorage` under `theme`; light is the default and the site does not follow `prefers-color-scheme`.
- **Cloud field**: A deterministic integer-hash, x-periodic value-noise field at `scale: 260px` with three-octave fBm, contrast `gain: 2.1`, coverage `sky: 87` and `stark: 77`, bottom falloff `54`, vertical pan `offsetY: -220px`, and a slower two-octave evolution field (`evolve: 60`, `evolveSpeed: 30`, `evolveScale: 340px`, `evolveTilt: 13`) that makes cloud masses swell and thin unevenly. The field drifts continuously at `speed: 20` CSS px/s (wrapping seamlessly in x), and `warp: 51` / `warpSpeed: 9` bends the masses. Values are quantised to `tones: 4` ramp bands with a 4×4 Bayer ordered dither at `dither: 20%`, producing hard stepped cloud bands rather than soft gradients; the cloud pass covers the field and the clear sky is the deepest ramp colour (band 0).
- **Stars (dark / dusk only)**: The star layer is enabled only when the dark mix is greater than 0, fading in with the darkening clear band; it paints only on band 0 (clear sky), so clouds occlude it and stars dissolve into the dithered cloud edge. Stars sit on a viewport-anchored jittered grid with `starCell: 67px` spacing and `starDensity: 67%`; each is a single block, a two-block pair (`starMedium: 27%`), or a five-block plus with `starLarge: 12%` (a centre, four arms, and four dim corners at 52% edge brightness). Core tints are white `#DDD0C5` (dark ink) or yellow `#F8CD70` (dark accent-bright) with `starYellow: 37%` yellow; the shared dim edge is `#C0BBAC` (dark `--sky-1`). Peak brightness is `starBright: 90%` with per-star variance, and ordered dither `starDither: 24%` straddles the two intensity thresholds (`0.28`, `0.5`). Twinkle is `starTwinkle: 70%` deep at `starTwinkleSpeed: 220%`, only on stars at or above `starTwinkleSize: 2` (medium and large), driven by three incommensurate sines (periods 7.3, 3.1, 11.7s) that dim from resting brightness and are quantised to three held levels with a 0.25s hold plus a deadband, so large stars never shed and regain arms block by block.
- **Birds**: Light theme only — the bird layer fades out to zero as the dark mix reaches 1. A near layer of 3 larger, faster birds drifts in front of the clouds, and a far layer of 6 smaller, slower birds is occluded by the cloud bands. Wings are dithered pixel shapes that advance whole blocks at a time (snapped, not smooth), with wing beats around 12 per minute. `birds: 0` hides the layer entirely. The birds never appear in the dark theme's final state; the dark poster therefore carries clouds and stars without birds.
- **Randomness and persistence**: Each real page load draws a fresh `seed` for the sky and a separate `birdSeed` via `crypto.getRandomValues`, so every visit gets its own sky; internal navigation preserves the same sky and birds. A resize rebuilds the scene at the new grid, keeping drift continuous when the block size changes, and a resize only reveals new cells rather than moving existing stars.
- **Renderers**: WebGL2 (`assets/sky-webgl.mjs`) is preferred in production and paints the whole scene in one fragment pass from baked field, evolution and star textures; the CPU 2D renderer (`assets/sky-renderer.mjs`, composed through `renderFrame` in `sky-core.mjs`) is the canonical reference and is used when `prefers-reduced-motion: reduce` is set at load or in a `SKY_LEVERS=1` build. A GPU context loss stops the loop and a restore rebuilds the same seeded sky. If no drawing context is available at all, `.sky--fallback` hides the canvas and paints `sky-poster.svg` over the light gradient, with `sky-poster-dark.svg` replacing it through the `.sky::after` dark overlay.
- **Static poster fallbacks**: `assets/sky-poster.svg` and `assets/sky-poster-dark.svg` are generated by `node scripts/sky-poster.mjs` from the same core at a 1440×900 frame (720×450 blocks), time 0, shipped `SKY_DEFAULTS`, the light or dark palette, and the bundled PNG embedded as a data URI with a `sha256` metadata hash; tests recompute the hashes so the posters cannot go stale. They are static captures of the pixel sky, including cloud bands, stars (dark), and birds (light). Without JavaScript, the light poster is the `<noscript>` fallback; the poster in the build is also extracted to the 720×450 share card `assets/sky-poster.png` and is always the light poster. Never hand-edit the posters; regenerate them from the core.
- **Motion and lifecycle**: The frame loop caps at `maxFps: 24`, stops while the tab is hidden or the canvas is off-screen (IntersectionObserver), and stops on WebGL context loss; it resumes without reseeding. Under `prefers-reduced-motion: reduce`, the sky renders a still frame and theme changes resolve instantly, so motion is decorative and never required to read the page. The sky never takes layout space, never overlaps the sheet's text (the sheet is opaque `--paper` with a 2px `--sky-2` border), and never captures pointer events.
- **Tuning**: The shipped visual defaults live in `SKY_DEFAULTS` (`assets/sky-config.mjs`); a `SKY_LEVERS=1` dev build adds `data-sky-levers` to `<body>` and loads `assets/sky-levers.mjs` for live tuning, while production emits neither. `offsetY` is limited to ±400px so the field's vertical margin covers the pan without wrapping. `starCell`, `starDensity`, `starMedium`, `starLarge`, `starYellow`, `starBright`, `starDither`, `starTwinkle`, `starTwinkleSpeed`, and `starTwinkleSize` are the star vocabulary; `scale`, `gain`, `speed`, `falloff`, `dither`, `sky`, `stark`, `evolve*`, `warp*`, `cell`, and `tones` are the cloud vocabulary.
- **Background generation rules**: Build the page as a centered opaque paper sheet over a fixed, non-interactive full-viewport pixel sky. In light theme, draw a pale-to-deep blue sky (`--sky-1` at top fading to paper at 55%) with coarse 2px dithered cloud bands in the four light sky tones and sparse dark pixel birds; do not add soft gradients, blurs, photographic clouds, glows, or rounded shapes to the sky. In dark theme, cross the entire ramp to the dark four tones (`#C0BBAC` → `#777578` → `#414042` → `#1B1A16`), keep the same dithered cloud field, remove the birds, and tint stars in the clear band — mostly `#DDD0C5` white with some `#F8CD70` yellow cores and `#C0BBAC` dim edges, on a ~67px jittered grid, with single-block, two-block, and plus-shaped five-block stars. Keep the sheet's `2px solid var(--sky-2)` border and opaque `--paper` fill clearly readable over the sky at both the 1280×800 target and mobile widths; the sky is atmosphere only and must never compete with text or introduce a second typeface, icon set, or non-pixel motif.

## 7. Design System Notes for Stitch Generation

- **Atmosphere keywords**: Monospace editorial terminal, printed paper sheet over pixel-art sky, 80ch reading measure, 2px ruled grid, sharp corners, no shadows, no rounded cards, burnt-orange links on warm off-white paper, self-hosted Commit Mono, seven-square palette strip, light/dark sky swap, retro computing zine, technical catalogue, deliberate slowness.
- **Canonical color names + hex (light / dark)**:
  - Paper: `#f4f4ed` / `#4a484b`
  - Ink: `#14140f` / `#ddd0c5`
  - Accent (burnt orange / peach): `#b83d05` / `#ffab77`
  - Accent Bright (salmon / warm yellow): `#ff9767` / `#f8cd70`
  - Sky 1 (pale mist / warm grey): `#dfe5e7` / `#c0bbac`
  - Sky 2 (haze blue / mid grey): `#c5d5e5` / `#777578`
  - Sky 3 (day blue / dark grey): `#9ec8e4` / `#414042`
  - Sky 4 (deep blue / near-black): `#2157cc` / `#1b1a16`
  - Muted meta: `color-mix(in srgb, Ink 75%, Paper)` (`#4f4f4a` light / `#b0a79f` dark)
- **Generation rules**: Keep all surfaces square-cornered and flat; use `2px` rules instead of shadows or fills to separate rows, cards, and bars. Keep one monospace family (`Commit Mono`, fallback ui-monospace) for every text role; vary hierarchy only by size (`2rem` H1 uppercase / `1rem` H2 uppercase / `1rem` body / `0.875rem` meta & small / `0.75rem` table meta), weight (`400`, `500`, `600`), case, and color mix. Do not introduce sans-serif, rounded buttons, pills, gradients on cards, drop shadows, or icon libraries. Header/footer stay uppercase and carry the seven-square palette strip as the theme control. Use a single centered `80ch` sheet over the blue-sky background with `2ch` or `3ch` horizontal padding and `24px` line rhythm.
- **Component prompts**:
  - "A centered 80ch monospace editorial sheet on a pale blue pixel-cloud sky, `2px solid #c5d5e5` border, `24px 3ch` padding, uppercase header with accent nav links and a seven-square color strip at top-right, thin `2px solid #2157cc` rule underneath; body uses `16px/24px` Commit Mono in `#14140f` on `#f4f4ed` paper."
  - "A project catalogue table built from `2px solid #2157cc` tab and filter bars with active tab in `#14140f`, followed by a full-width table whose cells are ruled with `2px solid #14140f` and whose rows end in `2px solid #c5d5e5`; 6ch year column, 10ch category column, bold project titles, 14px blurbs, no cell padding beyond 12px vertical and 0.5ch horizontal, no rounded corners."
  - "A project detail article: 2rem uppercase H1, metadata line in `0.875rem` muted ink, a 2px `#c5d5e5`-bordered cover image, prose in `16px/24px` Commit Mono with burnt-orange `#b83d05` underlined links, a ruled links band bounded by `2px solid #c5d5e5` rules, and a muted dot-separated tag line closing the article; dark mode swaps to warm charcoal `#4a484b` paper, `#ddd0c5` ink, and `#ffab77` accents."

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Accordion** → `@components/accordion.html` — `accordion-single`, `accordion-group`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
