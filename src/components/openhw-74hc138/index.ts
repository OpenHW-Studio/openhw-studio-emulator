// openhw-74hc138 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { HC138Logic } from './logic';
import { HC138UI, HC138ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: HC138Logic,
  Logic: HC138Logic,
  UI: HC138UI,
  ContextMenu: HC138ContextMenu,
  BOUNDS,
  validation,
};
