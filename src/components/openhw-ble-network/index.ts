import manifest from './manifest.json';
import { BLENetworkLogic as Logic } from './logic';
import { BLENetworkUI as UI, BOUNDS } from './ui';
import { validation } from './validation';

export const bleNetwork = {
  manifest,
  Logic,
  UI,
  BOUNDS,
  validation,
};

