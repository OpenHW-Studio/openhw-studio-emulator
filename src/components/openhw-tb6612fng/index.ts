// openhw-tb6612fng — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { TB6612FNGLogic } from './logic';
import { Tb6612fngUI, Tb6612fngContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: TB6612FNGLogic,
  Logic: TB6612FNGLogic,
  UI: Tb6612fngUI,
  ContextMenu: Tb6612fngContextMenu,
  BOUNDS,
  validation,
};
