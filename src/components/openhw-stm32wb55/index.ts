import manifest from './manifest.json';
import { STM32WB55UI, BOUNDS } from './ui';
import schematic from './schematic';
import { BaseComponent } from '../BaseComponent';

class Stm32Wb55Shell extends BaseComponent {
    update(_cpuCycles: number, _currentWires: any[], _all: BaseComponent[]) {}
}

export default {
    manifest,
    LogicClass: Stm32Wb55Shell,
    UI: STM32WB55UI,
    BOUNDS,
    schematic,
};

