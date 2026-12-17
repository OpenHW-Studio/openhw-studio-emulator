import manifest from './manifest.json';
import { St7565Logic } from './logic';
import { St7565UI, St7565ContextMenu, BOUNDS } from './ui';
import schematic from './schematic';
import { validation } from './validation';

export default {
    manifest,
    LogicClass: St7565Logic,
    Logic: St7565Logic,
    UI: St7565UI,
    ContextMenu: St7565ContextMenu,
    BOUNDS,
    schematic,
    validation,
};

