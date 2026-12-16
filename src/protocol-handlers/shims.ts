/**
 * shims.ts — unified ProtocolHandler<Req, Res> adapters (Phase 3).
 *
 * Each shim wraps ONE existing handler instance (the protocol base classes in
 * this folder are BaseComponent subclasses — handler and component are the
 * same object in legacy code) and translates the catalog §2 transfer shape
 * onto that class's real methods, behavior-identically: no timing, scaling,
 * or state is invented here beyond the documented unit conversions.
 *
 * Binding: pass the handler to the constructor, or call attach(comp) with a
 * component that IS the handler instance (typical during migration: a
 * component extending I2CProtocol constructs `new I2CProtocolShim(this)`).
 * With no handler bound, onTransfer returns the documented empty/default
 * result and never throws.
 *
 * Allocation: one Req/Res pair per transfer (transaction granularity, not
 * per-cycle) — shims are never called from the tick loop by runners.
 */
import type { CANFrame, CANTransferReq, CANTransferRes, IComponent, ProtocolHandler } from '../core/types';
import { I2CProtocol } from './i2c-device';
import { SPIProtocol } from './spi-device';
import { UARTProtocol } from './uart-device';
import { OneWireProtocol } from './onewire-device';
import { PWMProtocol, type PWMMeta } from './pwm-device';
import { PulseProtocol } from './pulse-device';
import { NeoPixelProtocol } from './neopixel-device';
import { I2SProtocol } from './i2s-device';

// ── I2C ────────────────────────────────────────────────────────────────────
// Legacy API is a byte stream: onI2CStart(addr, read) → onI2CByte ×N /
// onI2CReadByte ×N → onI2CStop() (STOP commits the write buffer into
// onI2CWriteRegister(reg, data)). The shim plays exactly that stream.
// A read with `reg` uses the repeated-start sequence (write reg byte, START
// again) so the handler's lastRegister is set before the read queue fills —
// identical to what runners do on the wire.

export interface I2CTransferReq {
    op: 'write' | 'read';
    /** 7-bit slave address; default: handler.getI2CAddress(). */
    addr?: number;
    /** Register pointer byte. Write: first byte sent. Read: repeated-start reg. */
    reg?: number;
    /** Write payload bytes after `reg` (default none). */
    data?: readonly number[];
    /** Read byte count (default 1). */
    count?: number;
}

export interface I2CTransferRes {
    ack: boolean;
    /** Bytes read (empty for writes and NACKs). */
    data: number[];
}

export class I2CProtocolShim implements ProtocolHandler<I2CTransferReq, I2CTransferRes> {
    readonly protocol = 'i2c' as const;
    private handler: I2CProtocol | null;

    constructor(handler: I2CProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof I2CProtocol) this.handler = comp;
    }

    onTransfer(req: I2CTransferReq): I2CTransferRes {
        const h = this.handler;
        if (!h) return { ack: false, data: [] };
        const addr = req.addr ?? h.getI2CAddress();
        if (req.op === 'read') {
            if (req.reg !== undefined) {
                if (!h.onI2CStart(addr, false)) return { ack: false, data: [] };
                h.onI2CByte(addr, req.reg);
                // Repeated START: drains the reg byte into lastRegister.
                if (!h.onI2CStart(addr, true)) return { ack: false, data: [] };
            } else if (!h.onI2CStart(addr, true)) {
                return { ack: false, data: [] };
            }
            const count = Math.max(0, Math.floor(req.count ?? 1));
            const data: number[] = [];
            for (let i = 0; i < count; i++) data.push(h.onI2CReadByte());
            h.onI2CStop();
            return { ack: true, data };
        }
        // write
        if (!h.onI2CStart(addr, false)) return { ack: false, data: [] };
        h.onI2CByte(addr, req.reg ?? 0);
        for (const b of req.data ?? []) h.onI2CByte(addr, b);
        h.onI2CStop();
        return { ack: true, data: [] };
    }
}

