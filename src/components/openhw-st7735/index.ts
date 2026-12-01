// openhw-st7735 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { ST7735Logic } from './logic';
import { St7735UI, St7735ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: ST7735Logic,
  Logic: ST7735Logic,
  UI: St7735UI,
  ContextMenu: St7735ContextMenu,
  BOUNDS,
  validation,
};
