// openhw-co5300 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { CO5300Logic } from './logic';
import { Co5300UI, Co5300UIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: CO5300Logic,
  Logic: CO5300Logic,
  UI: Co5300UI,
  ContextMenu: Co5300UIContextMenu,
  BOUNDS,
  validation,
};
