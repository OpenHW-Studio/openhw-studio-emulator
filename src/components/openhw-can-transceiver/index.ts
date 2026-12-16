import manifest from './manifest.json';
import { CanTransceiverLogic } from './logic';
import { CanTransceiverUI, CanTransceiverContextMenu, BOUNDS } from './ui';
import schematic from './schematic';
import { validation } from './validation';

export default {
    manifest,
    LogicClass: CanTransceiverLogic,
    Logic: CanTransceiverLogic,
    UI: CanTransceiverUI,
    ContextMenu: CanTransceiverContextMenu,
    BOUNDS,
    schematic,
    validation,
};
