import manifest from './manifest.json';
import { SdioHostLogic as Logic } from './logic';
import { SdioHostUI as UI, BOUNDS } from './ui';
import { validation } from './validation';

export const sdioHost = {
  manifest,
  Logic,
  UI,
  BOUNDS,
  validation,
};
