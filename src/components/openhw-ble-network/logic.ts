import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class BLENetworkLogic extends BaseComponent {
  update(_ctx?: number | StepContext) {
    // Shared BLE air routing is handled by BleVirtualHub / ble.worker.ts.
  }
}

