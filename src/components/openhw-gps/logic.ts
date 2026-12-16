import { UARTProtocol } from '../../protocol-handlers/uart-device';
import type { StepContext } from '../../core/types';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';

// GPS module (NEO-6M class) — UART NMEA 0183 output at 9600 baud (default
// 1 Hz fix rate). The logic emits one $GPGGA + $GPRMC pair per simulated
// second into the UARTProtocol TX queue; runners pump getNextTXByte() into
// the guest UART RX (esp32sc runner: `driveEsp32UartTx`).
//
// Sentence bodies follow NMEA 0183 field order with XOR checksums:
//   $GPGGA,utc,lat,NS,lon,EW,quality,sats,hdop,alt,M,geoidSep,M,,*CS
//   $GPRMC,utc,A,lat,NS,lon,EW,speedKn,course,date,,,A*CS
// Coordinates convert decimal degrees → ddmm.mmmm / dddmm.mmmm (3 decimal
// minutes; quantization 1e-4' ≈ 1.9e-6° latitude). Position/time are
// attrs (latitude, longitude, utcTime hhmmss, utcDate ddmmyy, altitude,
// satellites, hdop, speedKn, courseDeg).

export function nmeaChecksum(body: string): number {
    let cs = 0;
    for (let i = 0; i < body.length; i++) cs ^= body.charCodeAt(i) & 0xff;
    return cs & 0xff;
}

function formatCoord(value: number, degreeDigits: number): { text: string; hemiSign: number } {
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    let deg = Math.floor(abs);
    let minutes = (abs - deg) * 60;
    // Round minutes to 3 decimals; carry into degrees on 60.000 overflow.
    minutes = Math.round(minutes * 1000) / 1000;
    if (minutes >= 60) { minutes -= 60; deg += 1; }
    const degText = String(deg).padStart(degreeDigits, '0');
    const minText = minutes.toFixed(3).padStart(6, '0');
    return { text: `${degText}${minText}`, hemiSign: sign };
}

function numAttrText(value: unknown, fallback: string): string {
    const s = String(value ?? '').trim();
    return s.length ? s : fallback;
}

export function buildGGA(attrs: any): string {
    const lat = numericAttr(attrs?.latitude, 48.1173);
    const lon = numericAttr(attrs?.longitude, 11.516667);
    const la = formatCoord(lat, 2);
    const lo = formatCoord(lon, 3);
    const body = [
        'GPGGA',
        numAttrText(attrs?.utcTime, '123519'),
        la.text, lat < 0 ? 'S' : 'N',
        lo.text, lon < 0 ? 'W' : 'E',
        numAttrText(attrs?.fixQuality, '1'),
        numAttrText(attrs?.satellites, '08'),
        numAttrText(attrs?.hdop, '0.9'),
        numAttrText(attrs?.altitude, '545.4'), 'M',
        numAttrText(attrs?.geoidSep, '46.9'), 'M',
        '', '',
    ].join(',');
    return `$${body}*${nmeaChecksum(body).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function buildRMC(attrs: any): string {
    const lat = numericAttr(attrs?.latitude, 48.1173);
    const lon = numericAttr(attrs?.longitude, 11.516667);
    const la = formatCoord(lat, 2);
    const lo = formatCoord(lon, 3);
    const body = [
        'GPRMC',
        numAttrText(attrs?.utcTime, '123519'),
        'A',
        la.text, lat < 0 ? 'S' : 'N',
        lo.text, lon < 0 ? 'W' : 'E',
        numAttrText(attrs?.speedKn, '0.0'),
        numAttrText(attrs?.courseDeg, '0.0'),
        numAttrText(attrs?.utcDate, '230394'),
        '', '', 'A',
    ].join(',');
    return `$${body}*${nmeaChecksum(body).toString(16).toUpperCase().padStart(2, '0')}`;
}

const EMIT_PERIOD_US = 1_000_000; // 1 Hz fix rate

export class GPSLogic extends UARTProtocol {
    private latitude: number;
    private longitude: number;
    private sentencesEmitted = 0;
    private lastEmitCycles: number | null = null;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.latitude = numericAttr(manifest?.attrs?.latitude, 48.1173);
        this.longitude = numericAttr(manifest?.attrs?.longitude, 11.516667);
        this.state = {
            ...this.state,
            latitude: this.latitude,
            longitude: this.longitude,
            fixQuality: numericAttr(manifest?.attrs?.fixQuality, 1),
            sentencesEmitted: 0,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.latitude = numericAttr(this.manifest?.attrs?.latitude, 48.1173);
        this.longitude = numericAttr(this.manifest?.attrs?.longitude, 11.516667);
        this.sentencesEmitted = 0;
        this.lastEmitCycles = null;
        this.txQueue = [];
        this.state = {
            ...this.state,
            latitude: this.latitude,
            longitude: this.longitude,
            fixQuality: numericAttr(this.manifest?.attrs?.fixQuality, 1),
            sentencesEmitted: 0,
        };
    }

    private sentenceAttrs(): any {
        const a: any = { ...(this.manifest?.attrs || {}) };
        a.latitude = String(this.latitude);
        a.longitude = String(this.longitude);
        return a;
    }

    private emitPair(): void {
        const pair = `${buildGGA(this.sentenceAttrs())}\r\n${buildRMC(this.sentenceAttrs())}\r\n`;
        for (let i = 0; i < pair.length; i++) this.txQueue.push(pair.charCodeAt(i) & 0xff);
        this.sentencesEmitted += 2;
        this.setState({ sentencesEmitted: this.sentencesEmitted });
    }

    override getNextTXByte(): number | null {
        const b = super.getNextTXByte();
        if (b !== null) {
            this.state.uartTxBytes = Number(this.state.uartTxBytes || 0) + 1;
        }
        return b;
    }

    onUARTByte(_byte: number): void {
        // Config input (UBX/NMEA commands from the host) is counted by the
        // UARTProtocol base state; the modelled fix is attrs-driven.
    }

    onEvent(event: any): void {
        if (event?.latitude !== undefined) this.latitude = numericAttr(event.latitude, this.latitude);
        if (event?.longitude !== undefined) this.longitude = numericAttr(event.longitude, this.longitude);
        if (event?.type === 'position-change') {
            this.latitude = numericAttr(event.lat ?? event.latitude, this.latitude);
            this.longitude = numericAttr(event.lon ?? event.lng ?? event.longitude, this.longitude);
        }
        this.setState({ latitude: this.latitude, longitude: this.longitude });
    }

    update(cpuCyclesOrCtx?: number | StepContext): void {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : Number(cpuCyclesOrCtx ?? 0);
        if (this.lastEmitCycles === null) {
            this.lastEmitCycles = cpuCycles;
            this.emitPair();
            return;
        }
        if (cyclesToUs(this as any, cpuCycles - this.lastEmitCycles) >= EMIT_PERIOD_US) {
            this.lastEmitCycles = cpuCycles;
            this.emitPair();
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            latitude: Number(this.latitude.toFixed(6)),
            longitude: Number(this.longitude.toFixed(6)),
            sentencesEmitted: this.sentencesEmitted,
            baudRate: Number(this.state.baudRate || 9600),
        });
    }

    uiState() {
        return {
            f: { latitude: this.latitude, longitude: this.longitude },
            i: { sentencesEmitted: this.sentencesEmitted },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'TX']);
        if (missing.length) return issue('gps-wiring', `⚠️ [GPS ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire VCC, GND and TX to the board RX pin.');
        return null;
    }
}
