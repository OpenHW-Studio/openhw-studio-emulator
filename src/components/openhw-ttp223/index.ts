// openhw-ttp223 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { TTP223Logic } from './logic';
import { Ttp223UI, Ttp223ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: TTP223Logic,
  Logic: TTP223Logic,
  UI: Ttp223UI,
  ContextMenu: Ttp223ContextMenu,
  BOUNDS,
  validation,
};
