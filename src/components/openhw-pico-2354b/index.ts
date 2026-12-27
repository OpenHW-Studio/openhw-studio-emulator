import manifest from './manifest.json';
import { Pico2354bUI, BOUNDS, contextMenuDuringRun } from './ui';
import { BaseComponent } from '../BaseComponent';

// UI-only board shell: visual + pins only.
// The RP2354B CPU/runner logic lives in the frontend pico-runner
// (pico-emu package, chip=4; arch m33/rv32); this shell only carries visual state.
class Pico2354bBoardShell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
  manifest,
  LogicClass: Pico2354bBoardShell,
  UI: Pico2354bUI,
  BOUNDS,
  contextMenuDuringRun,
};
