import manifest from './manifest.json';
import { Bq25896Logic } from './logic';
import { Bq25896UI, Bq25896ContextMenu, BOUNDS } from './ui';
import schematic from './schematic';
import { validation } from './validation';

export default {
    manifest,
    LogicClass: Bq25896Logic,
    Logic: Bq25896Logic,
    UI: Bq25896UI,
    ContextMenu: Bq25896ContextMenu,
    BOUNDS,
    schematic,
    validation,
};
