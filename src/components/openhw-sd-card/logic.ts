import { createValidationIssue } from '../component-schema.js';
import { WasmComponent } from '../WasmComponent';
import { SpiBusFramer } from '../../protocol-handlers/index';
import { sdCardGlueLoader } from './glue';

// §12.4 WASM-heavy layout (same as ILI9341/SSD1306): `extends WasmComponent`
// DIRECTLY + an owned SpiBusFramer for pure CS bookkeeping. WASM owns
// COMPUTE (per-byte counters + activity decay); TS owns bus event decode
// (FAT/block device via littlefs.wasm + JS shim), state, validate, uiState.
// fallbackUpdate() = REQUIRED JS reference (defined further below).
//
// Why not `extends SPIProtocol`: same double-dispatch problem as the TFT
// (protocol base + WASM adapter owning the same onSPIByte). The SD card is
// full-duplex (MISO responses), so the framer's onByte return value carries
// the MISO byte — exactly ONE owner per exchange. See SpiBusFramer docs.

const LITTLEFS_MODULE_NAME = 'littlefs';
const SD_BLOCK_SIZE = 512;
const SD_DATA_TOKEN = 0xfe;

type LittleFsVolume = {
    mount: () => number;
    unmount: () => number;
    format: () => number;
    formatAndMount: () => number;
    writeFile: (path: string, data: Uint8Array) => boolean;
    destroy: () => void;
};

function toUint8Array(data: any, encoder: TextEncoder): Uint8Array {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (Array.isArray(data)) return new Uint8Array(data.map((v) => Number(v) & 0xff));
    return encoder.encode(String(data ?? ''));
}

async function tryLoadLittleFsModule(): Promise<any | null> {
    try {
        const modName = LITTLEFS_MODULE_NAME;
        return await import(/* @vite-ignore */ modName);
    } catch {
        return null;
    }
}

function createLittleFsVolume(
    littlefs: any,
    storage: Uint8Array,
    blockSize: number,
    blockCount: number
): LittleFsVolume | null {
    if (!littlefs || typeof littlefs.addFunction !== 'function' || typeof littlefs._new_lfs !== 'function' || typeof littlefs._new_lfs_config !== 'function') {
        return null;
    }
    if (typeof littlefs._lfs_mount !== 'function' || typeof littlefs._lfs_unmount !== 'function' || typeof littlefs._lfs_format !== 'function') {
        return null;
    }

    const tablePointers: number[] = [];
    const addFn = (fn: (...args: any[]) => number, signature: string) => {
        const ptr = Number(littlefs.addFunction(fn, signature));
        tablePointers.push(ptr);
        return ptr;
    };

    const read = addFn((cfg: number, block: number, off: number, buffer: number, size: number) => {
        void cfg;
        const start = block * blockSize + off;
        if (start < 0 || (start + size) > storage.length) return -5;
        littlefs.HEAPU8.set(storage.subarray(start, start + size), buffer);
        return 0;
    }, 'iiiiii');

    const prog = addFn((cfg: number, block: number, off: number, buffer: number, size: number) => {
        void cfg;
        const start = block * blockSize + off;
        if (start < 0 || (start + size) > storage.length) return -5;
        storage.set(littlefs.HEAPU8.subarray(buffer, buffer + size), start);
        return 0;
    }, 'iiiiii');

    const erase = addFn((cfg: number, block: number) => {
        void cfg;
        const start = block * blockSize;
        if (start < 0 || (start + blockSize) > storage.length) return -5;
        storage.fill(0xff, start, start + blockSize);
        return 0;
    }, 'iii');

    const sync = addFn((cfg: number) => {
        void cfg;
        return 0;
    }, 'ii');

    const config = Number(littlefs._new_lfs_config(read, prog, erase, sync, blockCount, blockSize));
    const lfs = Number(littlefs._new_lfs());
    if (!Number.isFinite(config) || !Number.isFinite(lfs) || config <= 0 || lfs <= 0) {
        return null;
    }

    const cwrapWrite = typeof littlefs.cwrap === 'function'
        ? littlefs.cwrap('lfs_write_file', null, ['number', 'string', 'number', 'number'])
        : null;

    const mount = () => Number(littlefs._lfs_mount(lfs, config) ?? -1);
    const unmount = () => Number(littlefs._lfs_unmount(lfs) ?? -1);
    const format = () => Number(littlefs._lfs_format(lfs, config) ?? -1);
    const formatAndMount = () => {
        const fr = format();
        if (fr < 0) return fr;
        return mount();
    };

    const writeFile = (path: string, data: Uint8Array) => {
        if (typeof cwrapWrite !== 'function' || typeof littlefs._malloc !== 'function' || typeof littlefs._free !== 'function') {
            return false;
        }

        let ptr = 0;
        try {
            const size = data.length;
            ptr = Number(littlefs._malloc(Math.max(size, 1)));
            if (!Number.isFinite(ptr) || ptr <= 0) return false;
            if (size > 0) {
                littlefs.HEAPU8.set(data, ptr);
            }
            cwrapWrite(lfs, path, ptr, size);
            return true;
        } catch {
            return false;
        } finally {
            if (ptr > 0) {
                try {
                    littlefs._free(ptr);
                } catch {
                    // ignore
                }
            }
        }
    };

    const destroy = () => {
        try {
            if (typeof littlefs._free === 'function') {
                littlefs._free(lfs);
                littlefs._free(config);
            }
        } catch {
            // ignore
        }

        if (typeof littlefs.removeFunction === 'function') {
            tablePointers.forEach((ptr) => {
                try {
                    littlefs.removeFunction(ptr);
                } catch {
                    // ignore
                }
            });
        }
    };

    return {
        mount,
        unmount,
        format,
        formatAndMount,
        writeFile,
        destroy,
    };
}