// ── SPI ────────────────────────────────────────────────────────────────────
// Legacy API is per-byte: onSPIByte(data) → MISO byte, with CS edges via
// onPinStateChange(csPin, isHigh, cycles) driving frame/command hooks.
// onSelect(selected) translates to that CS edge (honoring csActivelow and
// getCSPinName()); onTransfer loops onSPIByte. Typical use:
// onSelect(true) → onTransfer({bytes}) → onSelect(false), so the frame hooks
// (onSPICommand/onSPITransactionEnd) fire at deassert exactly as on the wire.
// `dc` (data/command for displays) drives the component's DC pin when the
// handler has one in its pin record — the same write runners do via wires.

export interface SPITransferReq {
    bytes: readonly number[];
    /** Data/command level for display-style parts (pin 'DC', when present). */
    dc?: boolean;
}

export interface SPITransferRes {
    /** MISO bytes, one per MOSI byte. */
    bytes: number[];
}

export class SPIProtocolShim implements ProtocolHandler<SPITransferReq, SPITransferRes> {
    readonly protocol = 'spi' as const;
    private handler: SPIProtocol | null;

    constructor(handler: SPIProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof SPIProtocol) this.handler = comp;
    }

    onSelect(selected: boolean): void {
        const h = this.handler;
        if (!h) return;
        const isHigh = h.csActivelow ? !selected : selected;
        // cycles is unused by the SPI CS branch (kept for the legacy shape).
        h.onPinStateChange(h.getCSPinName(), isHigh, 0);
    }

    onTransfer(req: SPITransferReq): SPITransferRes {
        const h = this.handler;
        if (!h) return { bytes: [] };
        if (req.dc !== undefined && 'DC' in h.pins) {
            h.setPinVoltage('DC', req.dc ? 5 : 0);
        }
        const out: number[] = [];
        for (const b of req.bytes) out.push(h.onSPIByte(b));
        return { bytes: out };
    }
}

// ── UART ───────────────────────────────────────────────────────────────────
// Legacy API: serialRx(byte) per RX byte (→ onUARTByte hook + counters),
// getNextTXByte() drains the TX queue (null when empty). The shim feeds all
// RX bytes, then drains TX into the result.

export interface UARTTransferReq {
    bytes: readonly number[];
}

export interface UARTTransferRes {
    txBytes: number[];
}

export class UARTProtocolShim implements ProtocolHandler<UARTTransferReq, UARTTransferRes> {
    readonly protocol = 'uart' as const;
    private handler: UARTProtocol | null;

    constructor(handler: UARTProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof UARTProtocol) this.handler = comp;
    }

    onTransfer(req: UARTTransferReq): UARTTransferRes {
        const h = this.handler;
        if (!h) return { txBytes: [] };
        for (const b of req.bytes) h.serialRx(b);
        const txBytes: number[] = [];
        // Bounded drain: a subclass TX source that never empties must not hang.
        for (let i = 0; i < 65536; i++) {
            const b = h.getNextTXByte();
            if (b === null) break;
            txBytes.push(b);
        }
        return { txBytes };
    }
}

// ── 1-Wire ─────────────────────────────────────────────────────────────────
// Legacy API is a pin-level timed FSM: onOneWireReset(pin, meta) (presence
// pulse is scheduled by the handler on the runner clock), onOneWireWriteBit(
// pin, bit, meta), onOneWireSlot(pin, meta). The shim forwards ops verbatim;
// `cycles` becomes meta.cycles (the handler anchors presence timing to it).
// No chip-select exists on this bus, so onSelect is intentionally absent —
// presence is the 'reset' op.

export interface OneWireTransferReq {
    /** Default: inferred — 'bits' when bits present, else 'writeBit' when bit
     *  present, else 'reset'. */
    op?: 'reset' | 'writeBit' | 'slot' | 'bits';
    /** DQ pin id (default 'DQ'). */
    pin?: string;
    bit?: number;
    bits?: readonly number[];
    /** Engine-cycle stamp forwarded as meta.cycles. */
    cycles?: number;
}

