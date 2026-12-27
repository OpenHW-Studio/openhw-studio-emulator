import { BaseComponent } from '../BaseComponent';

// Virtual USB CDC-ACM *device* (gadget) for guest-as-host cells: an ESP32-S3
// (or P4/S31) running a USB host stack (IDF usb_host / TinyUSB host) enumerates
// THIS component hanging off its root port.
//
// The token API mirrors the engine's host-peer seam
// (`esp_periph::usb_otg::UsbHostPeer::token`, esp32sim esp-periph/src/usb_otg.rs):
// `token(pid, addr, ep, data)` where `pid` is 'setup' | 'in' | 'out' | 'ping'
// (or {kind, data1} / {type}) — Setup carries the 8-byte setup packet in
// `data`, Out carries the packet to take, In asks for up to data.length bytes
// back. Returns { status: 'ack'|'nak'|'stall'|'none'|'nyet', n }.
//
// Today the browser wasm bridge exposes no export that installs this peer
// behind the engine DWC2 host scheduler (only the device-mode cable,
// esp32sim_usb_attach/submit_*), so the token logic is proven here by unit
// tests and driven by the runner's diag/mirror path; when the engine grows
// `esp32sim_usb_host_peer_attach`, the runner feeds tokens straight here.

export type UsbPid = { kind: string; data1?: boolean };

function pidKind(pid: any): string {
    if (typeof pid === 'string') return pid.toLowerCase();
    const k = String(pid?.kind ?? pid?.type ?? pid?.Pid ?? '');
    return k.toLowerCase();
}

function parseUint(v: any, dflt: number): number {
    if (v == null || v === '') return dflt;
    if (typeof v === 'number' && Number.isFinite(v)) return Math.floor(v);
    const s = String(v).trim();
    const n = /^0x[0-9a-f]+$/i.test(s) ? parseInt(s, 16) : Number(s);
    return Number.isFinite(n) ? Math.floor(n) : dflt;
}

const hex4 = (v: number) => `0x${(v & 0xffff).toString(16).padStart(4, '0')}`;
const hex2 = (v: number) => `0x${(v & 0xff).toString(16).padStart(2, '0')}`;

function stringDesc(s: string): Uint8Array {
    const out = new Uint8Array(2 + s.length * 2);
    out[0] = out.length; out[1] = 3;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        out[2 + i * 2] = c & 0xff; out[3 + i * 2] = (c >> 8) & 0xff;
    }
    return out;
}

export class UsbCdcGadgetLogic extends BaseComponent {
    vid: number;
    pid: number;
    serial: string;
    echoEnabled: boolean;
    mps0 = 64;
    bulkInEp = 1;
    bulkOutEp = 1;
    notifyEp = 2;

    // device-function state
    addrNow = 0;
    pendingAddr: number | null = null;
    configured = false;
    configValue = 0;
    lineCoding = new Uint8Array([0x00, 0xc2, 0x01, 0x00, 0x00, 0x00, 0x08]); // 115200 8N1
    dtr = false;
    rts = false;

    // control transfer staging
    private ctrlIn: Uint8Array = new Uint8Array(0);
    private ctrlInPos = 0;
    private ctrlOutBuf: number[] = [];
    private ctrlOutExpect = 0;
    private ctrlOutIsLineCoding = false;
    private ctrlStall = false;
    private ctrlActive = false;
    private lastSetup = new Uint8Array(8);

    // bulk echo loopback
    private rxBuf: number[] = [];
    private echoBuf: number[] = [];