export class SDCardLogic extends WasmComponent {
    private powered = false;
    private csHigh = true;
    private mounted = true;
    private appCmdPending = false;
    private responseQueue: number[] = [];
    private commandFrame: number[] = [];
    private writeState: { blockIndex: number; stage: 'token' | 'payload' | 'crc1' | 'crc2'; data: number[] } | null = null;
    private bytesIn = 0;
    private bytesOut = 0;
    private lastActivityAt = 0;
    private lastActivityCycles = 0; // cycle-based (no Date.now in tick)

    private readonly textEncoder = new TextEncoder();
    private readonly textDecoder = new TextDecoder();
    private readonly blockSize = SD_BLOCK_SIZE;
    private readonly blockCount: number;
    private readonly storage: Uint8Array;

    private backendName = 'memory';
    private littleFsReady = false;
    private littleFsVolume: LittleFsVolume | null = null;
    private files = new Map<string, Uint8Array>();

    // Owned SPI framer (composition, NOT inheritance): pure CS-edge
    // bookkeeping. Runner bytes enter via onSPIByte() below — exactly once.
    // Full-duplex: the onByte handler returns the MISO byte synchronously.
    private spi = new SpiBusFramer('CS', true, {
        onByte: (byte, index) => this.sdByteExchange(byte, index),
        onAssert: () => {},
        onDeassert: () => {},
    });

    constructor(id: string, manifest: any) {
        super(id, manifest);
        // §12.4: attach the WASM loader; WasmComponent owns core/ready/load.
        this.setGlueLoader(sdCardGlueLoader as any);

        const capacityKbRaw = Number(manifest?.attrs?.capacityKB ?? 2048);
        const capacityKB = Number.isFinite(capacityKbRaw) && capacityKbRaw > 64
            ? Math.floor(capacityKbRaw)
            : 2048;

        this.blockCount = Math.max(64, Math.floor((capacityKB * 1024) / this.blockSize));
        this.storage = new Uint8Array(this.blockCount * this.blockSize);
        this.storage.fill(0xff);
        this.formatFatImage();
        this.mounted = String(manifest?.attrs?.mounted ?? 'true') !== 'false';

        this.writeShadowFile('/README.TXT', this.textEncoder.encode('OpenHW virtual SD card\n'));

        this.state = {
            ...this.state,
            mounted: this.mounted,
            powered: false,
            selected: false,
            activity: false,
            backend: this.backendName,
            fsReady: this.littleFsReady,
            fileCount: this.files.size,
            usedBytes: this.computeUsedBytes(),
            bytesIn: 0,
            bytesOut: 0,
            capacityKB,
            blockSize: this.blockSize,
            blockCount: this.blockCount,
            lastCommand: '--',
            lastPath: '--',
            lastOp: 'idle',
            lastReadPreview: '',
            spiRxBytes: 0,
            spiTxBytes: 0,
            csActive: false,
            lastFrame: [],
            lastResponse: [],
        };

        void this.initLittleFs();
    }

