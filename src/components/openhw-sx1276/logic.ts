import { SPIProtocol } from '../../protocol-handlers/spi-device';
import { RadioEnvironment } from '../../protocol-handlers/radio-environment';
import type { RadioNode, RadioPacket } from '../../protocol-handlers/radio-environment';
import { disconnectedPins, issue } from '../bridge-drive';

// SX1276 LoRa transceiver module (Semtech SX1276 datasheet register map).
// SPI framing: address byte bit7 = 1 → write, 0 → read; 7-bit register
// address; address auto-increments after each data byte (except RegFifo).
//   0x42 RegVersion → 0x12 (read-only)
//   0x06..0x08 RegFrfMsb/Mid/Lsb: F_RF = Frf * FXOSC / 2^19, FXOSC = 32 MHz
//        (0xD90000 → 868 MHz exactly; POR 0x6C8000 → 434 MHz)
//   0x01 RegOpMode: bit7 LongRangeMode (changeable only in Sleep, datasheet
//        §7.2.1), bits2-0 mode (000 Sleep 001 Standby 011 Tx 101 RxCont
//        110 RxSingle)
//   0x40/0x41 RegDioMapping1/2 (DIO0 = RxDone/TxDone/ValidHeader/CadDone)
//   0x12 RegIrqFlags: bit6 RxDone, bit4 ValidHeader, bit3 TxDone —
//        write-1-to-clear (datasheet §6.3)
//   0x00 RegFifo with 0x0D RegFifoAddrPtr, 0x0E RegFifoTxBaseAddr (POR 0x80),
//        0x0F RegFifoRxBaseAddr, 0x10 RegFifoRxCurrentAddr, 0x13 RegRxNbBytes,
//        0x22 RegPayloadLength
// LoRa modem path: entering Tx mode air-transmits PayloadLength FIFO bytes
// from the TX base address through RadioEnvironment (frequency/bandwidth
// from Frf/ModemConfig1) and raises TxDone; a matching packet arriving in
// Rx mode lands in the FIFO at the RX base address with RxDone raised.

export const SX1276_FXOSC_HZ = 32_000_000;

const REG_FIFO = 0x00;
const REG_OP_MODE = 0x01;
const REG_FRF_MSB = 0x06;
const REG_FRF_MID = 0x07;
const REG_FRF_LSB = 0x08;
const REG_PA_CONFIG = 0x09;
const REG_FIFO_ADDR_PTR = 0x0d;
const REG_FIFO_TX_BASE = 0x0e;
const REG_FIFO_RX_BASE = 0x0f;
const REG_FIFO_RX_CURRENT = 0x10;
const REG_IRQ_FLAGS_MASK = 0x11;
const REG_IRQ_FLAGS = 0x12;
const REG_RX_NB_BYTES = 0x13;
const REG_MODEM_CONFIG_1 = 0x1d;
const REG_MODEM_CONFIG_2 = 0x1e;
const REG_PAYLOAD_LENGTH = 0x22;
const REG_MODEM_CONFIG_3 = 0x26;
const REG_DIO_MAPPING_1 = 0x40;
const REG_DIO_MAPPING_2 = 0x41;
const REG_VERSION = 0x42;

const IRQ_RX_TIMEOUT = 0x80;
const IRQ_RX_DONE = 0x40;
const IRQ_PAYLOAD_CRC_ERROR = 0x20;
const IRQ_VALID_HEADER = 0x10;
const IRQ_TX_DONE = 0x08;
const IRQ_CAD_DONE = 0x04;

const MODE_SLEEP = 0;
const MODE_STANDBY = 1;
const MODE_TX = 3;
const MODE_RX_CONTINUOUS = 5;
const MODE_RX_SINGLE = 6;

const BW_TABLE_HZ = [7800, 10400, 15600, 20800, 31250, 41700, 62500, 125000, 250000, 500000];

export function frfToHz(frf: number): number {
    return Math.round((frf * SX1276_FXOSC_HZ) / 524288);
}

export function hzToFrf(hz: number): number {
    return Math.round((hz * 524288) / SX1276_FXOSC_HZ);
}

export class SX1276Logic extends SPIProtocol implements RadioNode {
    // RadioNode airwaves identity (kept in sync with Frf/ModemConfig1).
    frequencyHz = 0;
    bandwidthHz = 125000;
    modulation = 'LoRa';
    magicInterop = false;

    private fifo = new Uint8Array(256);
    private regs = new Uint8Array(0x80);
    private fifoPtr = 0;
    private txPackets = 0;
    private rxPackets = 0;
    private lastTx: number[] = [];

