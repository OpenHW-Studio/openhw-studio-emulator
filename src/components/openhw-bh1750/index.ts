// openhw-bh1750 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { BH1750Logic } from './logic';
import { Bh1750UI, Bh1750ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: BH1750Logic,
  Logic: BH1750Logic,
  UI: Bh1750UI,
  ContextMenu: Bh1750ContextMenu,
  BOUNDS,
  validation,
};