    // ── Runner entry points (SINGLE dispatch owner) ────────────────
    // The runner calls these; the framer only tracks CS edges.

    /** Every SPI clock byte exchange. Returns the MISO byte. */
    onSPIByte(data: number): number {
        const byte = data & 0xFF;
        this.state.spiRxBytes = (this.state.spiRxBytes || 0) + 1;
        this.stateChanged = true;
        // Framer routes to sdByteExchange() exactly once; its return value
        // IS the MISO byte (full-duplex — no queue owned anywhere else).
        const miso = this.spi.pushByte(byte);
        this.state.spiTxBytes = (this.state.spiTxBytes || 0) + 1;
        return miso & 0xFF;
    }

    /** CS/VCC/GND pin edges. CS routes to the framer; power stays local. */
    onPinStateChange(pinId: string, isHigh: boolean, cycles: number) {
        // WASM bus hooks stay OFF for the SD card (JS framing authoritative).
        super.onPinStateChange(pinId, isHigh, cycles);
        const pin = String(pinId || '').toUpperCase();
        if (pin === 'CS') {
            this.spi.pushPin('CS', isHigh);
            this.csHigh = isHigh;
            this.state.csActive = this.spi.csActive;
            this.state.selected = !this.csHigh;
            if (this.csHigh) {
                this.commandFrame = [];
                this.writeState = null;
            }
            this.stateChanged = true;
            return;
        }

        if (pin === 'VCC' || pin === 'GND') {
            this.refreshPowerState();
        }
    }

    private normalizePath(pathLike: string): string {
        const raw = String(pathLike || '').trim().replace(/\\/g, '/');
        if (!raw) return '/UNTITLED.TXT';
        return raw.startsWith('/') ? raw : `/${raw}`;
    }

    private computeUsedBytes(): number {
        let total = 0;
        this.files.forEach((v) => {
            total += v.length;
        });
        return total;
    }

    private updateFsCounters() {
        this.state.fileCount = this.files.size;
        this.state.usedBytes = this.computeUsedBytes();
        this.stateChanged = true;
    }

    private writeShadowFile(path: string, bytes: Uint8Array) {
        this.files.set(this.normalizePath(path), new Uint8Array(bytes));
        this.updateFsCounters();
    }

    private async initLittleFs() {
        const mod = await tryLoadLittleFsModule();
        const factory = mod?.default || mod;
        if (typeof factory !== 'function') {
            return;
        }

        try {
            const littlefs = await factory({});
            const volume = createLittleFsVolume(littlefs, this.storage, this.blockSize, this.blockCount);
            if (!volume) {
                return;
            }

            // NOTE: do NOT formatAndMount here — the card presents a
            // FAT12/16 image to SPI guests (Arduino SD lib mounts FAT;
            // formatting LittleFS over the same storage made the guest
            // parse BPB/root geometry from littlefs superblock bytes
            // (rootEntries=0 -> create-open always failed). The JS
            // shadow-file API stays memory-backed; mount is attempted
            // read-only and failures leave the memory backend active.
            let rc = -1;
            try { rc = typeof (volume as any).mount === 'function' ? (volume as any).mount() : -2; } catch { rc = -1; }
            if (rc < 0) {
                volume.destroy();
                return;
            }

            this.littleFsVolume = volume;
            this.backendName = 'littlefs-wasm';
            this.littleFsReady = true;

            this.files.forEach((data, path) => {
                volume.writeFile(path, data);
            });

            this.state.backend = this.backendName;
            this.state.fsReady = true;
            this.stateChanged = true;
        } catch {
            // Keep memory backend when wasm init fails.
        }
    }

