// openhw-mosaico-interact — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { MosaicoInteractLogic } from './logic';
import { MosaicoInteractUI, MosaicoInteractUIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: MosaicoInteractLogic,
  Logic: MosaicoInteractLogic,
  UI: MosaicoInteractUI,
  ContextMenu: MosaicoInteractUIContextMenu,
  BOUNDS,
  validation,
};
