// openhw-ds3231 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { DS3231Logic } from './logic';
import { Ds3231UI, Ds3231ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: DS3231Logic,
  Logic: DS3231Logic,
  UI: Ds3231UI,
  ContextMenu: Ds3231ContextMenu,
  BOUNDS,
  validation,
};