export interface OneWireTransferRes {
    ok: boolean;
    /** Handler FSM state after the op (ow_state). */
    state: string;
}

export class OneWireProtocolShim implements ProtocolHandler<OneWireTransferReq, OneWireTransferRes> {
    readonly protocol = '1wire' as const;
    private handler: OneWireProtocol | null;

    constructor(handler: OneWireProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof OneWireProtocol) this.handler = comp;
    }

    onTransfer(req: OneWireTransferReq): OneWireTransferRes {
        const h = this.handler;
        if (!h) return { ok: false, state: 'IDLE' };
        const pin = req.pin ?? 'DQ';
        const meta = { cycles: req.cycles };
        const op = req.op ?? (req.bits ? 'bits' : req.bit !== undefined ? 'writeBit' : 'reset');
        if (op === 'reset') {
            h.onOneWireReset(pin, meta);
        } else if (op === 'writeBit') {
            h.onOneWireWriteBit(pin, (req.bit ?? 0) & 1, meta);
        } else if (op === 'slot') {
            h.onOneWireSlot(pin, meta);
        } else {
            for (const b of req.bits ?? []) h.onOneWireWriteBit(pin, b & 1, meta);
        }
        const state = String((h.state as any)?.ow_state ?? 'IDLE');
        return { ok: true, state };
    }
}

// ── PWM ────────────────────────────────────────────────────────────────────
// Legacy API: onPWM(pinId, PWMMeta{frequencyHz, dutyCycle, pulseUs, periodUs})
// feeds a 4-sample stability window; settled signals emit via onPWMSignal.
// The shim derives frequencyHz/pulseUs from {duty, periodUs} unless given
// explicitly (1e6/periodUs and duty*periodUs — pure unit conversions).
// `settled` reports whether this sample completed the window and updated the
// handler's published pwm* state. Result fields read that published state.

export interface PWMTransferReq {
    /** Monitored pin id (default 'PWM'; handler also accepts manifest pin ids). */
    pin?: string;
    /** Duty cycle 0..1. */
    duty: number;
    periodUs: number;
    frequencyHz?: number;
    pulseUs?: number;
    /** Engine cycles at the edge, forwarded to the handler's silence tracker. */
    cycles?: number;
}

export interface PWMTransferRes {
    frequencyHz: number;
    dutyCycle: number;
    pulseUs: number;
    periodUs: number;
    pin: string | null;
    settled: boolean;
}

export class PWMProtocolShim implements ProtocolHandler<PWMTransferReq, PWMTransferRes> {
    readonly protocol = 'pwm' as const;
    private handler: PWMProtocol | null;

    constructor(handler: PWMProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof PWMProtocol) this.handler = comp;
    }

    onTransfer(req: PWMTransferReq): PWMTransferRes {
        const h = this.handler;
        if (!h) {
            return { frequencyHz: 0, dutyCycle: 0, pulseUs: 0, periodUs: 0, pin: null, settled: false };
        }
        const beforeFreq = Number(h.state?.pwmFrequencyHz || 0);
        const beforeDuty = Number(h.state?.pwmDutyCycle || 0);
        const frequencyHz = req.frequencyHz ?? (req.periodUs > 0 ? 1_000_000 / req.periodUs : 0);
        const pulseUs = req.pulseUs ?? req.duty * req.periodUs;
        const meta: PWMMeta & { cycles?: number } = {
            frequencyHz,
            dutyCycle: req.duty,
            pulseUs,
            periodUs: req.periodUs,
        };
        if (req.cycles !== undefined) meta.cycles = req.cycles;
        h.onPWM(req.pin ?? 'PWM', meta);
        const settled =
            Number(h.state?.pwmFrequencyHz || 0) !== beforeFreq ||
            Number(h.state?.pwmDutyCycle || 0) !== beforeDuty;
        return {
            frequencyHz: Number(h.state?.pwmFrequencyHz || 0),
            dutyCycle: Number(h.state?.pwmDutyCycle || 0),
            pulseUs: Number(h.state?.pwmPulseUs || 0),
            periodUs: Number(h.state?.pwmPeriodUs || 0),
            pin: (h.state?.pwmPin as string | null) ?? null,
            settled,
        };
    }
}

