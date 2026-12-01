// openhw-pcf8574 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { PCF8574Logic } from './logic';
import { Pcf8574UI, Pcf8574ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: PCF8574Logic,
  Logic: PCF8574Logic,
  UI: Pcf8574UI,
  ContextMenu: Pcf8574ContextMenu,
  BOUNDS,
  validation,
};
