import { SPIProtocol, RadioEnvironment, RadioNode, RadioPacket } from '../../protocol-handlers/index';
import { nrf24GlueLoader, Nrf24WasmCore } from './glue';

// nRF24L01+ Registers
const REG_CONFIG      = 0x00;
const REG_EN_AA       = 0x01;
const REG_EN_RXADDR   = 0x02;
const REG_SETUP_AW    = 0x03;
const REG_SETUP_RETR  = 0x04;
const REG_RF_CH       = 0x05;
const REG_RF_SETUP    = 0x06;
const REG_STATUS      = 0x07;
const REG_RX_PW_P0    = 0x11;
const REG_FIFO_STATUS = 0x17;

// Commands
const CMD_R_REGISTER    = 0x00; // + Register address
const CMD_W_REGISTER    = 0x20; // + Register address
const CMD_R_RX_PAYLOAD  = 0x61;
const CMD_W_TX_PAYLOAD  = 0xA0;
const CMD_FLUSH_TX      = 0xE1;
const CMD_FLUSH_RX      = 0xE2;
const CMD_REUSE_TX_PL   = 0xE3;
const CMD_NOP           = 0xFF;

export class NRF24L01Logic extends SPIProtocol implements RadioNode {
    // RadioNode Implementation
    frequencyHz: number = 2400000000;
    bandwidthHz: number = 1000000; // 1MHz or 2MHz based on RF_SETUP
    modulation: string = 'GFSK';
    magicInterop: boolean = false;

    // Internal State
    private rxQueue: Uint8Array[] = [];
    private txQueue: Uint8Array[] = [];
    private ceHigh: boolean = false;

    // SPI Transaction State
    private activeCommand: number | null = null;
    private activeReg: number = 0;
    private payloadBuffer: number[] = [];

    // WASM protocol core (dual-runtime: when loaded, the core owns
    // registers/FIFOs/SPI exchange and the JS below stays a reference
    // fallback — same contract as MAX30102. Airwaves always cross in JS
    // via RadioEnvironment, which is shared across WASM instances).
    private wasm: Nrf24WasmCore | null = null;
    private wasmLoadAttempted = false;

    constructor(id: string, manifest: any, attrs: any) {
        super(id, manifest);
        
        this.magicInterop = attrs?.magicInterop === 'true';
        
        // Setup initial default registers matching real hardware
        this.setRegister(REG_CONFIG, 0x08);
        this.setRegister(REG_EN_AA, 0x3F);
        this.setRegister(REG_EN_RXADDR, 0x03);
        this.setRegister(REG_SETUP_AW, 0x03);
        this.setRegister(REG_SETUP_RETR, 0x03);
        this.setRegister(REG_RF_CH, 0x02); // 2402 MHz
        this.setRegister(REG_RF_SETUP, 0x0E); // 2Mbps, 0dBm
        this.setRegister(REG_STATUS, 0x0E);
        this.setRegister(REG_RX_PW_P0, 0x00);
        this.setRegister(REG_FIFO_STATUS, 0x11);

        this.updateRadioParams();
        this.setState({ core: 'js' });
        
        // Register this node to the global airwaves
        RadioEnvironment.register(this);
    }

    /** Lazy WASM core load — called by the runner once, never in tick. */
    async ensureWasmLoaded(): Promise<boolean> {
        if (this.wasm) return true;
        if (this.wasmLoadAttempted) return false;
        this.wasmLoadAttempted = true;
        try {
            const core = await nrf24GlueLoader.load(this.manifest);
            if (core) {
                this.wasm = core as Nrf24WasmCore;
                this.syncFromWasm();
                this.setState({ core: 'wasm' });
                this.stateChanged = true;
                return true;
            }
        } catch { /* fall through to JS reference */ }
        return false;
    }

    /** Mirror the WASM state view into component state + IRQ pin. */
    private syncFromWasm(): void {
        try {
            const core = this.wasm;
            if (!core) return;
            const v = core.view();
            if (!v || v.length < 7) return;
            this.frequencyHz = Number(v[6]) || this.frequencyHz;
            this.bandwidthHz = Number(v[7]) || this.bandwidthHz;
            this.setState({
                statusReg: `0x${(v[0] & 0xff).toString(16).padStart(2, '0')}`,
                configReg: Number(v[1] & 0xff),
                rxQueueSize: Number(v[4]) || 0,
                txPending: v[2] === 1,
            });
            try { this.setPinVoltage('IRQ', v[5] === 1 ? 0.0 : 5.0); } catch { /* ignore */ }
            this.stateChanged = true;
        } catch { /* mirror never breaks sim */ }
    }

