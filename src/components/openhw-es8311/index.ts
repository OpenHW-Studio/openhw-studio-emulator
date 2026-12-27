// openhw-es8311 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { ES8311Logic } from './logic';
import { Es8311UI, Es8311UIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: ES8311Logic,
  Logic: ES8311Logic,
  UI: Es8311UI,
  ContextMenu: Es8311UIContextMenu,
  BOUNDS,
  validation,
};
