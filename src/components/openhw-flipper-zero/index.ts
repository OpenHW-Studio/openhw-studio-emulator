import manifest from './manifest.json';
import { FlipperZeroLogic } from './logic';
import { FlipperZeroUI, FlipperZeroContextMenu, BOUNDS } from './ui';
import schematic from './schematic';

export default {
    manifest,
    LogicClass: FlipperZeroLogic,
    Logic: FlipperZeroLogic,
    UI: FlipperZeroUI,
    ContextMenu: FlipperZeroContextMenu,
    BOUNDS,
    schematic,
};

