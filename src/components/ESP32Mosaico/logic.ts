import { BaseComponent } from '../BaseComponent';
import type { ComponentContext, StepContext } from '../../core/types';
import type { AudioSink } from '../../core/extensions';

import { CO5300Logic } from '../openhw-co5300/logic';
import co5300Manifest from '../openhw-co5300/manifest.json';
import { CST9220Logic } from '../openhw-cst9220/logic';
import cst9220Manifest from '../openhw-cst9220/manifest.json';
import { ES8311Logic } from '../openhw-es8311/logic';
import es8311Manifest from '../openhw-es8311/manifest.json';
import { Logic as SpeakerLogic } from '../openhw-5w-speaker/logic';
import speakerManifest from '../openhw-5w-speaker/manifest.json';
import { BMI270Logic } from '../openhw-bmi270/logic';
import bmi270Manifest from '../openhw-bmi270/manifest.json';
import { BQ27220Logic } from '../openhw-bq27220/logic';
import bq27220Manifest from '../openhw-bq27220/manifest.json';
import { SC101IOTLogic } from '../openhw-sc101iot/logic';
import sc101iotManifest from '../openhw-sc101iot/manifest.json';
import { MosaicoInteractLogic } from '../openhw-mosaico-interact/logic';
import interactManifest from '../openhw-mosaico-interact/manifest.json';

export type MosaicoPeripheralKey =
  | 'display'
  | 'touch'
  | 'codec'
  | 'speaker'
  | 'imu'
  | 'gauge'
  | 'camera'
  | 'interact';

/**
 * Composite ESP-Mosaico board logic: owns and delegates to the 8 onboard
 * Mosaico peripherals on their internal QSPI/I2C0/I2C1/I2S/DVP/GPIO buses
 * while preserving standalone peripheral components in src/components/.
 */
export class ESP32MosaicoLogic extends BaseComponent {
  readonly display: CO5300Logic;
  readonly touch: CST9220Logic;
  readonly codec: ES8311Logic;
  readonly speaker: SpeakerLogic;
  readonly imu: BMI270Logic;
  readonly gauge: BQ27220Logic;
  readonly camera: SC101IOTLogic;
  readonly interact: MosaicoInteractLogic;

  private readonly peripherals: BaseComponent[];
  private audioSink: AudioSink | null = null;
  private activeI2CAddr = 0x5a;
  private lastPreviewWritten = -1;
  private lastPreviewDisplayOn = false;
  private cachedVramRgba: Uint8ClampedArray = new Uint8ClampedArray(0);
  private cachedVramWidth = 480;
  private cachedVramHeight = 480;
  private cachedVramFillPercent = 0;
  private externalFrameActive = false;

  constructor(id: string, manifest: any) {
    super(id, manifest);
    this.display = new CO5300Logic(`${id}:co5300`, co5300Manifest);
    this.touch = new CST9220Logic(`${id}:cst9220`, cst9220Manifest);
    this.codec = new ES8311Logic(`${id}:es8311`, es8311Manifest);
    this.speaker = new SpeakerLogic(`${id}:speaker`, speakerManifest);
    this.imu = new BMI270Logic(`${id}:bmi270`, bmi270Manifest);
    this.gauge = new BQ27220Logic(`${id}:bq27220`, bq27220Manifest);
    this.camera = new SC101IOTLogic(`${id}:sc101iot`, sc101iotManifest);
    this.interact = new MosaicoInteractLogic(`${id}:interact`, interactManifest);

    this.peripherals = [
      this.display,
      this.touch,
      this.codec,
      this.speaker,
      this.imu,
      this.gauge,
      this.camera,
      this.interact,
    ];
    this.syncCompositeState();
  }

  getPeripheral(key: MosaicoPeripheralKey): BaseComponent {
    return this[key];
  }

  override init(ctx: ComponentContext): void {
    super.init(ctx);
    for (const p of this.peripherals) {
      p.init(ctx);
    }
    this.syncCompositeState();
  }

  override update(
    cyclesOrCtx: number | StepContext,
    wires?: any[],
    allComponents?: BaseComponent[],
  ): void {
    const cycles =
      cyclesOrCtx && typeof cyclesOrCtx === 'object'
        ? (cyclesOrCtx as StepContext).cycles
        : (cyclesOrCtx as number);
    const wireList = wires ?? [];
    const compList = allComponents ?? [];

    let dirty = this.stateChanged;
    super.update(cycles, wireList, compList);
    for (const p of this.peripherals) {
      p.update(cyclesOrCtx as any, wireList, compList);
      if ((p as any).stateChanged) dirty = true;
    }

    // Bridge ES8311 DAC output into the onboard 5W speaker / AudioSink.
    const pcmOut = this.codec.drainAudioOut();
    if (pcmOut.length > 0) {
      const floatChunk = new Array<number>(pcmOut.length);
      for (let i = 0; i < pcmOut.length; i++) {
        floatChunk[i] = pcmOut[i] / 32768;
      }
      this.speaker.state.audioChunk = floatChunk;
      this.speaker.stateChanged = true;
      dirty = true;
      if (this.audioSink) {
        try {
          this.audioSink.push(pcmOut, 16000);
        } catch {
          /* never break sim */
        }
      }
    }

    if (dirty) {
      this.syncCompositeState();
    }
  }

