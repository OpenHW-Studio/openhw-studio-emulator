import manifest from './manifest.json';
import { OpenhwPi5UI, BOUNDS } from './ui';
import { BaseComponent } from '../BaseComponent';

// UI-only board shell. Execution is CPython in Pyodide driving the JS
// peripheral models in src/worker/runners/rpi-pyodide-runner.ts — do NOT
// resurrect MCU logic in this component.
class OpenhwPi5BoardShell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
  manifest,
  LogicClass: OpenhwPi5BoardShell,
  UI: OpenhwPi5UI,
  BOUNDS
};