    /** Airwave-transmit the core's pending payload, if any. */
    private transmitFromWasm(): void {
        try {
            const core = this.wasm;
            if (!core) return;
            const payload = core.txPayload();
            if (!payload || payload.length === 0) return;
            RadioEnvironment.transmit({
                senderId: this.id,
                frequencyHz: this.frequencyHz,
                bandwidthHz: this.bandwidthHz,
                modulation: this.modulation,
                txPowerDbm: 0,
                payload: payload
            });
            core.txConsumed();
            this.syncFromWasm();
        } catch { /* transmit never breaks sim */ }
    }

    onDestroy() {
        RadioEnvironment.unregister(this);
    }

    // Phase 3 v1: power-on reset & destroy.
    reset(): void {
        super.reset();
        this.rxQueue = [];
        this.txQueue = [];
        this.ceHigh = false;
        this.activeCommand = null;
        this.activeReg = 0;
        this.payloadBuffer = [];
        this.clearMISOQueue();
        this.setRegister(REG_CONFIG, 0x08);
        this.setRegister(REG_EN_AA, 0x3F);
        this.setRegister(REG_EN_RXADDR, 0x03);
        this.setRegister(REG_SETUP_AW, 0x03);
        this.setRegister(REG_SETUP_RETR, 0x03);
        this.setRegister(REG_RF_CH, 0x02);
        this.setRegister(REG_RF_SETUP, 0x0E);
        this.setRegister(REG_STATUS, 0x0E);
        this.setRegister(REG_RX_PW_P0, 0x00);
        this.setRegister(REG_FIFO_STATUS, 0x11);
        this.updateRadioParams();
        this.setState({ core: this.wasm ? 'wasm' : 'js' });
    }

    destroy(): void {
        this.onDestroy();
        super.destroy();
    }

    private updateRadioParams() {
        const rfCh = this.getRegister(REG_RF_CH) & 0x7F;
        this.frequencyHz = 2400000000 + (rfCh * 1000000);
        
        const rfSetup = this.getRegister(REG_RF_SETUP);
        const dataRate = (rfSetup & 0x28) === 0x20 ? 250000 : ((rfSetup & 0x08) ? 2000000 : 1000000);
        this.bandwidthHz = dataRate > 1000000 ? 2000000 : 1000000;
    }

