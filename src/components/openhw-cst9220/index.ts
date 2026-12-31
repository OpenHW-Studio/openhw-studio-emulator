// openhw-cst9220 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { CST9220Logic } from './logic';
import { Cst9220UI, Cst9220UIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: CST9220Logic,
  Logic: CST9220Logic,
  UI: Cst9220UI,
  ContextMenu: Cst9220UIContextMenu,
  BOUNDS,
  validation,
};
