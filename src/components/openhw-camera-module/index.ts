import manifest from './manifest.json';
import { CameraModuleUI, BOUNDS } from './ui';
import { BaseComponent } from '../BaseComponent';

/** Host camera: a wired frame input (flat RGB byte array) that the Pi
 * runner hands to picamera2.capture_array()/capture_file(). */
export class CameraModuleLogic extends BaseComponent {
  constructor(id: string, manifest: any) {
    super(id, manifest);
    this.state = {
      ...this.state,
      width: Number(manifest?.attrs?.width ?? 64),
      height: Number(manifest?.attrs?.height ?? 48),
      frame: [], framePixels: 0, checksum: 0, captures: 0,
    };
  }

  // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
  // Frame/capture counters back to constructor blanks; any harness-supplied
  // fullFrame dropped (re-supply via onEvent 'frame' after reset).
  reset(): void {
    super.reset();
    this.state = {
      ...this.state,
      width: Number(this.manifest?.attrs?.width ?? 64),
      height: Number(this.manifest?.attrs?.height ?? 48),
      frame: [], framePixels: 0, checksum: 0, captures: 0,
    };
    delete (this.state as any).fullFrame;
  }

  /** Frame input / capture protocol: called by the runner when a guest
   * capture pulls a frame from this host model. */
  onFrame(frame: number[]): void {
    const bytes = Array.isArray(frame) ? frame.map((v) => Number(v) & 0xff) : [];
    let checksum = 0;
    for (const b of bytes) checksum = (checksum + b) & 0xffff;
    this.setState({
      ...this.state,
      frame: bytes.slice(0, 64),
      framePixels: bytes.length / 3,
      checksum,
      captures: Number(this.state.captures || 0) + 1,
    } as any);
  }

  getFrame(): number[] {
    return Array.isArray((this.state as any).fullFrame)
      ? (this.state as any).fullFrame
      : [];
  }

  /** Set the deterministic frame supplied by the UI / e2e harness. */
  onEvent(event: any): void {
    if (!event) return;
    if (event.type === 'frame' && Array.isArray(event.value)) {
      this.state = {
        ...this.state,
        fullFrame: event.value.map((v: any) => Number(v) & 0xff),
      };
      this.onFrame(event.value);
    }
  }
}

export default { manifest, LogicClass: CameraModuleLogic, UI: CameraModuleUI, BOUNDS };
