// openhw-ina219 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { INA219Logic } from './logic';
import { Ina219UI, Ina219ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: INA219Logic,
  Logic: INA219Logic,
  UI: Ina219UI,
  ContextMenu: Ina219ContextMenu,
  BOUNDS,
  validation,
};