    // counters published in state
    tokens = 0;
    resets = 0;
    outBytes = 0;
    inBytes = 0;
    stalls = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        const a: any = (this as any).attrs || {};
        this.vid = parseUint(a.vid, 0x303a) & 0xffff;
        this.pid = parseUint(a.pid, 0x4001) & 0xffff;
        this.serial = String(a.serial || 'USBHOSTCELL1').slice(0, 32);
        this.echoEnabled = !(a.echo === '0' || a.echo === 0 || a.echo === false);
        this.state = {
            enumState: 'attached',
            vidHex: hex4(this.vid), pidHex: hex4(this.pid),
            vid: this.vid, pid: this.pid,
            address: 0, configured: false, configValue: 0,
            mps0: this.mps0, speed: 'full',
            rxCount: 0, rxHex: '', lastEcho: '',
            inBytes: 0, outBytes: 0, tokens: 0, resets: 0, stalls: 0,
            dtr: false, rts: false,
            lineCodingHex: Array.from(this.lineCoding).map((b) => b.toString(16).padStart(2, '0')).join(''),
            ...this.state,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.addrNow = 0;
        this.pendingAddr = null;
        this.configured = false;
        this.configValue = 0;
        this.lineCoding = new Uint8Array([0x00, 0xc2, 0x01, 0x00, 0x00, 0x00, 0x08]);
        this.dtr = false;
        this.rts = false;
        this.ctrlIn = new Uint8Array(0);
        this.ctrlInPos = 0;
        this.ctrlOutBuf = [];
        this.ctrlOutExpect = 0;
        this.ctrlOutIsLineCoding = false;
        this.ctrlStall = false;
        this.ctrlActive = false;
        this.lastSetup = new Uint8Array(8);
        this.rxBuf = [];
        this.echoBuf = [];
        this.tokens = 0;
        this.resets = 0;
        this.outBytes = 0;
        this.inBytes = 0;
        this.stalls = 0;
        this.state = {
            ...this.state,
            enumState: 'attached',
            vidHex: hex4(this.vid), pidHex: hex4(this.pid),
            vid: this.vid, pid: this.pid,
            address: 0, configured: false, configValue: 0,
            mps0: this.mps0, speed: 'full',
            rxCount: 0, rxHex: '', lastEcho: '',
            inBytes: 0, outBytes: 0, tokens: 0, resets: 0, stalls: 0,
            dtr: false, rts: false,
            lineCodingHex: Array.from(this.lineCoding).map((b) => b.toString(16).padStart(2, '0')).join(''),
        };
    }

    // ------------------------------------------------------------- descriptors
    deviceDescriptor(): Uint8Array {
        const d = new Uint8Array(18);
        d[0] = 18; d[1] = 1;
        d[2] = 0x00; d[3] = 0x02; // USB 2.00
        d[4] = 0x00; d[5] = 0x00; d[6] = 0x00; // per-interface class
        d[7] = this.mps0;
        d[8] = this.vid & 0xff; d[9] = (this.vid >> 8) & 0xff;
        d[10] = this.pid & 0xff; d[11] = (this.pid >> 8) & 0xff;
        d[12] = 0x00; d[13] = 0x01; // bcdDevice 1.00
        d[14] = 1; d[15] = 2; d[16] = 3; d[17] = 1;
        return d;
    }

    configDescriptor(): Uint8Array {
        const eps = (addr: number, attrs: number, mps: number, interval = 0) => [
            7, 5, addr, attrs, mps & 0xff, (mps >> 8) & 0xff, interval,
        ];
        const body = [
            // interface 0: CDC comm (class 2, ACM sub 2, proto 1)
            9, 4, 0, 0, 1, 0x02, 0x02, 0x01, 0,
            5, 0x24, 0x00, 0x10, 0x01,          // CDC header v1.10
            4, 0x24, 0x02, 0x02,                // ACM (AT commands + line coding)
            5, 0x24, 0x06, 0, 1,                // union: comm 0, data 1
            ...eps(0x80 | this.notifyEp, 3, 8, 16),
            // interface 1: CDC data (class 0x0a)
            9, 4, 1, 0, 2, 0x0a, 0x00, 0x00, 0,
            ...eps(this.bulkOutEp, 2, 64),
            ...eps(0x80 | this.bulkInEp, 2, 64),
        ];
        const total = 9 + body.length;
        const out = new Uint8Array(total);
        out[0] = 9; out[1] = 2;
        out[2] = total & 0xff; out[3] = (total >> 8) & 0xff;
        out[4] = 2; out[5] = 1; out[6] = 0; out[7] = 0x80; out[8] = 50;
        out.set(body, 9);
        return out;
    }

