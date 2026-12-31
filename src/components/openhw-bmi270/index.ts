// openhw-bmi270 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { BMI270Logic } from './logic';
import { Bmi270UI, Bmi270UIContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: BMI270Logic,
  Logic: BMI270Logic,
  UI: Bmi270UI,
  ContextMenu: Bmi270UIContextMenu,
  BOUNDS,
  validation,
};