    // Frame chip-select is CSN (not CE): the SPIProtocol autodetect would
    // otherwise latch onto CE and never see transaction boundaries, so
    // W_TX_PAYLOAD would buffer but never queue for transmit.
    getCSPinName(): string { return 'CSN'; }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        // WASM path: the core owns framing/CS/CE; mirror + airwave I/O here.
        if (this.wasm) {
            try {
                if (pinId === 'CSN') {
                    this.wasm.cs(!isHigh);
                    // Payload latched at deassert with CE already high
                    // (mirrors the JS checkTx-on-deassert path).
                    if (isHigh) this.transmitFromWasm();
                }
                if (pinId === 'CE') {
                    this.ceHigh = isHigh;
                    this.wasm.ce(isHigh);
                    if (isHigh) this.transmitFromWasm();
                }
                this.syncFromWasm();
            } catch { /* ignore */ }
            return;
        }
        super.onPinStateChange(pinId, isHigh, cpuCycles);
        if (pinId === 'CE') {
            this.ceHigh = isHigh;
            if (isHigh) {
                this.checkTx();
            }
        }
    }

    private checkTx() {
        // If CE goes high and we have Tx payloads, transmit them!
        if (this.txQueue.length > 0) {
            const payload = this.txQueue.shift();
            if (payload) {
                // Transmit over the airwaves
                RadioEnvironment.transmit({
                    senderId: this.id,
                    frequencyHz: this.frequencyHz,
                    bandwidthHz: this.bandwidthHz,
                    modulation: this.modulation,
                    txPowerDbm: 0,
                    payload: payload
                });

                // Simulate immediate TX_DS (Data Sent) IRQ
                const status = this.getRegister(REG_STATUS);
                this.setRegister(REG_STATUS, status | 0x20); // TX_DS bit
                this.updateIRQ();
            }
        }
    }

    onRadioPacketReceived(packet: RadioPacket, isJammed: boolean): void {
        // WASM path: the core applies the PRX+CE gate and RX_DR itself.
        if (this.wasm) {
            try {
                this.wasm.radioRx(packet.payload);
                this.syncFromWasm();
            } catch { /* ignore */ }
            return;
        }
        if (isJammed) return; // Drop corrupted packets in strict mode

        // Check if we are in RX mode (CONFIG bit 0 = 1) and CE is HIGH
        const config = this.getRegister(REG_CONFIG);
        if ((config & 0x01) && this.ceHigh) {
            if (this.rxQueue.length < 3) { // 3-level FIFO
                this.rxQueue.push(packet.payload);
                
                // Set RX_DR (Data Ready) IRQ
                const status = this.getRegister(REG_STATUS);
                this.setRegister(REG_STATUS, status | 0x40);
                this.updateIRQ();
            }
        }
    }

    private updateIRQ() {
        const status = this.getRegister(REG_STATUS);
        const config = this.getRegister(REG_CONFIG);
        // Active LOW interrupt
        const irqActive = ((status & 0x40) && !(config & 0x40)) || // RX_DR
                          ((status & 0x20) && !(config & 0x20)) || // TX_DS
                          ((status & 0x10) && !(config & 0x10));   // MAX_RT

        this.setPinVoltage('IRQ', irqActive ? 0.0 : 5.0);
    }

    onCSAssert() {
        if (this.wasm) { try { this.wasm.cs(true); } catch { /* ignore */ } return; }
        this.activeCommand = null;
        this.payloadBuffer = [];
    }

    onSPIByteExchange(value: number, index: number): number {
        // WASM path: byte-level protocol engine in the core.
        if (this.wasm) {
            try { return this.wasm.spiByte(value); } catch { return 0xFF; }
        }
        // First byte is always the command, we reply with STATUS register
        if (index === 0) {
            this.activeCommand = value;
            this.activeReg = value & 0x1F;
            
            // Execute flush commands immediately
            if (this.activeCommand === CMD_FLUSH_TX) this.txQueue = [];
            if (this.activeCommand === CMD_FLUSH_RX) this.rxQueue = [];
            
            return this.getRegister(REG_STATUS);
        }

        // Subsequent bytes depend on the command
        if (this.activeCommand !== null) {
            const cmdMasked = this.activeCommand & 0xE0;
            
            if (cmdMasked === CMD_R_REGISTER) {
                // Multi-byte registers (like RX_ADDR_P0) are handled by getRegister chunking or simple return
                return this.getRegister(this.activeReg + (index - 1)) || 0; 
                // Note: Simplified logic. True nRF24 multi-byte read stays on same register address.
            }
            
            if (cmdMasked === CMD_W_REGISTER) {
                this.setRegister(this.activeReg, value);
                this.updateRadioParams();
                return 0x00;
            }

            if (this.activeCommand === CMD_W_TX_PAYLOAD) {
                this.payloadBuffer.push(value);
                return 0x00;
            }

            if (this.activeCommand === CMD_R_RX_PAYLOAD) {
                if (this.rxQueue.length > 0) {
                    const payload = this.rxQueue[0];
                    const out = payload[index - 1] !== undefined ? payload[index - 1] : 0x00;
                    // If we read the whole payload, pop it
                    if (index === payload.length) {
                        this.rxQueue.shift();
                    }
                    return out;
                }
                return 0x00;
            }
        }
        
        return 0x00;
    }

    onCSDeassert(meta: any) {
        // WASM path: the core latched the frame; airwave-transmit if armed.
        if (this.wasm) {
            try { this.wasm.cs(false); } catch { /* ignore */ }
            this.transmitFromWasm();
            this.syncFromWasm();
            return;
        }
        if (this.activeCommand === CMD_W_TX_PAYLOAD && this.payloadBuffer.length > 0) {
            this.txQueue.push(new Uint8Array(this.payloadBuffer));
            if (this.ceHigh) this.checkTx();
        }
        this.payloadBuffer = [];
        this.activeCommand = null;
    }

    onCustomTelemetry() {
        const cfg = this.wasm
            ? Number((this.state as any)?.configReg ?? 0x08)
            : this.getRegister(REG_CONFIG);
        const mode = (cfg & 0x01) ? 'RX' : 'TX';
        const pwr = (cfg & 0x02) ? 'ON' : 'OFF';

        this.setCustomTelemetry({
            core: this.wasm ? 'wasm' : 'js',
            power: pwr,
            mode: mode,
            frequency: `${this.frequencyHz / 1000000} MHz`,
            rxQueueSize: Number((this.state as any)?.rxQueueSize ?? this.rxQueue.length),
            txQueueSize: this.txQueue.length,
            statusReg: this.wasm
                ? String((this.state as any)?.statusReg ?? '0x0e')
                : `0x${this.getRegister(REG_STATUS).toString(16).padStart(2, '0')}`
        });
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: powered} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {powered: (s.powered ? 1 : 0)},
        };
    }
    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}
