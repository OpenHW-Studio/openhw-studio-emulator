import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// mosaico_interact — ESP-Mosaico plug-in interaction module, modelled
// after the esp-emulator example part at bus level:
//   * Identity EEPROM (24C02) on I2C: 0x50 left slot (0x51 right slot
//     via attrs.address). 134-byte image naming board type 0x16
//     ("Mosaico Interact") with the three Modbus-CRC16 checksums the
//     BSP module manager verifies (descriptor @34h, manufacturing
//     @3Eh, parameter @84h). Blank EEPROM bytes read FFh. A write's
//     first byte is the memory address; reads continue from it.
//     {type:'set-type', boardType} (or upstream "set:type=7") renames
//     the module — 7 is the camera module, whose SCCB twin on the same
//     slot pins is openhw-sc101iot.
//   * Two keys KEY_L/KEY_R: a held key pulls its pad low (driven high
//     when released, like the upstream part drives the pad).
//   * PIR motion output: high while motion is reported.
//   * LDR light sensor: pin voltage = light% of 3.3 V (ADC pad).
// Not modelled (upstream boundary): the six WS2812 LEDs and the IR
// transmitter of the physical module.

const IMAGE_LEN = 0x86;
const DESC_CRC = 0x34;
const MFG = 0x36;
const MFG_CRC = 0x3e;
const PARAM = 0x40;
const PARAM_CRC = 0x84;
const BOARD_TYPE_AT = 0x03;
const BOARD_TYPE_INTERACT = 0x16;

/** CRC-16 Modbus (reflected poly A001h, init FFFFh) — module-manager checksum. */
function crc16(data: ArrayLike<number>): number {
    let crc = 0xffff;
    for (let i = 0; i < data.length; i++) {
        crc ^= data[i] & 0xff;
        for (let b = 0; b < 8; b++) crc = (crc & 1) !== 0 ? (crc >> 1) ^ 0xa001 : crc >> 1;
    }
    return crc & 0xffff;
}

function identityImage(boardType: number): Uint8Array {
    const rom = new Uint8Array(256).fill(0xff);
    const img = rom.subarray(0, IMAGE_LEN);
    img.fill(0);
    img[0] = 0x45; img[1] = 0x53; img[2] = 0x50; // "ESP"
    img[BOARD_TYPE_AT] = boardType & 0xff;
    img[0x04] = 1; img[0x05] = 0; // board id 1 LE16
    img[0x06] = 0x00; img[0x07] = 0x01; // HW version 0100h LE16
    img[0x10] = 1; img[0x11] = 0; img[0x12] = 0; img[0x13] = 0; // serial 1 LE32
    const name = boardType === BOARD_TYPE_INTERACT ? 'Mosaico Interact' : 'Mosaico Module';
    for (let i = 0; i < name.length; i++) img[0x14 + i] = name.charCodeAt(i);
    for (const [from, at] of [[0, DESC_CRC], [MFG, MFG_CRC], [PARAM, PARAM_CRC]] as Array<[number, number]>) {
        const crc = crc16(img.subarray(from, at));
        img[at] = crc & 0xff;
        img[at + 1] = (crc >> 8) & 0xff;
    }
    return rom;
}

