// openhw-bq27220 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { BQ27220Logic } from './logic';
import { Bq27220UI, Bq27220UIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: BQ27220Logic,
  Logic: BQ27220Logic,
  UI: Bq27220UI,
  ContextMenu: Bq27220UIContextMenu,
  BOUNDS,
  validation,
};
