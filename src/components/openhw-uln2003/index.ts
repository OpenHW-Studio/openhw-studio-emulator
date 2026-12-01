// openhw-uln2003 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { ULN2003Logic } from './logic';
import { Uln2003UI, Uln2003ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: ULN2003Logic,
  Logic: ULN2003Logic,
  UI: Uln2003UI,
  ContextMenu: Uln2003ContextMenu,
  BOUNDS,
  validation,
};