// ── Pulse ──────────────────────────────────────────────────────────────────
// Legacy API: inbound edges via onPinStateChange(pin, isHigh, cycles) →
// completed-pulse hook onPulseReceived; outbound exact-duration pulses via
// sendPulse(pin, isHigh, durationUs, idleVoltage) (ends in update()).
// Discriminated Req keeps the two directions explicit. `protocol` reports
// 'pwm': ProtocolName has no 'pulse' member and the catalog groups the two.

export type PulseTransferReq =
    | { kind: 'edge'; pinId: string; isHigh: boolean; cycles: number }
    | {
          kind: 'send';
          pinId: string;
          isHigh: boolean;
          durationUs: number;
          idleVoltage?: number;
          /** Engine cycles "now" — sendPulse schedules its end from the
           *  handler's lastCpuCycles (set by update()); provided here so a
           *  shim-driven send outside the tick still lands correctly. */
          cycles?: number;
      };

export interface PulseTransferRes {
    lastPulseDurationUs: number;
    lastPulsePin: string | null;
}

export class PulseProtocolShim implements ProtocolHandler<PulseTransferReq, PulseTransferRes> {
    readonly protocol = 'pwm' as const;
    private handler: PulseProtocol | null;

    constructor(handler: PulseProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof PulseProtocol) this.handler = comp;
    }

    onTransfer(req: PulseTransferReq): PulseTransferRes {
        const h = this.handler;
        if (!h) return { lastPulseDurationUs: 0, lastPulsePin: null };
        if (req.kind === 'edge') {
            h.onPinStateChange(req.pinId, req.isHigh, req.cycles);
        } else {
            if (req.cycles !== undefined) (h as any).lastCpuCycles = req.cycles;
            h.sendPulse(req.pinId, req.isHigh, req.durationUs, req.idleVoltage ?? 0);
        }
        return {
            lastPulseDurationUs: Number(h.state?.lastPulseDurationUs || 0),
            lastPulsePin: (h.state?.lastPulsePin as string | null) ?? null,
        };
    }
}

// ── NeoPixel ───────────────────────────────────────────────────────────────
// Legacy API is a CONSUMER: DIN edges via onPinStateChange(pin, isHigh,
// cycles) decode (WS2812 timing) into packed 0xRRGGBB pixels on latch.
// The catalog sketch {pixels:[r,g,b][]} is producer-shaped, so the shim is
// honestly edge-in / pixels-out: it feeds edges verbatim (no timing invented)
// and returns the handler's latched packed pixels plus their lossless RGB
// unpacking. Note the handler latches on a reset-window edge or idle timeout
// in update() — a frame may only appear in the result after such an edge.

export interface NeoPixelEdge {
    isHigh: boolean;
    cycles: number;
    /** DIN pin id (default: handler.getNeoPixelPinName()). */
    pin?: string;
}

export interface NeoPixelTransferReq {
    edges: readonly NeoPixelEdge[];
}

export interface NeoPixelTransferRes {
    /** Packed 0xRRGGBB pixels as latched by the handler. */
    pixels: number[];
    /** Same pixels unpacked to [r,g,b] triplets. */
    rgb: [number, number, number][];
}

export class NeoPixelProtocolShim implements ProtocolHandler<NeoPixelTransferReq, NeoPixelTransferRes> {
    readonly protocol = 'neopixel' as const;
    private handler: NeoPixelProtocol | null;

