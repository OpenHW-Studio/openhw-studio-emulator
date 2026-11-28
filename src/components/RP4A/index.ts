import manifest from './manifest.json';
import { OpenhwRp4aUI, BOUNDS } from './ui';
import { BaseComponent } from '../BaseComponent';

// UI-only board shell. Execution lives in the worker runner. No MCU logic here.
class BoardShell extends BaseComponent {
  update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default { manifest, LogicClass: BoardShell, UI: OpenhwRp4aUI, BOUNDS };
