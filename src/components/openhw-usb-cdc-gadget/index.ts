import manifest from './manifest.json';
import { UsbCdcGadgetUI, BOUNDS } from './ui';
import { UsbCdcGadgetLogic } from './logic';

export default {
    manifest,
    LogicClass: UsbCdcGadgetLogic,
    UI: UsbCdcGadgetUI,
    BOUNDS,
};