    private refreshPowerState() {
        const nextPowered = this.getPinVoltage('VCC') > 2.0;
        if (nextPowered !== this.powered) {
            this.powered = nextPowered;
            this.state.powered = this.powered;
            this.stateChanged = true;
        }
    }

    private resetSpiTransactionState() {
        this.appCmdPending = false;
        this.responseQueue = [];
        this.commandFrame = [];
        this.writeState = null;
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.powered = false;
        this.csHigh = true;
        this.mounted = String(this.manifest?.attrs?.mounted ?? 'true') !== 'false';
        this.resetSpiTransactionState();
        this.bytesIn = 0;
        this.bytesOut = 0;
        this.lastActivityAt = 0;
        this.lastActivityCycles = 0;
        this.storage.fill(0xff);
        this.formatFatImage();
        this.files.clear();
        this.writeShadowFile('/README.TXT', this.textEncoder.encode('OpenHW virtual SD card\n'));
        this.state = {
            ...this.state,
            mounted: this.mounted,
            powered: false,
            selected: false,
            activity: false,
            backend: this.backendName,
            fsReady: this.littleFsReady,
            fileCount: this.files.size,
            usedBytes: this.computeUsedBytes(),
            bytesIn: 0,
            bytesOut: 0,
            lastCommand: '--',
            lastPath: '--',
            lastOp: 'idle',
            lastReadPreview: '',
            spiRxBytes: 0,
            spiTxBytes: 0,
        };
    }

    private setMounted(nextMounted: boolean) {
        if (this.mounted === nextMounted) return;
        this.mounted = nextMounted;
        this.state.mounted = nextMounted;
        if (!nextMounted) {
            this.resetSpiTransactionState();
        }
        this.stateChanged = true;
    }

    private queueResponse(bytes: number[]) {
        this.responseQueue.push(...bytes.map((v) => v & 0xff));
        this.stateChanged = true;
    }

    private emitResponseByte() {
        const out = this.responseQueue.length > 0 ? (this.responseQueue.shift() as number) : 0xff;
        this.bytesOut += 1;
        this.state.bytesOut = this.bytesOut;
        this.stateChanged = true;
        return out & 0xff;
    }

    private parseBlockIndex(commandArg: number): number | null {
        const asBlockAddress = commandArg >>> 0;
        if (asBlockAddress < this.blockCount) return asBlockAddress;

        const byByteAddress = Math.floor((commandArg >>> 0) / this.blockSize);
        if (byByteAddress >= 0 && byByteAddress < this.blockCount) {
            return byByteAddress;
        }
        return null;
    }

    private queueReadBlock(blockIndex: number) {
        const start = blockIndex * this.blockSize;
        const payload = this.storage.subarray(start, start + this.blockSize);
        // Real CRC-16/CCITT (poly 0x1021, init 0) over the data block:
        // dummy 0xFF,0xFF trailers make SdFat reject the sector (mount
        // reads tolerate via cached-sector path, file open does not —
        // proven: open bailed right after the root-dir sector read).
        let crc = 0;
        for (let i = 0; i < payload.length; i++) {
            crc ^= (payload[i] & 0xff) << 8;
            for (let b = 0; b < 8; b++) {
                crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
            }
        }
        this.queueResponse([0x00, 0xff, SD_DATA_TOKEN, ...payload, (crc >> 8) & 0xff, crc & 0xff]);
    }

    private beginWriteBlock(blockIndex: number) {
        this.writeState = {
            blockIndex,
            stage: 'token',
            data: [],
        };
        this.queueResponse([0x00]);
    }

    private completeWriteBlock() {
        if (!this.writeState) return;

        const { blockIndex, data } = this.writeState;
        const start = blockIndex * this.blockSize;
        const payload = data.length >= this.blockSize
            ? data.slice(0, this.blockSize)
            : [...data, ...new Array(this.blockSize - data.length).fill(0xff)];

        this.storage.set(Uint8Array.from(payload), start);
        this.writeState = null;

        this.queueResponse([0x05, 0xff]);
        this.state.lastOp = 'write-block';
        this.stateChanged = true;
    }