    stringDescriptor(index: number): Uint8Array | null {
        if (index === 0) return new Uint8Array([4, 3, 0x09, 0x04]);
        if (index === 1) return stringDesc('OpenHW');
        if (index === 2) return stringDesc('USB CDC Gadget');
        if (index === 3) return stringDesc(this.serial);
        return null;
    }

    /** Runner-facing summary (mirrors what esp32sim_usb_host_peer_attach
     *  would be handed: identity + EP0 size + speed). */
    describe() {
        return {
            vid: this.vid, pid: this.pid,
            vidHex: hex4(this.vid), pidHex: hex4(this.pid),
            mps0: this.mps0, speed: 'full',
            bulkInEp: 0x80 | this.bulkInEp, bulkOutEp: this.bulkOutEp,
            notifyEp: 0x80 | this.notifyEp,
            serial: this.serial,
            deviceDescriptor: Array.from(this.deviceDescriptor()),
            configDescriptor: Array.from(this.configDescriptor()),
        };
    }

    /** Bus reset: back to address 0, unconfigured (USB 2.0 §9.1.1). */
    resetDevice(): void {
        this.addrNow = 0;
        this.pendingAddr = null;
        this.configured = false;
        this.configValue = 0;
        this.ctrlIn = new Uint8Array(0); this.ctrlInPos = 0;
        this.ctrlOutBuf = []; this.ctrlOutExpect = 0; this.ctrlStall = false; this.ctrlActive = false;
        this.rxBuf = []; this.echoBuf = [];
        this.resets++;
        this.publish();
    }

    // ------------------------------------------------------------- token seam
    /** Engine UsbHostPeer::token mirror (see file header). */
    token(pid: any, addr: number, ep: number, data: Uint8Array): { status: string; n: number } {
        const kind = pidKind(pid);
        const buf: Uint8Array = data || new Uint8Array(0);
        this.tokens++;

        if (kind === 'ping' || kind.startsWith('split')) {
            this.publish();
            return { status: 'ack', n: 0 };
        }
        // Not our address: no response at all (the scheduler reads None).
        if ((addr & 0x7f) !== this.addrNow) {
            return { status: 'none', n: 0 };
        }

        let r: { status: string; n: number };
        if (kind === 'setup' && ep === 0) r = this.onSetup(buf);
        else if (ep === 0) r = kind === 'in' ? this.onCtrlIn(buf) : this.onCtrlOut(buf);
        else if (kind === 'out') r = this.onBulkOut(ep, buf);
        else if (kind === 'in') r = this.onBulkIn(ep, buf);
        else r = { status: 'stall', n: 0 };

        if (r.status === 'stall') this.stalls++;
        this.publish();
        return r;
    }

