# Artwork attribution — Raspberry Pi 4 B board

## Source

- **File:** `RaspberryPi Model 4B.svg` (top-down board drawing showing GPIO header, ports and silkscreen)
- **Source page:** https://commons.wikimedia.org/wiki/File:RaspberryPi_Model_4B.svg
- **Direct file URL:** https://upload.wikimedia.org/wikipedia/commons/5/51/RaspberryPi_Model_4B.svg
- **Author:** Efa (Wikimedia Commons, current revision 16 October 2023), based on the
  original drawing by Jstrom99 (28 October 2019)
- **License:** Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
  — https://creativecommons.org/licenses/by-sa/4.0/

> Note: the similarly named `RaspberryPi 4 Model B.svg` file contains a large
> embedded raster image. A pure-vector drawing by the same author (`RaspberryPi
> Model 4B.svg`) was chosen instead so the art stays resolution-independent.

## Files in this folder

- `board.svg` — unmodified SVG downloaded from the URL above (kept as the licensed source of truth).
- `PI4.svg` — adapted runtime copy referenced by `manifest.json` (`ui.svg`).
- `ui.tsx` — contains the same adapted markup inlined as a `String.raw` template literal
  (UI sources are transpiled from raw text in the browser, so asset imports are unavailable).

## Modifications made to the source artwork

1. The outer `<svg>` element was converted into a `<g>` wrapper so the drawing can be
   embedded inside the component's `156.25 × 312.5` viewBox.
2. The board was uniformly rotated 90° and scaled (`scale ≈ 0.020559`) to fit the
   component's portrait box without distortion. No non-uniform stretch was applied.
3. All SVG element `id`s and embedded SVG font-family names were prefixed with `pi4-`
   to prevent collisions when several board components are mounted together.
4. The existing pin marker circles and `data-pin` hit areas were appended unchanged;
   they are project code, not part of the licensed artwork, and keep using theme
   CSS variables (`var(--board-pin)`).

The board drawing itself is fixed-color (green PCB, original silkscreen colors) by
source design and does not follow the application theme; only the interactive
overlay is theme-aware. `BOUNDS`, pin positions, manifest `type`, `label` and `pins`
were not changed.

The adapted SVG artwork remains licensed under CC BY-SA 4.0, the same license as
the source. Retrieved 28 November 2026.
