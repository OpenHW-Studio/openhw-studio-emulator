// openhw-gps — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { GPSLogic } from './logic';
import { GpsUI, GpsContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: GPSLogic,
  Logic: GPSLogic,
  UI: GpsUI,
  ContextMenu: GpsContextMenu,
  BOUNDS,
  validation,
};
