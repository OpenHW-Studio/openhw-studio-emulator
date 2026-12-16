import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// ES8311 — mono audio codec (ESP-Mosaico): I2C register file + I2S path,
// modelled after the esp-emulator example part:
//   * Address 0x19 on ESP-Mosaico (CE high); 0x18 with CE low
//     (attrs.address overrides both). 256 registers read back what was
//     written; identity FDh=83h FEh=11h FFh=00h is read-only — that is
//     how esp_codec_dev recognises the chip.
//   * Playback: I2S frames arrive via onI2SFrame (runner contract, same
//     as openhw-max98357); the left slot goes through the DAC volume
//     (32h, 0.5 dB/step, BFh = 0 dB), silent while muted (31h bits 6-5)
//     or the PA amplifier-enable pin is low. Captured mono PCM is the
//     wav-out tap: drainAudioOut() (host side; wiring a runner wav
//     recorder to it is the engine/runner boundary, not modelled here).
//   * Record: onMicrophoneRequest (INMP441 contract) returns fed samples
//     duplicated L=R, or a -12 dBFS test tone while toneHz > 0, else
//     silence. feedAudioIn() is the wav-in tap (runner wav feeding is
//     likewise the runner boundary).
//   * Clock registers are not modelled: rates come from the I2S port
//     arguments (upstream part does the same).

const REG_DAC_MUTE = 0x31;
const REG_DAC_VOLUME = 0x32;
const DAC_MUTED = 0x60;
const VOLUME_0DB = 0xbf;
const REG_ID1 = 0xfd;
const MAX_HELD = 12000; // samples kept either way (~250 ms at 48 kHz)

