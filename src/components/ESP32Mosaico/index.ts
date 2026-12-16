import manifest from './manifest.json';
import { ESP32MosaicoUI, BOUNDS } from './ui';
import { ESP32MosaicoLogic } from './logic';

export default {
    manifest,
    LogicClass: ESP32MosaicoLogic,
    UI: ESP32MosaicoUI,
    BOUNDS
};
