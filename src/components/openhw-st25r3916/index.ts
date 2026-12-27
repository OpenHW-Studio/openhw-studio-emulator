import manifest from './manifest.json';
import { St25r3916Logic } from './logic';
import { St25r3916UI, St25r3916ContextMenu, BOUNDS } from './ui';
import schematic from './schematic';
import { validation } from './validation';

export default {
    manifest,
    LogicClass: St25r3916Logic,
    Logic: St25r3916Logic,
    UI: St25r3916UI,
    ContextMenu: St25r3916ContextMenu,
    BOUNDS,
    schematic,
    validation,
};
