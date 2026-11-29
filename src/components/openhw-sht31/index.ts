// openhw-sht31 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { SHT31Logic } from './logic';
import { Sht31UI, Sht31ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: SHT31Logic,
  Logic: SHT31Logic,
  UI: Sht31UI,
  ContextMenu: Sht31ContextMenu,
  BOUNDS,
  validation,
};
