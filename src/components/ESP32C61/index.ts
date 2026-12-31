import manifest from './manifest.json';
import { ESP32C61UI, BOUNDS } from './ui';
import { BaseComponent } from '../BaseComponent';

// UI-only board shell: the ESP32-C61 CPU/runner lives in the frontend's
// esp32sc-runner.ts. Do not add CPU logic here — this is only the visual and
// pin map so the board can be placed and wired on the canvas.
class BoardShell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
    manifest,
    LogicClass: BoardShell,
    UI: ESP32C61UI,
    BOUNDS
};
