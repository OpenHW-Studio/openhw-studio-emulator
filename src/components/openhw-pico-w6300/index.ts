import manifest from './manifest.json';
import { PicoW6300UI, BOUNDS, contextMenuDuringRun } from './ui';
import { BaseComponent } from '../BaseComponent';

class OpenhwPicoW6300Shell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
  manifest,
  LogicClass: OpenhwPicoW6300Shell,
  UI: PicoW6300UI,
  BOUNDS,
  contextMenuDuringRun,
};
