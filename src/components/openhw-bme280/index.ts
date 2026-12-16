// openhw-bme280 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { BME280Logic } from './logic';
import { Bme280UI, Bme280ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: BME280Logic,
  Logic: BME280Logic,
  UI: Bme280UI,
  ContextMenu: Bme280ContextMenu,
  BOUNDS,
  validation,
};