  override reset(): void {
    super.reset();
    for (const p of this.peripherals) {
      p.reset();
    }
    this.activeI2CAddr = 0x5a;
    this.externalFrameActive = false;
    this.lastPreviewWritten = -1;
    this.lastPreviewDisplayOn = false;
    this.cachedVramRgba = new Uint8ClampedArray(0);
    this.cachedVramWidth = 480;
    this.cachedVramHeight = 480;
    this.cachedVramFillPercent = 0;
    this.syncCompositeState();
  }

  override destroy(): void {
    this.audioSink = null;
    for (const p of this.peripherals) {
      p.destroy();
    }
    super.destroy();
  }

  setAudioSink(sink: AudioSink | null): void {
    this.audioSink = sink;
    this.speaker.setAudioSink(sink);
  }

  // --- Internal I2C bus routing (I2C0 + left-slot I2C1) ---
  private i2cTargetFor(addr: number): any {
    switch (addr & 0x7f) {
      case 0x5a:
        return this.touch;
      case 0x55:
        return this.gauge;
      case 0x18:
      case 0x19:
        return this.codec;
      case 0x69:
        return this.imu;
      case 0x68:
        return this.camera;
      case 0x50:
        return this.interact;
      default:
        return null;
    }
  }

  routeI2CWrite(addr: number, reg: number, data: number[]): void {
    this.activeI2CAddr = addr & 0x7f;
    const target = this.i2cTargetFor(addr);
    if (target && typeof target.onI2CWriteRegister === 'function') {
      target.onI2CWriteRegister(reg, data);
      this.syncCompositeState();
    }
  }

  routeI2CRead(addr: number, reg: number, count: number): number[] {
    this.activeI2CAddr = addr & 0x7f;
    const target = this.i2cTargetFor(addr);
    if (target && typeof target.onI2CReadRequest === 'function') {
      return target.onI2CReadRequest(reg, count);
    }
    return new Array(count).fill(0xff);
  }

  onI2CWriteRegister(reg: number, data: number[], addr?: number): void {
    this.routeI2CWrite(addr ?? this.activeI2CAddr, reg, data);
  }

  onI2CReadRequest(reg: number, count: number, addr?: number): number[] {
    return this.routeI2CRead(addr ?? this.activeI2CAddr, reg, count);
  }

  // --- Internal QSPI display routing (CO5300) ---
  onCSAssert(): void {
    this.display.onCSAssert();
  }

  onCSDeassert(): void {
    this.display.onCSDeassert();
    this.syncCompositeState();
  }

  onSPIByteReceived(byte: number, index?: number): number {
    const res = this.display.onSPIByteReceived(byte, index);
    this.syncCompositeState();
    return res;
  }

  onQspiTransfer(bytes: number[]): number[] {
    const res = this.display.onQspiTransfer(bytes);
    this.syncCompositeState();
    return res;
  }

  // --- Internal I2S / PWM audio routing (ES8311 + 5W speaker) ---
  onI2SFrame(slot: number, sample: number, bits = 32): void {
    this.codec.onI2SFrame(slot, sample, bits);
    this.syncCompositeState();
  }

  onMicrophoneRequest(frames: number, rateHz = 16000): Int16Array {
    return this.codec.onMicrophoneRequest(frames, rateHz);
  }

  onPWMSignal(pinId: string, frequencyHz: number, dutyCycle: number, pulseUs: number): void {
    this.speaker.onPWMSignal(pinId, frequencyHz, dutyCycle, pulseUs);
    this.syncCompositeState();
  }

  onPWM(pinId: string, payload: any): void {
    this.speaker.onPWM(pinId, payload);
    this.syncCompositeState();
  }

  // --- Event routing to onboard peripherals ---
  onEvent(event: any): void {
    if (!event || typeof event !== 'object') return;
    const t = String(event.type || '');
    if (t.startsWith('touch-')) {
      this.touch.onEvent(event);
    } else if (t === 'tilt' || t === 'imu-set' || t === 'shake' || t === 'flat') {
      this.imu.onEvent(event);
    } else if (t === 'battery-set') {
      this.gauge.onEvent(event);
    } else if (t === 'tone') {
      this.codec.onEvent(event);
    } else if (t === 'press' || t === 'release' || t === 'motion' || t === 'light' || t === 'input') {
      this.interact.onEvent(event);
    }
    this.syncCompositeState();
  }

