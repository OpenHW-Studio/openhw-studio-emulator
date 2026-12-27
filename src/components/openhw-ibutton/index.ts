import manifest from './manifest.json';
import { IbuttonLogic } from './logic';
import { IbuttonUI, IbuttonContextMenu, BOUNDS } from './ui';
import schematic from './schematic';
import { validation } from './validation';

export default {
    manifest,
    LogicClass: IbuttonLogic,
    Logic: IbuttonLogic,
    UI: IbuttonUI,
    ContextMenu: IbuttonContextMenu,
    BOUNDS,
    schematic,
    validation,
};