    private onSetup(data: Uint8Array): { status: string; n: number } {
        if (data.length < 8) return { status: 'stall', n: 0 };
        const s = data.slice(0, 8);
        this.lastSetup = s;
        const rt = s[0], req = s[1];
        const wValue = s[2] | (s[3] << 8);
        const wIndex = s[4] | (s[5] << 8);
        const wLength = s[6] | (s[7] << 8);
        const dirIn = (rt & 0x80) !== 0;
        const type = (rt >> 5) & 3;

        this.ctrlIn = new Uint8Array(0); this.ctrlInPos = 0;
        this.ctrlOutBuf = []; this.ctrlOutExpect = 0; this.ctrlOutIsLineCoding = false;
        this.ctrlStall = false; this.ctrlActive = true;

        const serveIn = (payload: Uint8Array) => {
            this.ctrlIn = payload.slice(0, wLength > 0 ? wLength : payload.length);
            return { status: 'ack', n: data.length };
        };
        const expectOut = (n: number, isLineCoding = false) => {
            this.ctrlOutExpect = n; this.ctrlOutIsLineCoding = isLineCoding;
            return { status: 'ack', n: data.length };
        };
        const stall = () => { this.ctrlStall = true; return { status: 'ack', n: data.length }; };

        if (type === 0) { // standard, chapter 9
            switch (req) {
                case 6: { // GET_DESCRIPTOR
                    const dtype = (wValue >> 8) & 0xff, didx = wValue & 0xff;
                    if (dtype === 1) return serveIn(this.deviceDescriptor());
                    if (dtype === 2) return serveIn(this.configDescriptor());
                    if (dtype === 3) {
                        const sd = this.stringDescriptor(didx);
                        return sd ? serveIn(sd) : stall();
                    }
                    if (dtype === 4) return serveIn(new Uint8Array([9, 4, didx & 0xff, 0, 0, 0, 0, 0, 0]));
                    return stall();
                }
                case 5: // SET_ADDRESS — takes effect after the status stage
                    this.pendingAddr = wValue & 0x7f;
                    return { status: 'ack', n: data.length };
                case 7: return stall(); // SET_DESCRIPTOR unsupported
                case 8: return serveIn(new Uint8Array([this.configured ? this.configValue : 0]));
                case 9: // SET_CONFIGURATION
                    this.configured = (wValue & 0xff) !== 0;
                    this.configValue = wValue & 0xff;
                    if (this.configured) { this.rxBuf = []; this.echoBuf = []; }
                    return { status: 'ack', n: data.length };
                case 10: return serveIn(new Uint8Array([0])); // GET_INTERFACE
                case 11: return { status: 'ack', n: data.length }; // SET_INTERFACE (alt 0 only)
                case 0: return serveIn(new Uint8Array([0, 0])); // GET_STATUS
                default: return stall();
            }
        }
        if (type === 1) { // CDC class requests on the comm interface
            if (req === 0x20) return expectOut(wLength || 7, true); // SET_LINE_CODING
            if (req === 0x21) return serveIn(this.lineCoding.slice()); // GET_LINE_CODING
            if (req === 0x22) { // SET_CONTROL_LINE_STATE
                this.dtr = (wValue & 1) !== 0;
                this.rts = (wValue & 2) !== 0;
                return { status: 'ack', n: data.length };
            }
            if (req === 0x23) return { status: 'ack', n: data.length }; // SEND_BREAK
            return stall();
        }
        void dirIn; void wIndex;
        return stall();
    }

    private onCtrlIn(data: Uint8Array): { status: string; n: number } {
        if (this.ctrlStall) return { status: 'stall', n: 0 };
        const rem = this.ctrlIn.length - this.ctrlInPos;
        if (rem <= 0) {
            // Status stage of a control write (or a trailing IN past the
            // payload): ACK, and a latched SET_ADDRESS takes effect now.
            this.endControl();
            return { status: 'ack', n: 0 };
        }
        const n = Math.min(rem, data.length);
        data.set(this.ctrlIn.subarray(this.ctrlInPos, this.ctrlInPos + n));
        this.ctrlInPos += n;
        this.inBytes += n;
        return { status: 'ack', n };
    }