export class MosaicoInteractLogic extends I2CProtocol {
    private rom: Uint8Array;
    private keyL = false;
    private keyR = false;
    private motion = false;
    private lightPct: number;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.lightPct = Math.max(0, Math.min(100, numericAttr(manifest?.attrs?.light, 50)));
        const t = Math.round(numericAttr(manifest?.attrs?.moduleType, BOARD_TYPE_INTERACT));
        this.rom = identityImage(t >= 1 && t <= 255 ? t : BOARD_TYPE_INTERACT);
        this.state = {
            ...this.state,
            keyL: false, keyR: false, motion: false,
            light: this.lightPct, type: this.rom[BOARD_TYPE_AT],
        };
        this.applyLevels();
    }

    override getI2CAddress(): number {
        return numericAttr(this.manifest?.attrs?.address, 0x50) & 0x7f;
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        for (let i = 0; i < data.length; i++) this.rom[(reg + i) & 0xff] = data[i] & 0xff;
        this.setState({ type: this.rom[BOARD_TYPE_AT] });
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.rom[(reg + i) & 0xff]);
        return out;
    }

    /** Drive key/motion/light pads (model-local + board pins when resolvable). */
    private drivePad(pin: string, high: boolean): void {
        try { this.setPinVoltage(pin, high ? 3.3 : 0); } catch { /* ignore */ }
        try {
            const boardPin = (this as any)._boardNetOf?.(pin) ?? null;
            if (boardPin && typeof (this as any)._driveBoardPin === 'function') {
                (this as any)._driveBoardPin(boardPin, high);
            }
        } catch { /* board drive is best-effort */ }
    }

    private applyLevels(): void {
        this.drivePad('KEY_L', !this.keyL);
        this.drivePad('KEY_R', !this.keyR);
        this.drivePad('PIR', this.motion);
        try { this.setPinVoltage('LDR', (this.lightPct / 100) * 3.3); } catch { /* ignore */ }
    }

    private syncState(): void {
        this.setState({
            keyL: this.keyL, keyR: this.keyR, motion: this.motion,
            light: this.lightPct, type: this.rom[BOARD_TYPE_AT],
        });
        this.applyLevels();
    }

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'input' && typeof event.value === 'string') {
            const v = event.value.trim();
            if (v === 'press:l') this.keyL = true;
            else if (v === 'release:l') this.keyL = false;
            else if (v === 'press:r') this.keyR = true;
            else if (v === 'release:r') this.keyR = false;
            else if (v === 'motion:on') this.motion = true;
            else if (v === 'motion:off') this.motion = false;
            else {
                const lm = /^set:light=(-?[\d.]+)$/.exec(v);
                const tm = /^set:type=(-?[\d.]+)$/.exec(v);
                if (lm) this.lightPct = Math.max(0, Math.min(100, Math.round(Number(lm[1]))));
                else if (tm) {
                    const t = Math.round(Number(tm[1]));
                    if (t >= 1 && t <= 255) this.rom = identityImage(t);
                }
            }
            this.syncState();
            return;
        }
        switch (event.type) {
            case 'key':
                if (event.key === 'l' || event.key === 'L') this.keyL = !!event.pressed;
                else if (event.key === 'r' || event.key === 'R') this.keyR = !!event.pressed;
                break;
            case 'press':
                if (event.key === 'l' || event.key === 'L') this.keyL = true;
                else if (event.key === 'r' || event.key === 'R') this.keyR = true;
                break;
            case 'release':
                if (event.key === 'l' || event.key === 'L') this.keyL = false;
                else if (event.key === 'r' || event.key === 'R') this.keyR = false;
                break;
            case 'motion':
                this.motion = event.on !== undefined ? !!event.on : true;
                break;
            case 'light':
                this.lightPct = Math.max(0, Math.min(100, Math.round(numericAttr(event.percent ?? event.value, this.lightPct))));
                break;
            case 'set-type': case 'set_type': {
                const t = Math.round(numericAttr(event.boardType ?? event.value ?? event.type2, 0));
                if (t >= 1 && t <= 255) this.rom = identityImage(t);
                break;
            }
            case 'SET_ATTR': {
                const key = String(event.key || '');
                const val = parseFloat(event.value ?? event.val ?? 'NaN');
                if (key === 'light') this.lightPct = Math.max(0, Math.min(100, Math.round(val || 0)));
                else if (key === 'moduleType' || key === 'type') {
                    const t = Math.round(val);
                    if (t >= 1 && t <= 255) this.rom = identityImage(t);
                } else if (key === 'keyL') this.keyL = !!val;
                else if (key === 'keyR') this.keyR = !!val;
                else if (key === 'motion') this.motion = !!val;
                break;
            }
            default:
                return;
        }
        this.syncState();
    }
    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            keyL: this.keyL, keyR: this.keyR, motion: this.motion,
            light: this.lightPct, type: this.rom[BOARD_TYPE_AT],
        });
    }

    uiState() {
        return {
            f: { light: this.lightPct },
            i: { keyL: this.keyL ? 1 : 0, keyR: this.keyR ? 1 : 0, motion: this.motion ? 1 : 0, type: this.rom[BOARD_TYPE_AT] },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('mosaico-interact-wiring', `⚠️ [MosaicoInteract ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire I2C (SCL 1, SDA 0 left slot on ESP-Mosaico, addr 0x50), keys/PIR/LDR, power.');
        return null;
    }
}
