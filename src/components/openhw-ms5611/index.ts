// openhw-ms5611 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { MS5611Logic } from './logic';
import { Ms5611UI, Ms5611ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: MS5611Logic,
  Logic: MS5611Logic,
  UI: Ms5611UI,
  ContextMenu: Ms5611ContextMenu,
  BOUNDS,
  validation,
};