    private handleWriteByte(value: number) {
        if (!this.writeState) return;

        const byte = value & 0xff;
        if (this.writeState.stage === 'token') {
            if (byte === SD_DATA_TOKEN) {
                this.writeState.stage = 'payload';
            }
            return;
        }

        if (this.writeState.stage === 'payload') {
            this.writeState.data.push(byte);
            if (this.writeState.data.length >= this.blockSize) {
                this.writeState.stage = 'crc1';
            }
            return;
        }

        if (this.writeState.stage === 'crc1') {
            this.writeState.stage = 'crc2';
            return;
        }

        if (this.writeState.stage === 'crc2') {
            this.completeWriteBlock();
        }
    }

    private handleCommandFrame(frame: number[]) {
        const commandByte = frame[0] & 0xff;
        const command = commandByte & 0x3f;
        const arg = ((frame[1] << 24) | (frame[2] << 16) | (frame[3] << 8) | frame[4]) >>> 0;

        this.state.lastCommand = `CMD${String(command).padStart(2, '0')}`;

        if (command === 0) {
            this.appCmdPending = false;
            this.queueResponse([0x01]);
            return;
        }

        if (command === 8) {
            this.queueResponse([0x01, 0x00, 0x00, 0x01, 0xaa]);
            return;
        }

        if (command === 55) {
            this.appCmdPending = true;
            this.queueResponse([0x01]);
            return;
        }

        if (command === 41 && this.appCmdPending) {
            this.appCmdPending = false;
            this.queueResponse([0x00]);
            return;
        }

        if (command === 58) {
            this.queueResponse([0x00, 0x40, 0x00, 0x00, 0x00]);
            return;
        }

        if (command === 17) {
            const blockIndex = this.parseBlockIndex(arg);
            if (blockIndex === null) {
                this.queueResponse([0x04]);
            } else {
                this.queueReadBlock(blockIndex);
                this.state.lastOp = 'read-block';
            }
            this.stateChanged = true;
            return;
        }

        if (command === 24) {
            const blockIndex = this.parseBlockIndex(arg);
            if (blockIndex === null) {
                this.queueResponse([0x04]);
            } else {
                this.beginWriteBlock(blockIndex);
                this.state.lastOp = 'write-block';
            }
            this.stateChanged = true;
            return;
        }

        this.queueResponse([0x00]);
    }

    private formatCard() {
        this.storage.fill(0xff);
        this.files.clear();
        this.writeShadowFile('/README.TXT', this.textEncoder.encode('OpenHW virtual SD card\n'));
        this.formatFatImage();

        if (this.littleFsVolume && this.littleFsReady) {
            try {
                this.littleFsVolume.formatAndMount();
                this.files.forEach((data, path) => {
                    this.littleFsVolume!.writeFile(path, data);
                });
            } catch {
                // keep shadow storage as fallback
            }
        }

        this.state.lastOp = 'format';
        this.state.lastPath = '/';
        this.stateChanged = true;
    }