    private onCtrlOut(data: Uint8Array): { status: string; n: number } {
        if (this.ctrlStall) return { status: 'stall', n: 0 };
        if (this.ctrlOutExpect > 0 || this.ctrlOutBuf.length > 0) {
            // Data stage: capture (SET_LINE_CODING), bounded by expectation.
            const cap = Math.min(data.length, Math.max(0, this.ctrlOutExpect - this.ctrlOutBuf.length));
            for (let i = 0; i < cap; i++) this.ctrlOutBuf.push(data[i]);
            if (this.ctrlOutBuf.length >= this.ctrlOutExpect && this.ctrlOutExpect > 0) {
                if (this.ctrlOutIsLineCoding && this.ctrlOutBuf.length >= 7) {
                    this.lineCoding = Uint8Array.from(this.ctrlOutBuf.slice(0, 7));
                }
                this.ctrlOutExpect = 0;
            }
            this.outBytes += data.length;
            return { status: 'ack', n: data.length };
        }
        // Status stage of a control read (OUT, zero length): ACK + end.
        this.endControl();
        return { status: 'ack', n: data.length };
    }

    private endControl(): void {
        if (this.pendingAddr != null) {
            this.addrNow = this.pendingAddr;
            this.pendingAddr = null;
        }
        this.ctrlActive = false;
    }

    private onBulkOut(ep: number, data: Uint8Array): { status: string; n: number } {
        if (ep !== this.bulkOutEp) return { status: 'stall', n: 0 };
        if (!this.configured) return { status: 'stall', n: 0 };
        for (let i = 0; i < data.length; i++) this.rxBuf.push(data[i]);
        if (this.echoEnabled) for (let i = 0; i < data.length; i++) this.echoBuf.push(data[i]);
        this.outBytes += data.length;
        return { status: 'ack', n: data.length };
    }

    private onBulkIn(ep: number, data: Uint8Array): { status: string; n: number } {
        if (ep === this.notifyEp) return { status: 'nak', n: 0 };
        if (ep !== this.bulkInEp) return { status: 'stall', n: 0 };
        if (!this.configured) return { status: 'stall', n: 0 };
        if (this.echoBuf.length === 0) return { status: 'nak', n: 0 };
        const n = Math.min(this.echoBuf.length, data.length);
        for (let i = 0; i < n; i++) data[i] = this.echoBuf[i];
        this.echoBuf.splice(0, n);
        this.inBytes += n;
        return { status: 'ack', n };
    }

    // ------------------------------------------------------------- state out
    private publish(): void {
        try {
            const rxHex = this.rxBuf.slice(-32).map((b) => b.toString(16).padStart(2, '0')).join('');
            const lastEcho = this.rxBuf.length
                ? String.fromCharCode(...this.rxBuf.slice(-32)).replace(/[^\x20-\x7e]/g, '.')
                : '';
            (this as any).setState?.({
                enumState: this.configured ? 'configured' : (this.addrNow !== 0 ? 'addressed' : 'attached'),
                address: this.addrNow,
                configured: this.configured,
                configValue: this.configValue,
                vidHex: hex4(this.vid), pidHex: hex4(this.pid),
                vid: this.vid, pid: this.pid,
                rxCount: this.rxBuf.length, rxHex, lastEcho,
                inBytes: this.inBytes, outBytes: this.outBytes,
                tokens: this.tokens, resets: this.resets, stalls: this.stalls,
                dtr: this.dtr, rts: this.rts,
                lineCodingHex: Array.from(this.lineCoding).map((b) => b.toString(16).padStart(2, '0')).join(''),
                lastSetupHex: Array.from(this.lastSetup).map((b) => b.toString(16).padStart(2, '0')).join(''),
            });
        } catch { /* state publish never breaks the token path */ }
    }

    /** SAB-slot snapshot (runner telemetry mirrors state). */
    uiState() {
        const st = String((this as any).state?.enumState ?? 'attached');
        const code = st === 'configured' ? 3 : st === 'addressed' ? 2 : st === 'attached' ? 1 : 0;
        return {
            f: {},
            i: {
                st: code,
                rx: Number((this as any).state?.rxCount ?? 0),
                addr: Number((this as any).state?.address ?? 0),
            },
        };
    }

    getSyncState() {
        return { ...(this as any).state };
    }
}

export { hex4 as _usbHex4, hex2 as _usbHex2 };
