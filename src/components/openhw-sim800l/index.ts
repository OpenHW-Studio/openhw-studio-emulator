// openhw-sim800l — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { SIM800LLogic } from './logic';
import { Sim800lUI, Sim800lContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: SIM800LLogic,
  Logic: SIM800LLogic,
  UI: Sim800lUI,
  ContextMenu: Sim800lContextMenu,
  BOUNDS,
  validation,
};