    /**
     * Lay a minimal FAT12/FAT16 volume into storage (boot sector, FATs,
     * root directory with README.TXT at cluster 2). SPI guests mount
     * FAT (Arduino SD/SdFat); presenting raw 0xFF or a LittleFS image
     * made volume geometry garbage (rootEntries=0 -> create-open
     * always failed at the ROOT16 branch). Geometry is computed from
     * blockCount: FAT12 for <4085 clusters, FAT16 otherwise.
     */
    private formatFatImage(): void {
        try {
            const total = Math.max(64, this.blockCount | 0);
            const bps = 512;
            const spc = 1;
            const reserved = 1;
            const nfats = 2;
            const rootEntries = 512;
            const rootSectors = Math.ceil((rootEntries * 32) / bps);
            let spf = 1;
            let clusters = 0;
            for (let iter = 0; iter < 16; iter++) {
                clusters = total - reserved - nfats * spf - rootSectors;
                const fatBytes = clusters >= 4085 ? clusters * 2 : Math.ceil((clusters * 3) / 2);
                const need = Math.max(1, Math.ceil(fatBytes / bps));
                if (need === spf) break;
                spf = need;
            }
            clusters = total - reserved - nfats * spf - rootSectors;
            const fatType12 = clusters < 4085;
            const fatStart = reserved;
            const rootStart = reserved + nfats * spf;
            const dataStart = rootStart + rootSectors;
            const s = this.storage;
            const put16 = (off: number, v: number) => { s[off] = v & 0xff; s[off + 1] = (v >> 8) & 0xff; };
            const put32 = (off: number, v: number) => { put16(off, v & 0xffff); put16(off + 2, (v >>> 16) & 0xffff); };
            // Boot sector
            s[0] = 0xeb; s[1] = 0x3c; s[2] = 0x90;
            const oem = 'MSDOS5.0';
            for (let i = 0; i < 8; i++) s[3 + i] = oem.charCodeAt(i);
            put16(11, bps);
            s[13] = spc;
            put16(14, reserved);
            s[16] = nfats;
            put16(17, rootEntries);
            if (total < 65536) { put16(19, total); put32(32, 0); } else { put16(19, 0); put32(32, total); }
            s[21] = 0xf8;
            put16(22, spf);
            put16(24, 63);
            put16(26, 255);
            s[36] = 0x80;
            s[38] = 0x29;
            put32(39, 0x1234abcd);
            const label = 'OPENHW SD  ';
            for (let i = 0; i < 11; i++) s[43 + i] = label.charCodeAt(i);
            const fst = fatType12 ? 'FAT12   ' : 'FAT16   ';
            for (let i = 0; i < 8; i++) s[54 + i] = fst.charCodeAt(i);
            s[510] = 0x55; s[511] = 0xaa;
            // FATs: cluster0 = media+FF, cluster1 = EOC, cluster2 = EOC (README)
            const setFat = (base: number, cluster: number, val: number) => {
                if (fatType12) {
                    const off = base * bps + Math.floor((cluster * 3) / 2);
                    if ((cluster & 1) === 0) {
                        s[off] = val & 0xff;
                        s[off + 1] = (s[off + 1] & 0xf0) | ((val >> 8) & 0x0f);
                    } else {
                        s[off] = (s[off] & 0x0f) | ((val & 0x0f) << 4);
                        s[off + 1] = (val >> 4) & 0xff;
                    }
                } else {
                    put16(base * bps + cluster * 2, val);
                }
            };
            const eoc = fatType12 ? 0xfff : 0xffff;
            for (let f = 0; f < nfats; f++) {
                const base = fatStart + f * spf;
                setFat(base, 0, 0xff00 | 0xf8);
                setFat(base, 1, eoc);
                setFat(base, 2, eoc);
            }
            // Root dir entry 0: README.TXT cluster 2
            const readme = this.textEncoder.encode('OpenHW virtual SD card\n');
            const rOff = rootStart * bps;
            const name = 'README  TXT';
            for (let i = 0; i < 11; i++) s[rOff + i] = name.charCodeAt(i);
            s[rOff + 11] = 0x20;
            put16(rOff + 20, 0);
            put16(rOff + 26, 2);
            put32(rOff + 28, readme.length);
            // Cluster 2 data (= first data block)
            s.set(readme, dataStart * bps);
        } catch { /* FAT image is best-effort; shadow files still work */ }
    }

    private writeFile(pathLike: string, data: any) {
        const path = this.normalizePath(pathLike);
        const bytes = toUint8Array(data, this.textEncoder);

        this.writeShadowFile(path, bytes);
        if (this.littleFsVolume && this.littleFsReady) {
            this.littleFsVolume.writeFile(path, bytes);
        }

        this.state.lastPath = path;
        this.state.lastOp = 'write-file';
        this.stateChanged = true;
    }

