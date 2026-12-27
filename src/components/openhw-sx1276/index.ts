// openhw-sx1276 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { SX1276Logic } from './logic';
import { Sx1276UI, Sx1276ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: SX1276Logic,
  Logic: SX1276Logic,
  UI: Sx1276UI,
  ContextMenu: Sx1276ContextMenu,
  BOUNDS,
  validation,
};
