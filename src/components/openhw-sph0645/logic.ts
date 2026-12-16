import { BaseComponent } from '../BaseComponent';

export class Logic extends BaseComponent {
    private currentSample: number = 0;
    private bitsShifted: number = 0;
    private bpf: number = 32; // Default 32-bit slot for I2S Microphones
    private lastSck: boolean = false;
    private lastWs: boolean = false;

    private micFrameIdx = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.driveDout(0);
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.currentSample = 0;
        this.bitsShifted = 0;
        this.bpf = 32;
        this.lastSck = false;
        this.lastWs = false;
        this.micFrameIdx = 0;
        this.driveDout(0);
    }

    /**
     * Hardware I2S RX feed (component-registry contract): same
     * deterministic engine-canonical pattern and live-buffer precedence
     * as INMP441 (see openhw-inmp441/logic.ts onMicrophoneRequest) —
     * [0x1234,-2345],[0x5678,0x1111],[-30000,30000],[-1,1] repeating,
     * absolute-counter indexed so whole-period chunk drops keep phase.
     */
    onMicrophoneRequest(sampleCount: number, _sampleRate: number): Int16Array | null {
        const n = Math.floor(Number(sampleCount) || 0);
        if (n <= 0) return new Int16Array(0);
        const out = new Int16Array(n * 2);
        const buf: Float32Array | null = this.state.micBuffer;
        if (buf && buf.length > 0) {
            let idx = Number(this.state.bufferIndex || 0);
            for (let i = 0; i < n; i++) {
                if (idx >= buf.length) idx = 0;
                const v = Math.max(-1, Math.min(1, Number(buf[idx]) || 0));
                const s = Math.round(v * 32767);
                out[2 * i] = s;
                out[2 * i + 1] = s;
                this.state.peakAmplitude = Math.max(Number(this.state.peakAmplitude || 0), Math.abs(v));
                idx++;
            }
            this.state.bufferIndex = idx;
        } else {
            const pat: Array<[number, number]> = [[0x1234, -2345], [0x5678, 0x1111], [-30000, 30000], [-1, 1]];
            for (let i = 0; i < n; i++) {
                const [l, r] = pat[(this.micFrameIdx + i) % 4];
                out[2 * i] = l;
                out[2 * i + 1] = r;
            }
            this.state.peakAmplitude = 30000 / 32768;
        }
        this.micFrameIdx += n;
        this.state.micFramesFed = Number(this.state.micFramesFed || 0) + n;
        return out;
    }

    /** Drive DOUT locally + into the engine input latch (INMP441 pattern):
     * setPinVoltage alone only reaches the guest via the runner's tick-rate
     * INPUT-half poll, which misses per-bit changes at I2S clock rates. */
    private driveDout(voltage: number) {
        this.setPinVoltage('DOUT', voltage);
        const isHigh = voltage > 1.8;
        let boardPin: string | null = null;
        try {
            const netOf = (this as any)._boardNetOf;
            if (typeof netOf === 'function') boardPin = netOf('DOUT');
        } catch { /* ignore */ }
        if (boardPin && typeof (this as any)._driveBoardPin === 'function') {
            (this as any)._driveBoardPin(boardPin, isHigh);
        }
        (this as any)._simUpdatePhysics?.();
    }

    onCustomTelemetry() {
        this.setCustomTelemetry({
            liveMicEnabled: this.state.liveMicEnabled ? "Yes" : "No",
            peakAmplitude: Number(this.state.peakAmplitude || 0).toFixed(3),
            micFramesFed: String(Number(this.state.micFramesFed || 0))
        });
    }

    override onPinStateChange(pinId: string, isHigh: boolean, cycles: number): void {
        const pin = pinId.toUpperCase();
        
        if (pin === 'LRCL') {
            if (this.lastWs !== isHigh) {
                // Next word
                this.lastWs = isHigh;
                this.bitsShifted = 0;
                
                // Fetch next sample from micBuffer
                const buf: Float32Array | null = this.state.micBuffer;
                let idx = Number(this.state.bufferIndex || 0);
                
                if (buf && buf.length > 0) {
                    if (idx >= buf.length) idx = 0;
                    
                    // The sample is float -1.0 to 1.0. Convert to 24-bit signed int
                    const floatSample = buf[idx];
                    this.currentSample = Math.floor(floatSample * 8388607); 
                    
                    this.state.bufferIndex = idx + 1;
                    this.state.peakAmplitude = Math.max(Number(this.state.peakAmplitude || 0), Math.abs(floatSample));
                } else {
                    // Fallback simulated sine wave if no real mic data is available
                    const time = performance.now() / 1000;
                    const fallbackSample = Math.sin(time * 440 * 2 * Math.PI) * 0.5; // 440Hz sine
                    this.currentSample = Math.floor(fallbackSample * 8388607);
                }
            }
        }
        
        if (pin === 'BCLK') {
            const falling = this.lastSck && !isHigh;
            this.lastSck = isHigh;
            
            // I2S changes data on falling edge of SCK so receiver can sample on rising edge
            if (falling) {
                if (this.bitsShifted === 0) {
                    // No SCK delay for SPH0645! (Left Justified or typical I2S variant depending on SEL)
                    // We'll simulate standard behavior where data starts immediately or on first clock
                    const bit = (this.currentSample & (1 << (23 - this.bitsShifted))) !== 0 ? 1 : 0;
                    this.driveDout(bit ? 3.3 : 0);
                    this.bitsShifted++;
                } else if (this.bitsShifted < 24) { // 24 bit data
                    const bit = (this.currentSample & (1 << (23 - this.bitsShifted))) !== 0 ? 1 : 0;
                    this.driveDout(bit ? 3.3 : 0);
                    this.bitsShifted++;
                } else {
                    // Pad with 0
                    this.driveDout(0);
                    this.bitsShifted++;
                }
            }
        }
    }

    override onEvent(event: any): void {
        if (event && event.type === 'mic_data' && Array.isArray(event.data)) {
            this.state.micBuffer = event.data;
            this.state.bufferIndex = 0;
            this.state.liveMicEnabled = true;
        } else if (event && event.type === 'mic_error') {
            this.state.liveMicEnabled = false;
        }
    }

    // 12.4 v2: numeric UI state for SAB slot {f0: peakAmplitude} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {peakAmplitude: Number(s.peakAmplitude ?? 0)},
            i: {},
        };
    }
    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}
