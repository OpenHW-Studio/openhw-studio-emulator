# Artwork attribution — Raspberry Pi 5 board

## Source

- **File:** `RaspberryPi 5B 28-08-2024.svg` (top-down board drawing showing GPIO header,
  ports and silkscreen; power port correctly labelled USB-C)
- **Source page:** https://commons.wikimedia.org/wiki/File:RaspberryPi_5B_28-08-2024.svg
- **Direct file URL:** https://upload.wikimedia.org/wikipedia/commons/f/f7/RaspberryPi_5B_28-08-2024.svg
- **Author:** Wikimedia user Efa (original drawing, 9 October 2023); this revision
  uploaded by Wikimedia user WBFRC492 on 28 August 2024 (changed the power port
  label from Micro-USB to USB-C)
- **License:** Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
  — https://creativecommons.org/licenses/by-sa/4.0/

## Files in this folder

- `board.svg` — unmodified SVG downloaded from the URL above (kept as the licensed source of truth).
- `PI5.svg` — adapted runtime copy referenced by `manifest.json` (`ui.svg`).
- `ui.tsx` — contains the same adapted markup inlined as a `String.raw` template literal
  (UI sources are transpiled from raw text in the browser, so asset imports are unavailable).

## Modifications made to the source artwork

1. The outer `<svg>` element was converted into a `<g>` wrapper so the drawing can be
   embedded inside the component's `156.25 × 312.5` viewBox.
2. The board was uniformly rotated 90° and scaled (`scale ≈ 0.020559`) to fit the
   component's portrait box without distortion. No non-uniform stretch was applied.
3. All SVG element `id`s and embedded SVG font-family names were prefixed with `pi5-`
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