  /**
   * Direct native RGBA framebuffer fast-path (e.g. from esp32sim_display_copy_rgba).
   * Avoids redundant per-tick allocations and double RGB565->RGBA conversion.
   */
  setDisplayFrameRGBA(
    width: number,
    height: number,
    rgba: Uint8ClampedArray,
    displayOn: boolean,
    written: number,
    takeOwnership = false,
  ): void {
    this.externalFrameActive = true;
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    const totalPixels = w * h;
    let nonZero = 0;
    let sampled = 0;
    for (let p = 0; p < totalPixels; p += 16) {
      const o = p * 4;
      sampled++;
      if ((rgba[o] | rgba[o + 1] | rgba[o + 2]) !== 0) nonZero++;
    }
    this.cachedVramWidth = w;
    this.cachedVramHeight = h;
    if (displayOn && rgba.length >= totalPixels * 4) {
      this.cachedVramRgba = takeOwnership && rgba.length === totalPixels * 4
        ? rgba
        : new Uint8ClampedArray(rgba.subarray(0, totalPixels * 4));
    } else {
      this.cachedVramRgba = new Uint8ClampedArray(0);
    }
    this.cachedVramFillPercent = sampled > 0 && displayOn ? Math.round((nonZero / sampled) * 10000) / 100 : 0;
    this.lastPreviewWritten = written;
    this.lastPreviewDisplayOn = displayOn;
    this.state = {
      ...this.state,
      displayOn,
      written,
      vram: this.cachedVramRgba,
      vramWidth: w,
      vramHeight: h,
      vramFillPercent: this.cachedVramFillPercent,
    };
    this.stateChanged = true;
  }

  private syncCompositeState(): void {
    const d = this.externalFrameActive ? null : this.display.getSyncState();
    const t = this.touch.getSyncState();
    const c = this.codec.getSyncState();
    const s = this.speaker.getSyncState();
    const i = this.imu.getSyncState();
    const g = this.gauge.getSyncState();
    const cam = this.camera.getSyncState();
    const inter = this.interact.getSyncState();

    const written = this.externalFrameActive ? this.lastPreviewWritten : Number(d?.written ?? 0);
    const displayOn = this.externalFrameActive ? this.lastPreviewDisplayOn : Boolean(d?.displayOn);
    if (!this.externalFrameActive && (written !== this.lastPreviewWritten || displayOn !== this.lastPreviewDisplayOn)) {
      this.lastPreviewWritten = written;
      this.lastPreviewDisplayOn = displayOn;
      if (displayOn && written > 0 && typeof this.display.framebufferView === 'function') {
        const fb = this.display.framebufferView();
        const w = this.display.width || 480;
        const h = this.display.height || 480;
        const total = w * h;
        const rgba = new Uint8ClampedArray(total * 4);
        for (let idx = 0; idx < total; idx++) {
          const rgb = fb[idx] ?? 0;
          const o = idx * 4;
          rgba[o] = (rgb >> 16) & 0xff;
          rgba[o + 1] = (rgb >> 8) & 0xff;
          rgba[o + 2] = rgb & 0xff;
          rgba[o + 3] = 255;
        }
        let nonZero = 0;
        let sampled = 0;
        for (let idx = 0; idx < total; idx += 16) {
          sampled++;
          if ((fb[idx] & 0xffffff) !== 0) nonZero++;
        }
        this.cachedVramWidth = w;
        this.cachedVramHeight = h;
        this.cachedVramRgba = rgba;
        this.cachedVramFillPercent = sampled > 0 ? Math.round((nonZero / sampled) * 10000) / 100 : 0;
      } else {
        this.cachedVramRgba = new Uint8ClampedArray(0);
        this.cachedVramFillPercent = 0;
      }
    }

    this.state = {
      ...this.state,
      displayOn,
      brightness: Number(d?.brightness ?? 0),
      written,
      lastCommand: Number(d?.lastCommand ?? 0),
      vram: this.cachedVramRgba,
      vramWidth: this.cachedVramWidth,
      vramHeight: this.cachedVramHeight,
      vramFillPercent: this.cachedVramFillPercent,
      touched: Boolean(t?.touched),
      touchX: Number(t?.touchX ?? 0),
      touchY: Number(t?.touchY ?? 0),
      volumeDb: Number(c?.volumeDb ?? 0),
      muted: Boolean(c?.muted),
      toneHz: Number(c?.toneHz ?? 0),
      isPlaying: Boolean(s?.audioChunk),
      ax: Number(i?.ax ?? 0),
      ay: Number(i?.ay ?? 0),
      az: Number(i?.az ?? 1),
      charge: Number(g?.charge ?? 80),
      voltage: Number(g?.voltage ?? 3900),
      current: Number(g?.current ?? 0),
      frames: Number(cam?.frames ?? 0),
      keyL: Boolean(inter?.keyL),
      keyR: Boolean(inter?.keyR),
      motion: Boolean(inter?.motion),
      light: Number(inter?.light ?? 50),
    };
  }

  override getSyncState(): Record<string, any> {
    return {
      ...super.getSyncState(),
      display: this.display.getSyncState(),
      touch: this.touch.getSyncState(),
      codec: this.codec.getSyncState(),
      speaker: this.speaker.getSyncState(),
      imu: this.imu.getSyncState(),
      gauge: this.gauge.getSyncState(),
      camera: this.camera.getSyncState(),
      interact: this.interact.getSyncState(),
    };
  }
}