    private readFile(pathLike: string): Uint8Array | null {
        const path = this.normalizePath(pathLike);
        const found = this.files.get(path) || null;
        if (!found) {
            this.state.lastPath = path;
            this.state.lastOp = 'read-miss';
            this.state.lastReadPreview = '';
            this.stateChanged = true;
            return null;
        }

        const previewBytes = found.subarray(0, Math.min(found.length, 80));
        this.state.lastPath = path;
        this.state.lastOp = 'read-file';
        this.state.lastReadPreview = this.textDecoder.decode(previewBytes);
        this.stateChanged = true;
        return new Uint8Array(found);
    }

    /**
     * Full-duplex byte handler (was onSPIByteExchange under SPIProtocol).
     * Called exactly once per exchange from onSPIByte() via the framer;
     * the return value IS the MISO byte. Private — the runner path is
     * onSPIByte(); tests/tools must use onSPIByte(), not this.
     */
    private sdByteExchange(value: number, index: number) {
        this.refreshPowerState();

        if (!this.mounted || !this.powered || this.csHigh) {
            return 0xff;
        }

        const byte = value & 0xff;
        this.lastActivityAt = Date.now(); // event path (SPI byte, not tick)
        this.lastActivityCycles = (this as any).simCycles || 0;
        this.bytesIn += 1;
        this.state.bytesIn = this.bytesIn;
        // Mirror into the WASM activity core: the glue's onSPIByte(cycles)
        // stamps sdcard_on_spi(handle, cycles); core.update() on tick then
        // decays activity after 120 ms of SPI silence. JS bytesIn stays the
        // reference for uiState via pullWasmActivityState (monotonic adopt).
        try { this.core?.onSPIByte?.(Number((this as any).simCycles) || 0); } catch { /* ignore */ }

        if (this.responseQueue.length > 0) {
            return this.emitResponseByte();
        }

        if (this.writeState) {
            // Emit BEFORE handling: completing the block on the CRC2
            // byte queues [0x05, 0xFF]; emitting first returns 0xFF for
            // that exchange (guest ignores MISO while sending CRC) and
            // the 0x05 lands on the guest's next dummy clock, where it
            // reads the data-response token (SdFat rejects 0xFF there).
            const out = this.emitResponseByte();
            this.handleWriteByte(byte);
            return out;
        }

        if (this.commandFrame.length === 0) {
            if ((byte & 0xc0) === 0x40) {
                this.commandFrame.push(byte);
            } else if (byte === 0x9f) {
                this.queueResponse([0x53, 0x44, 0x30]);
            }
            return this.emitResponseByte();
        }

        this.commandFrame.push(byte);
        if (this.commandFrame.length >= 6) {
            const frame = this.commandFrame.slice(0, 6);
            this.commandFrame = [];
            this.handleCommandFrame(frame);
        }

        return this.emitResponseByte();
    }

    onEvent(event: any) {
        const type = String(event?.type || '').toUpperCase();
        if (!type) return;

        if (type === 'SD_MOUNT' || type === 'MOUNT') {
            this.setMounted(true);
            this.state.lastOp = 'mount';
            return;
        }

        if (type === 'SD_UNMOUNT' || type === 'UNMOUNT' || type === 'EJECT') {
            this.setMounted(false);
            this.state.lastOp = 'unmount';
            return;
        }

        if (type === 'SD_FORMAT' || type === 'FORMAT') {
            this.formatCard();
            return;
        }

        if (type === 'SD_WRITE_FILE' || type === 'WRITE_FILE') {
            this.writeFile(event?.path || event?.name || '/LOG.TXT', event?.data ?? event?.content ?? '');
            return;
        }

        if (type === 'SD_READ_FILE' || type === 'READ_FILE') {
            this.readFile(event?.path || event?.name || '/README.TXT');
            return;
        }

        if (type === 'SD_DELETE_FILE' || type === 'DELETE_FILE') {
            const path = this.normalizePath(event?.path || event?.name || '');
            if (this.files.delete(path)) {
                this.state.lastPath = path;
                this.state.lastOp = 'delete-file';
                this.updateFsCounters();
                this.stateChanged = true;
            }
        }
    }

