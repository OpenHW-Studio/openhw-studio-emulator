// openhw-ads1115 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { ADS1115Logic } from './logic';
import { Ads1115UI, Ads1115ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: ADS1115Logic,
  Logic: ADS1115Logic,
  UI: Ads1115UI,
  ContextMenu: Ads1115ContextMenu,
  BOUNDS,
  validation,
};