    constructor(handler: NeoPixelProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof NeoPixelProtocol) this.handler = comp;
    }

    onTransfer(req: NeoPixelTransferReq): NeoPixelTransferRes {
        const h = this.handler;
        if (!h) return { pixels: [], rgb: [] };
        const defaultPin = h.getNeoPixelPinName();
        for (const e of req.edges) {
            h.onPinStateChange(e.pin ?? defaultPin, e.isHigh, e.cycles);
        }
        const stored = (h.state as any)?.pixels;
        const pixels: number[] = Array.isArray(stored) ? [...stored] : [];
        const rgb: [number, number, number][] = pixels.map((p) => [
            (p >> 16) & 0xff,
            (p >> 8) & 0xff,
            p & 0xff,
        ]);
        return { pixels, rgb };
    }
}

// ── I2S ────────────────────────────────────────────────────────────────────
// Legacy API: onI2SFrame(channel, sample, bitsPerFrame) where `sample` is a
// signed 32-bit-domain word (16-bit PCM sign-extended <<16; the base class
// normalizes sample/2^31 clamped to [-1,1]). Catalog Req carries Int16Array
// PCM, so the shim left-shifts each int16 by 16 — exactly the word the
// handler's own DMA/bit-bang paths produce — then calls onI2SFrame per
// sample, de-interleaving channels (stereo default: even=L0, odd=R0).

export interface I2STransferReq {
    /** Signed 16-bit PCM ints, interleaved when channels=2. */
    samples: ArrayLike<number>;
    /** Default 2 (stereo). */
    channels?: 1 | 2;
    /** Default: handler.getI2SBitsPerFrame(). */
    bitsPerFrame?: number;
}

export interface I2STransferRes {
    frames: number;
    peakAmplitude: number;
    totalFrameCount: number;
}

export class I2SProtocolShim implements ProtocolHandler<I2STransferReq, I2STransferRes> {
    readonly protocol = 'i2s' as const;
    private handler: I2SProtocol | null;

    constructor(handler: I2SProtocol | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && comp instanceof I2SProtocol) this.handler = comp;
    }

    onTransfer(req: I2STransferReq): I2STransferRes {
        const h = this.handler;
        if (!h) return { frames: 0, peakAmplitude: 0, totalFrameCount: 0 };
        const channels = req.channels ?? 2;
        const bits = req.bitsPerFrame ?? h.getI2SBitsPerFrame();
        const n = req.samples?.length ?? 0;
        for (let i = 0; i < n; i++) {
            const raw = Math.trunc(Number(req.samples[i] ?? 0));
            const clamped = raw < -32768 ? -32768 : raw > 32767 ? 32767 : raw;
            const channel = (channels === 2 ? i % 2 : 0) as 0 | 1;
            h.onI2SFrame(channel, clamped << 16, bits);
        }
        return {
            frames: n,
            peakAmplitude: Number(h.state?.peakAmplitude || 0),
            totalFrameCount: Number(h.state?.totalFrameCount || 0),
        };
    }
}

// ── CAN ────────────────────────────────────────────────────────────────────

export interface CANHandlerLike {
    onCANFrame(frame: CANFrame): CANFrame[] | void;
}

export class CANProtocolShim implements ProtocolHandler<CANTransferReq, CANTransferRes> {
    readonly protocol = 'can' as const;
    private handler: CANHandlerLike | null;

    constructor(handler: CANHandlerLike | null = null) {
        this.handler = handler;
    }

    attach(comp: IComponent): void {
        if (!this.handler && typeof (comp as unknown as CANHandlerLike)?.onCANFrame === 'function') {
            this.handler = comp as unknown as CANHandlerLike;
        }
    }

    onTransfer(req: CANTransferReq): CANTransferRes {
        const h = this.handler;
        if (!h || !req?.frame) return { ack: false, frames: [] };
        const frame: CANFrame = {
            id: Number(req.frame.id) >>> 0,
            data: Array.from(req.frame.data || []),
            extended: Boolean(req.frame.extended),
            rtr: Boolean(req.frame.rtr),
            dlc: req.frame.dlc ?? (req.frame.data?.length ?? 0),
        };
        const out = h.onCANFrame(frame);
        return {
            ack: true,
            frames: Array.isArray(out) ? out : [],
        };
    }
}
