import manifest from './manifest.json';
import { Pico2W6300UI, BOUNDS, contextMenuDuringRun } from './ui';
import { BaseComponent } from '../BaseComponent';

class OpenhwPico2W6300Shell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
  manifest,
  LogicClass: OpenhwPico2W6300Shell,
  UI: Pico2W6300UI,
  BOUNDS,
  contextMenuDuringRun,
};