export class ES8311Logic extends I2CProtocol {
    private regs = new Uint8Array(256);
    private heard: number[] = [];
    private held: number[] = [];
    private toneHz = 0;
    private phase = 0;
    private peak = 0;
    private playedFrames = 0;
    private micFramesFed = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.regs[0xfd] = 0x83;
        this.regs[0xfe] = 0x11;
        this.regs[0xff] = 0x00;
        this.state = {
            ...this.state,
            playing: false, levelDbfs: -99, volumeDb: 0, muted: false,
            amplifier: true, toneHz: 0, playedFrames: 0, micFramesFed: 0,
        };
    }

    override getI2CAddress(): number {
        const attr = numericAttr(this.manifest?.attrs?.address, NaN);
        if (Number.isFinite(attr)) return attr & 0x7f;
        // Default is the ESP-Mosaico strap (CE high -> 0x19), matching the
        // upstream board file "addr": 25. An unwired CE pin reads 0 V in
        // the model but must not silently re-address the part to 0x18:
        // runners replace manifest attrs with circuit attrs, so the
        // datasheet CE-low address is only selectable via attrs.address.
        return 0x19;
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        for (let i = 0; i < data.length; i++) {
            const r = (reg + i) & 0xff;
            if (r < REG_ID1) this.regs[r] = data[i] & 0xff;
        }
        this.syncState();
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.regs[(reg + i) & 0xff]);
        return out;
    }

    private muted(): boolean { return (this.regs[REG_DAC_MUTE] & DAC_MUTED) !== 0; }

    private volumeHalfDb(): number { return this.regs[REG_DAC_VOLUME] - VOLUME_0DB; }

    private amplifierOn(): boolean {
        // Upstream: no PA pin wired -> amplifier always on.
        if (!this.pins?.['PA']) return true;
        try { return this.getPinVoltage('PA') > 2.5; } catch { return false; }
    }

    private audibleGain(): number {
        if (this.muted() || !this.amplifierOn()) return 0;
        return Math.pow(10, this.volumeHalfDb() / 40);
    }

    private levelDbfs(): number {
        if (this.peak <= 0) return -99;
        return Math.round(20 * Math.log10(this.peak / 32768));
    }

    private syncState(): void {
        this.setState({
            muted: this.muted(),
            volumeDb: this.volumeHalfDb() / 2,
            amplifier: this.amplifierOn(),
            toneHz: this.toneHz,
        });
    }

    // ── I2S playback capture (wav-out tap) ────────────────────────────────

    /** Runner I2S contract (openhw-max98357 shape): left slot through DAC.
     *  Sample convention across runners is int32 full-scale (16-bit sample
     *  << 16, see I2SProtocol pin decode + esp32sc TX tap), independent of
     *  bitsPerFrame, so the 16-bit value is sample >> 16. */
    onI2SFrame(channel: 0 | 1, sample: number, _bitsPerFrame: number): void {
        if (channel !== 0) return;
        const s16 = (Number(sample) | 0) >> 16;
        const out = Math.max(-32768, Math.min(32767, Math.round(s16 * this.audibleGain())));
        this.held.push(out);
        if (this.held.length > MAX_HELD) this.held.splice(0, this.held.length - MAX_HELD);
        this.peak = Math.max(this.peak, Math.abs(out));
        this.playedFrames++;
        if ((this.playedFrames & 255) === 0) {
            this.setState({ playedFrames: this.playedFrames, playing: this.peak > 0, levelDbfs: this.levelDbfs() });
        }
    }

    /** Drain captured mono PCM (the part's wav-out surface). */
    drainAudioOut(maxSamples = MAX_HELD): number[] {
        const n = Math.min(Math.max(0, Math.floor(maxSamples) || 0), this.held.length);
        return this.held.splice(0, n);
    }

    getAudioTapState(): { held: number; playedFrames: number; peak: number } {
        return { held: this.held.length, playedFrames: this.playedFrames, peak: this.peak };
    }

    // ── I2S microphone feed (wav-in tap) ──────────────────────────────────

    /** Feed mono 16-bit samples the microphone "hears" (wav-in surface). */
    feedAudioIn(samples: ArrayLike<number>): void {
        for (let i = 0; i < samples.length; i++) {
            const v = Math.max(-32768, Math.min(32767, Math.round(Number(samples[i]) || 0)));
            this.heard.push(v);
        }
        if (this.heard.length > MAX_HELD) this.heard.splice(0, this.heard.length - MAX_HELD);
    }

    /** Runner mic contract (openhw-inmp441 shape): stereo frames, sample in both slots. */
    onMicrophoneRequest(sampleCount: number, sampleRate: number): Int16Array | null {
        const n = Math.floor(Number(sampleCount) || 0);
        if (n <= 0) return new Int16Array(0);
        const rate = Math.max(1, Math.floor(Number(sampleRate) || 48000));
        const out = new Int16Array(n * 2);
        const tonePeak = 32767 * Math.pow(10, -12 / 20);
        const step = Math.min(this.toneHz, rate / 2) / rate;
        for (let i = 0; i < n; i++) {
            let s: number;
            if (this.toneHz > 0) {
                this.phase = (this.phase + step) % 1;
                s = Math.round(tonePeak * Math.sin(this.phase * 2 * Math.PI));
            } else {
                s = this.heard.length > 0 ? (this.heard.shift() as number) : 0;
            }
            out[2 * i] = s;
            out[2 * i + 1] = s;
        }
        this.micFramesFed += n;
        this.setState({ micFramesFed: this.micFramesFed });
        return out;
    }

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'audio-in' && Array.isArray(event.samples)) {
            this.feedAudioIn(event.samples);
        } else if (event.type === 'tone' || event.type === 'set-tone') {
            this.toneHz = Math.max(0, Math.min(20000, Math.round(numericAttr(event.hz ?? event.value, 0))));
            this.syncState();
        } else if (event.type === 'input' && typeof event.value === 'string') {
            const m = /set:tone-hz=(-?[\d.]+)/.exec(event.value);
            if (m) {
                this.toneHz = Math.max(0, Math.min(20000, Math.round(Number(m[1]))));
                this.syncState();
            }
        } else if (event.type === 'SET_ATTR') {
            const key = String(event.key || '');
            if (key === 'toneHz' || key === 'tone-hz') {
                this.toneHz = Math.max(0, Math.min(20000, Math.round(parseFloat(event.value ?? event.val ?? '0') || 0)));
                this.syncState();
            }
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            playing: this.peak > 0,
            levelDbfs: this.levelDbfs(),
            volumeDb: this.volumeHalfDb() / 2,
            muted: this.muted(),
            amplifier: this.amplifierOn(),
            toneHz: this.toneHz,
            playedFrames: this.playedFrames,
            micFramesFed: this.micFramesFed,
            tapHeld: this.held.length,
        });
        const pk = this.peak;
        if (pk > 0) this.peak = 0; // peak of the last telemetry window
    }

    uiState() {
        return {
            f: { levelDbfs: this.levelDbfs(), volumeDb: this.volumeHalfDb() / 2 },
            i: { playing: this.peak > 0 ? 1 : 0, muted: this.muted() ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('es8311-wiring', `⚠️ [ES8311 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire I2C (SCL 3, SDA 56 on ESP-Mosaico, addr 0x19), I2S DSDIN/ASDOUT, PA 45, power.');
        return null;
    }
}
