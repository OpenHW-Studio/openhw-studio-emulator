import { I2SProtocol } from "../../protocol-handlers/i2s-device";
import type { AudioSink } from "../../core/extensions";

export class Logic extends I2SProtocol {
    private audioSink: AudioSink | null = null;
    private readonly _pcm1 = new Int16Array(1);

    constructor(id: string, manifest: any) {
        super(id, manifest);
    }

    setAudioSink(sink: AudioSink | null): void {
        this.audioSink = sink;
    }

    override destroy(): void {
        this.audioSink = null;
        super.destroy();
    }

    onCustomTelemetry() {
        this.setCustomTelemetry({
            bitsPerFrame: this.state.i2sBitsPerFrame || 16
        });
    }

    override onI2SFrame(channel: 0 | 1, sample: number, bitsPerFrame: number): void {
        super.onI2SFrame(channel, sample, bitsPerFrame);
        
        // Also drive the analog pins for visual/voltage logic
        const voltage = (sample / 2147483648) * 1.65 + 1.65; // centered at 1.65V (half of 3.3V)
        if (channel === 0) {
            this.setPinVoltage('OUTL', voltage);
        } else {
            this.setPinVoltage('OUTR', voltage);
        }
        if (this.audioSink) {
            this._pcm1[0] = Math.max(-32768, Math.min(32767, Math.round((sample / 2147483648) * 32767)));
            try { this.audioSink.push(this._pcm1, Number(this.state.sampleRate || 44100)); } catch { /* never break sim */ }
        }
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: playing} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {playing: (s.playing ? 1 : 0)},
        };
    }
    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}
