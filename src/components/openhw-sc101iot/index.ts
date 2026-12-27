// openhw-sc101iot — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { SC101IOTLogic } from './logic';
import { Sc101iotUI, Sc101iotUIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: SC101IOTLogic,
  Logic: SC101IOTLogic,
  UI: Sc101iotUI,
  ContextMenu: Sc101iotUIContextMenu,
  BOUNDS,
  validation,
};
