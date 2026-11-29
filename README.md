# OpenHW Emulator - Simulation Engine

> The core simulation engine and component registry for the OpenHW Studio platform. It provides AVR CPU emulation (via `avr8js`), circuit validation logic, and shared component manifests.

---

## Overview

The Emulator package is a shared library that defines how components behave and how the simulation runs. It is consumed by both the **Frontend** (as a Web Worker) and can be run as a standalone **Node.js server** for validation or remote simulation services.

### Key Responsibilities:
- **CPU Emulation**: Wraps `avr8js` to simulate ATmega328P (Arduino Uno) at 16MHz.
- **Component Registry**: Defines the JSON manifests for all supported components (LEDs, LCDs, Motors, etc.).
- **Circuit Validation**: Implements a graph-based validation engine to detect wiring errors (e.g., short circuits, missing resistors) before simulation starts.
- **Pin Logic**: Handles the digital and analog signal mapping between the CPU and virtual components.
- **Component Status & Capabilities**: For details on how component verification levels, hardware checklists, and visibility controls work across the emulator and frontend, see [**Component Status & Visibility Guide**](./COMPONENT_STATUS_GUIDE.md).

### Schematic View symbols (wiring/view, not SPICE)

Each component folder ships a `schematic.ts` exporting
`{ width, height, refPrefix, pins: [{id, label, x, y, side}], body: string[], source, note }`.
Pin ids/labels come from that folder's `manifest.json`; the `body` is a list of
SVG fragments with `{{ref}}`, `{{label}}`, `{{type}}` and `{{value}}` text tokens.
The frontend reads `SCHEMATICS` (exported from `src/components/index.ts`) through
its component registry and renders one symbol per placed component in
**Tool → Schematic View**. These are wiring/view symbols only — no electrical
behaviour or netlist is inferred. Every symbol declares `bodyBounds`; all pins
sit exactly on one of its edges (supplies on top/bottom, I/O on left/right,
boards around the perimeter) and no two pins share a coordinate.
`node scripts/gen-schematics.mjs` regenerates the deterministic rectangle/board
stubs; files marked `HAND-WRITTEN OVERRIDE` are skipped. `npm run build` runs
`gen-schematics --check` plus `scripts/validate-schematics.mjs`, which asserts
100% coverage (one symbol per manifest-backed folder) and verifies body bounds,
edge placement, uniqueness and exactly-one-manifest-pin-id for all 157
components.

### Runtime Notes (March 2026)
- RP2040/Pico simulation paths now use validated firmware vector loading to avoid invalid-memory execution loops from malformed firmware payloads.
- Frontend code explorer supports per-file disable/enable via `.disabled` suffix; disabled files are ignored during source selection.

---

## Project Structure

```
openhw-studio-emulator/
├── src/
│   ├── components/         # Manifests and logic for all virtual components (Entry Point)
│   │   └── index.ts        # Library exports
│   ├── circuit-validation/ # Graph-based wiring safety checker
│   ├── avr/               # AVR CPU orchestration logic
│   └── server.js          # Standalone WebSocket/HTTP simulation server
├── package.json
└── README.md
```

---

## Usage

### In the Frontend
The frontend links to this package via `npm link` and imports component definitions. The simulation execution loop runs inside a Web Worker (`simulation.worker.ts`) using the logic exported from here.

### Standalone Server
You can run a standalone simulation server that accepts hex files and streams pin states via WebSockets:

```bash
npm install
npm start
```
The server will start on port `8080` (default).

---

## Development & Linking

To use this local package in the frontend during development:

1. **Register the link**:
   ```bash
   cd openhw-studio-emulator
   npm link
   ```

2. **Link from frontend**:
   ```bash
   cd ../OpenHW-studio-frontend
   npm link @openhw/emulator
   ```

---

## Deployment Note (Vercel & Docker)

When deploying to **Vercel** or other cloud platforms, ensure that you are using the package version from GitHub (e.g., `"@openhw/emulator": "github:OpenHW-Studio/openhw-studio-emulator#develop"`) in your `package.json`.

For **Docker** environments, you can mount the local emulator folder to the container and set the `EMULATOR_PATH` environment variable in your `docker-compose.yml`:

```yaml
services:
  backend:
    environment:
      - EMULATOR_PATH=/usr/src/openhw-studio-emulator
    volumes:
      - ./openhw-studio-emulator:/usr/src/openhw-studio-emulator
```

---

*Part of the OpenHW Studio platform. See also: [OpenHW-studio-frontend](../OpenHW-studio-frontend) and [openhw-studio-backend](../openhw-studio-backend).*