    // SPI streaming state (byte 0 = address/RW, then auto-increment data).
    private spiAddr = 0;
    private spiWrite = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.resetRegisters();
        RadioEnvironment.register(this);
    }

    onDestroy() {
        RadioEnvironment.unregister(this);
    }

    // Phase 3 v1: power-on reset & destroy.
    reset(): void {
        super.reset();
        this.spiAddr = 0;
        this.spiWrite = false;
        this.clearMISOQueue();
        this.resetRegisters();
    }

    destroy(): void {
        this.onDestroy();
        super.destroy();
    }

    private resetRegisters(): void {
        this.regs.fill(0);
        this.fifo.fill(0);
        this.fifoPtr = 0;
        // POR values (SX1276 datasheet §7.2 register map).
        this.regs[REG_OP_MODE] = 0x01; // Standby, FSK
        this.regs[REG_FRF_MSB] = 0x6c;
        this.regs[REG_FRF_MID] = 0x80;
        this.regs[REG_FRF_LSB] = 0x00; // 434 MHz
        this.regs[REG_PA_CONFIG] = 0x4f;
        this.regs[REG_FIFO_TX_BASE] = 0x80;
        this.regs[REG_FIFO_RX_BASE] = 0x00;
        this.regs[REG_MODEM_CONFIG_1] = 0x72; // BW125, CR4/5, explicit header
        this.regs[REG_MODEM_CONFIG_2] = 0x70; // SF7
        this.regs[REG_MODEM_CONFIG_3] = 0x04;
        this.regs[REG_PAYLOAD_LENGTH] = 0x0f;
        this.regs[REG_VERSION] = 0x12;
        this.txPackets = 0;
        this.rxPackets = 0;
        this.lastTx = [];
        this.syncRadioParams();
        this.refreshState();
    }

    private frf(): number {
        return (this.regs[REG_FRF_MSB] << 16) | (this.regs[REG_FRF_MID] << 8) | this.regs[REG_FRF_LSB];
    }

    private syncRadioParams(): void {
        this.frequencyHz = frfToHz(this.frf());
        const bwCode = (this.regs[REG_MODEM_CONFIG_1] >> 4) & 0x0f;
        this.bandwidthHz = BW_TABLE_HZ[Math.min(bwCode, BW_TABLE_HZ.length - 1)];
    }

    private refreshState(): void {
        this.setState({
            opMode: this.regs[REG_OP_MODE],
            frequencyHz: this.frequencyHz,
            bandwidthHz: this.bandwidthHz,
            dioMapping1: this.regs[REG_DIO_MAPPING_1],
            dioMapping2: this.regs[REG_DIO_MAPPING_2],
            irqFlags: this.regs[REG_IRQ_FLAGS],
            payloadLength: this.regs[REG_PAYLOAD_LENGTH],
            fifoPtr: this.fifoPtr,
            fifoTxBaseAddr: this.regs[REG_FIFO_TX_BASE],
            fifoRxBaseAddr: this.regs[REG_FIFO_RX_BASE],
            fifoRxCurrentAddr: this.regs[REG_FIFO_RX_CURRENT],
            rxNbBytes: this.regs[REG_RX_NB_BYTES],
            txPackets: this.txPackets,
            rxPackets: this.rxPackets,
            lastTxHex: this.lastTx.map((b) => b.toString(16).padStart(2, '0')).join(''),
        });
    }

    // ── SPI byte streaming ────────────────────────────────────────────────

    getCSPinName(): string { return 'NSS'; }

    private readReg(addr: number): number {
        if (addr === REG_FIFO) {
            const v = this.fifo[this.fifoPtr];
            this.fifoPtr = (this.fifoPtr + 1) & 0xff;
            this.regs[REG_FIFO_ADDR_PTR] = this.fifoPtr;
            return v;
        }
        return this.regs[addr & 0x7f];
    }

    private raiseIrq(mask: number): void {
        this.regs[REG_IRQ_FLAGS] |= mask;
        this.updateDioPins();
    }

    private updateDioPins(): void {
        const irq = this.regs[REG_IRQ_FLAGS];
        const mask = this.regs[REG_IRQ_FLAGS_MASK];
        const unmasked = (bit: number) => (irq & bit) !== 0 && (mask & bit) === 0;
        let dio0 = false;
        switch ((this.regs[REG_DIO_MAPPING_1] >> 6) & 0x03) {
            case 0: dio0 = unmasked(IRQ_RX_DONE); break;
            case 1: dio0 = unmasked(IRQ_TX_DONE); break;
            case 2: dio0 = unmasked(IRQ_VALID_HEADER); break;
            default: dio0 = unmasked(IRQ_CAD_DONE); break;
        }
        try { this.setPinVoltage('DIO0', dio0 ? 3.3 : 0); } catch { /* pin mirror never breaks sim */ }
    }

    private writeReg(addr: number, value: number): void {
        const v = value & 0xff;
        switch (addr) {
            case REG_VERSION:
                return; // read-only silicon ID
            case REG_FIFO:
                this.fifo[this.fifoPtr] = v;
                this.fifoPtr = (this.fifoPtr + 1) & 0xff;
                this.regs[REG_FIFO_ADDR_PTR] = this.fifoPtr;
                return;
            case REG_FIFO_ADDR_PTR:
                this.fifoPtr = v;
                this.regs[addr] = v;
                return;
            case REG_IRQ_FLAGS:
                // Write-1-to-clear (datasheet §6.3).
                this.regs[REG_IRQ_FLAGS] &= ~v;
                this.updateDioPins();
                return;
            case REG_OP_MODE: {
                const cur = this.regs[REG_OP_MODE];
                const curMode = cur & 0x07;
                let next = v;
                // LongRangeMode can only change while in Sleep (datasheet
                // §7.2.1): keep the current bit7 unless currently asleep.
                if (((v >> 7) & 1) !== ((cur >> 7) & 1) && curMode !== MODE_SLEEP) {
                    next = (cur & 0x80) | (v & 0x7f);
                }
                this.regs[REG_OP_MODE] = next;
                const mode = next & 0x07;
                if ((next & 0x80) !== 0 && mode === MODE_TX && curMode !== MODE_TX) {
                    this.transmitPacket();
                }
                return;
            }
            default:
                this.regs[addr] = v;
                if (addr >= REG_FRF_MSB && addr <= REG_FRF_LSB) this.syncRadioParams();
                if (addr === REG_MODEM_CONFIG_1) this.syncRadioParams();
                return;
        }
    }

    private transmitPacket(): void {
        const len = this.regs[REG_PAYLOAD_LENGTH];
        const base = this.regs[REG_FIFO_TX_BASE];
        const payload = new Uint8Array(len);
        for (let i = 0; i < len; i++) payload[i] = this.fifo[(base + i) & 0xff];
        this.lastTx = Array.from(payload);
        this.txPackets++;
        try {
            RadioEnvironment.transmit({
                senderId: this.id,
                frequencyHz: this.frequencyHz,
                bandwidthHz: this.bandwidthHz,
                modulation: this.modulation,
                txPowerDbm: 14,
                payload,
            });
        } catch { /* airwaves never break the register file */ }
        this.raiseIrq(IRQ_TX_DONE);
        this.refreshState();
    }

    override onSPIByteExchange(byte: number, index: number): number {
        const b = byte & 0xff;
        if (index === 0) {
            this.spiWrite = (b & 0x80) !== 0;
            this.spiAddr = b & 0x7f;
            return 0x00;
        }
        if (this.spiWrite) {
            this.writeReg(this.spiAddr, b);
            if (this.spiAddr !== REG_FIFO) this.spiAddr = (this.spiAddr + 1) & 0x7f;
            this.refreshState();
            return 0x00;
        }
        const v = this.readReg(this.spiAddr);
        if (this.spiAddr !== REG_FIFO) this.spiAddr = (this.spiAddr + 1) & 0x7f;
        this.refreshState();
        return v;
    }

    // Register-map convenience for unit tests / runners that batch by frame.
    onSPIRegisterWrite(reg: number, data: number[]): void {
        for (let i = 0; i < data.length; i++) {
            this.writeReg(reg + i, data[i]);
            if ((reg + i) === REG_FIFO) break;
        }
        this.refreshState();
    }

    onSPIRegisterRead(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.readReg(reg + i));
        this.refreshState();
        return out;
    }

    // ── Airwaves ──────────────────────────────────────────────────────────

    onRadioPacketReceived(packet: RadioPacket, _isJammed: boolean): void {
        const op = this.regs[REG_OP_MODE];
        const mode = op & 0x07;
        if ((op & 0x80) === 0 || (mode !== MODE_RX_CONTINUOUS && mode !== MODE_RX_SINGLE)) return;
        if (packet.payload.length > 255) return;
        const base = this.regs[REG_FIFO_RX_BASE];
        for (let i = 0; i < packet.payload.length; i++) {
            this.fifo[(base + i) & 0xff] = packet.payload[i];
        }
        this.regs[REG_FIFO_RX_CURRENT] = base;
        this.regs[REG_RX_NB_BYTES] = packet.payload.length;
        this.rxPackets++;
        if (mode === MODE_RX_SINGLE) {
            // Single RX falls back to Standby after reception (datasheet §7.2.3).
            this.regs[REG_OP_MODE] = (op & 0x80) | MODE_STANDBY;
        }
        this.raiseIrq(IRQ_RX_DONE);
        this.refreshState();
    }

    override onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number): void {
        super.onPinStateChange(pinId, isHigh, cpuCycles);
        if (pinId === 'NRST' && !isHigh) {
            this.resetRegisters();
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            version: `0x${this.regs[REG_VERSION].toString(16).padStart(2, '0')}`,
            opMode: `0x${this.regs[REG_OP_MODE].toString(16).padStart(2, '0')}`,
            frequencyHz: this.frequencyHz,
            irqFlags: `0x${this.regs[REG_IRQ_FLAGS].toString(16).padStart(2, '0')}`,
            txPackets: this.txPackets,
            rxPackets: this.rxPackets,
            lastTxHex: this.lastTx.map((b) => b.toString(16).padStart(2, '0')).join(''),
        });
    }

    uiState() {
        return {
            f: { frequencyHz: this.frequencyHz },
            i: { enabled: (this.regs[REG_OP_MODE] & 0x80) !== 0 ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'NSS', 'MOSI', 'SCK']);
        if (missing.length) return issue('sx1276-wiring', `⚠️ [SX1276 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire VCC, GND, NSS, MOSI and SCK to the board SPI pins.');
        return null;
    }
}
