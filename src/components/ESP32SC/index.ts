import manifest from './manifest.json';
import { Esp32ScUI, BOUNDS } from './ui';
import { BaseComponent } from '../BaseComponent';

// UI-only board shell: the esp32sim classic CPU/runner lives in the frontend's
// esp32sc-runner.ts. Do NOT resurrect CPU logic here — this is only the
// visual + pin map so the board can be placed and wired on the canvas.
class Esp32ScBoardShell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
    manifest,
    LogicClass: Esp32ScBoardShell,
    UI: Esp32ScUI,
    BOUNDS
};