    /**
     * REQUIRED JS reference (§12.4): power + activity decay + FS counters.
     * Runs when no WASM core is loaded (WasmComponent fallbackUpdate).
     */
    protected fallbackUpdate(cpuCycles?: number): void {
        this.jsPowerAndCounters(cpuCycles);
    }

    /**
     * Post-core housekeeping on the WASM path: pull activity views, then
     * run the SAME helper as the JS reference (shared — no drift).
     */
    protected afterWasmUpdate(cpuCycles?: number): void {
        this.pullWasmActivityState();
        this.jsPowerAndCounters(cpuCycles);
    }

    private jsPowerAndCounters(cpuCycles?: number): void {
        this.refreshPowerState();
        if (Number.isFinite(Number(cpuCycles))) (this as any).simCycles = Number(cpuCycles);
        // 120ms @16MHz ~= 1.92M cycles; wall fallback only before first tick.
        const ref = Number.isFinite(Number(cpuCycles)) ? Number(cpuCycles) : -1;
        const active = ref >= 0
            ? (ref - ((this as any).lastActivityCycles || 0)) < 1920000
            : (Date.now() - this.lastActivityAt) < 120;
        if (this.state.activity !== active) {
            this.state.activity = active;
            this.stateChanged = true;
        }

        const filesCount = this.files.size;
        if (this.state.fileCount !== filesCount) {
            this.state.fileCount = filesCount;
            this.stateChanged = true;
        }

        const usedBytes = this.computeUsedBytes();
        if (this.state.usedBytes !== usedBytes) {
            this.state.usedBytes = usedBytes;
            this.stateChanged = true;
        }
    }

    /**
     * Mirror WASM activity views into JS counters (monotonic guard:
     * the core only counts up, so never adopt a LOWER value — the JS
     * reference stays authoritative on reset/regress).
     * View layout (see glue.ts readStateViews): f[0]=bytesIn,
     * f[1]=bytesOut, i[0]=active.
     */
    protected pullWasmActivityState(): void {
        const core = this.core;
        if (!core) return;
        let views: { f: Float32Array; i: Int32Array } | null = null;
        try {
            views = core.readStateViews();
        } catch {
            return;
        }
        if (!views) return;
        const coreIn = views.f.length > 0 ? Math.round(views.f[0]) : this.bytesIn;
        const coreOut = views.f.length > 1 ? Math.round(views.f[1]) : this.bytesOut;
        if (coreIn > this.bytesIn) {
            this.bytesIn = coreIn;
            this.state.bytesIn = this.bytesIn;
            this.stateChanged = true;
        }
        if (coreOut > this.bytesOut) {
            this.bytesOut = coreOut;
            this.state.bytesOut = this.bytesOut;
            this.stateChanged = true;
        }
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: fsReady, f0: bytesIn} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {bytesIn: Number(s.bytesIn ?? 0)},
            i: {fsReady: (s.fsReady ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const vcc = graph.get(`${component.id}.VCC`) || [];
        const gnd = graph.get(`${component.id}.GND`) || [];
        const cs = graph.get(`${component.id}.CS`) || [];
        const sck = graph.get(`${component.id}.SCK`) || [];
        const mosi = graph.get(`${component.id}.MOSI`) || [];
        const issues = [];

        if (vcc.length === 0 || gnd.length === 0) {
            issues.push(createValidationIssue({
                ruleId: 'sd-card-wiring-check',
                severity: 'warn',
                message: `⚠️ [SD ${component.id}] Warning: Connect both VCC and GND to power the card.`,
                compIds: [component.id],
                remediation: 'Connect the SD card power pins.',
                autoFix: true,
            }));
        }

        if (cs.length === 0 || sck.length === 0 || mosi.length === 0) {
            issues.push(createValidationIssue({
                ruleId: 'sd-card-wiring-check',
                severity: 'warn',
                message: `⚠️ [SD ${component.id}] Warning: CS/SCK/MOSI are required for SPI communication.`,
                compIds: [component.id],
                remediation: 'Wire the SD card SPI pins to the MCU.',
                autoFix: true,
            }));
        }

        return issues.length > 0 ? issues : null;
    }
}
