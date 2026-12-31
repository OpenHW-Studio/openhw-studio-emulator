import manifest from './manifest.json';
import { UnoR4MinimaUI, BOUNDS } from './ui';
import { BaseComponent } from '../BaseComponent';

// UI-only board shell: the Uno R4 CPU/runner lives in the frontend's
// uno-r4-runner.ts over the @danish9661/uno-r4-emulator dual-worker engine
// (RA4M1 wasm + ESP32-S3 coprocessor on WiFi). Do not add CPU logic here —
// this is only the visual and pin map so the board can be placed and wired.
class BoardShell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
    manifest,
    LogicClass: BoardShell,
    UI: UnoR4MinimaUI,
    BOUNDS
};
