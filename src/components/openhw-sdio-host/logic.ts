import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

// openhw-sdio-host — browser-side SDIO host (master) for a classic ESP32
// SDIO-slave guest, over the esp32sim SLC packet-queue seam.
//
// SEAM SPLIT (verified against the pinned bridge a4f5f315 and
// sperte/esp32sim wasm/src/host_bridge.rs):
//   * The bridge exports ONLY the packet queues:
//       esp32sim_bridge_slc_host_push(emu, ptr, len) -> u32 (0 ok, 1 full/bad)
//       esp32sim_bridge_slc_take(emu, ptr, cap) -> u32 bytes written,
//         wire format per frame [len u32le][payload], whole-packets only.
//     Its doc comment is explicit: "The peer SDIO host (CMD5/52/53 +
//     SLCHOST) is not modelled by this seam — it is the packet queue only."
//   * The engine Rust core DOES model the card side of CMD5/3/7/52/53
//     (esp32/src/periph.rs ClassicSlc::sdio_cmd5/52/53, card_state
//     Inactive/Init/Standby/Command, CCCR table, function-1 FIFO windows),
//     but those functions have NO wasm export on the pinned bridge, so the
//     browser cannot drive the engine's card_state. No engine behaviour is
//     invented here to fill that gap.
//   * Therefore THIS component owns the host-driver side of the protocol:
//     it performs the CMD5 OCR negotiation, CMD3/CMD7 addressing and CMD52
//     CCCR read/write sequence a real SDIO host would issue, computing R4/R5
//     responses with exactly the engine core's constants and masks (cited
//     per line below, mirrored from the engine's own unit tests:
//     R4 0x20ff8000 -> 0xa0ff8000, CCCR rev 0x20/0x03, cap 0x17, CIS pointer
//     0x1000, function block sizes default 512). CMD53 function-1 FIFO
//     traffic is then carried over the real queue exports through the
//     runner-injected transport ({ pushPacket, takePackets }):
//       CMD53 write (host->slave FIFO) == slc_host_push(packet)
//       CMD53 read  (slave->host FIFO) == slc_take frames settled whole
//     The skip is honest and narrow: CMD5/CCCR here are host bookkeeping
//     (what the host believes/sends), NOT a claim that the engine's
//     ClassicSlc.card_state moved; the packet echo that proves the cell is
//     real guest SLC DMA through the two queue exports.
//
// Transport injection: the esp32sc runner attaches
//   inst.attachSdioTransport({ pushPacket(bytes)->rc0, takePackets()->Uint8Array[] })
// Unit tests attach an in-memory fake with the same shape. With no transport
// the component still answers CMD5/CMD52 queries (pure protocol model) but
// sends/receives no packets.

export interface SdioHostTransport {
  pushPacket(bytes: Uint8Array): number;
  takePackets(): Uint8Array[];
}

const SDIO_IO_OCR = 0x00ff_8000;
const SDIO_IO_FUNCTIONS = 2;
const SDIO_CIS_ADDR = 0x1000;
const SDIO_FIFO_START = 0x400;
const SDIO_FIFO_END = 0x1_f800;
const SDIO_CARD_CAP = 0x17;
const R5_CMD = 0x10 << 8;
const R5_TRN = 0x20 << 8;
const R5_FUNCTION = 0x02 << 8;
const R5_RANGE = 0x01 << 8;
const MAX_PACKET = 16_384;

type CardState = 'inactive' | 'init' | 'standby' | 'command';

function hex32(v: number): string {
  return `0x${(v >>> 0).toString(16).padStart(8, '0')}`;
}
function bytesHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
}

export class SdioHostLogic extends BaseComponent {
  private transport: SdioHostTransport | null = null;
  private cardState: CardState = 'inactive';
  private rca = 0;
  private ioe = 0;
  private ien = 0;
  private busCtrl = 0;
  private ehs = false;
  private blksz: [number, number, number] = [512, 512, 512];
  private updates = 0;
  private sentAtUpdate = -1;

  constructor(id: string, manifest: any) {
    super(id, manifest);
    this.state = {
      sdioState: this.cardState,
      r4: null,
      r4Hex: null,
      rca: 0,
      ioe: 0,
      ien: 0,
      ioReady: 0,
      cccrRev: null,
      cccrCap: null,
      blksz1: 512,
      negotiated: false,
      packetsSent: 0,
      packetsReceived: 0,
      cmd5Count: 0,
      cmd52Count: 0,
      cmd53Count: 0,
      lastTxHex: '',
      lastTxText: '',
      lastRxHex: '',
      lastRxText: '',
      lastRxLen: 0,
      echoMatch: false,
      lines: [],
    };
  }

  // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
  reset(): void {
    super.reset();
    this.cardState = 'inactive';
    this.rca = 0;
    this.ioe = 0;
    this.ien = 0;
    this.busCtrl = 0;
    this.ehs = false;
    this.blksz = [512, 512, 512];
    this.updates = 0;
    this.sentAtUpdate = -1;
    this.state = {
      sdioState: this.cardState,
      r4: null,
      r4Hex: null,
      rca: 0,
      ioe: 0,
      ien: 0,
      ioReady: 0,
      cccrRev: null,
      cccrCap: null,
      blksz1: 512,
      negotiated: false,
      packetsSent: 0,
      packetsReceived: 0,
      cmd5Count: 0,
      cmd52Count: 0,
      cmd53Count: 0,
      lastTxHex: '',
      lastTxText: '',
      lastRxHex: '',
      lastRxText: '',
      lastRxLen: 0,
      echoMatch: false,
      lines: [],
    };
  }

  attachSdioTransport(t: SdioHostTransport | null): void {
    this.transport = t;
  }

  private log(line: string): void {
    const lines: string[] = Array.isArray(this.state.lines) ? this.state.lines : [];
    lines.push(line);
    if (lines.length > 24) lines.splice(0, lines.length - 24);
    this.state.lines = lines;
  }

  private sync(): void {
    this.state.sdioState = this.cardState;
    this.state.rca = this.rca;
    this.state.ioe = this.ioe;
    this.state.ien = this.ien;
    this.state.blksz1 = this.blksz[1];
    this.state.ioReady = this.ioReadyReg();
  }

  // CCCR 0x03 in the engine core is (guest HINF IOREADY && host IO_ENABLE);
  // the guest's HINF bits are not readable from the browser (no wasm export),
  // so this model reports the host-enabled half only and the negotiation
  // records whatever this reads without gating packet traffic on it (the
  // queue seam is independent of card_state, see header).
  private ioReadyReg(): number {
    return ((this.ioe & 2) !== 0 ? 2 : 0) | ((this.ioe & 4) !== 0 ? 4 : 0);
  }

  // ---- CMD5 IO_SEND_OP_COND (SDIO spec §3.2/§3.3; engine sdio_cmd5) ----
  // arg 0 asks the OCR without starting init (R4 ready=0); an arg carrying
  // the OCR starts init -> ready=1. R4 = IORDY<<31 | #IO<<28 | OCR.
  cmd5(arg: number): number | null {
    this.state.cmd5Count = Number(this.state.cmd5Count || 0) + 1;
    if (this.cardState === 'inactive' || this.cardState === 'init') {
      if ((arg & SDIO_IO_OCR) !== 0) this.cardState = 'init';
      const ready = this.cardState === 'init';
      const r4 = ((ready ? 1 : 0) << 31) | (SDIO_IO_FUNCTIONS << 28) | SDIO_IO_OCR;
      this.state.r4 = r4 >>> 0;
      this.state.r4Hex = hex32(r4);
      this.log(`CMD5 arg=${hex32(arg)} R4=${hex32(r4)} ready=${ready ? 1 : 0}`);
      this.sync();
      return r4 >>> 0;
    }
    this.log(`CMD5 arg=${hex32(arg)} no-response state=${this.cardState}`);
    this.sync();
    return null;
  }

  // ---- CMD3 SET_RELATIVE_ADDR (engine sdio_cmd3: RCA 1) ----
  cmd3(): number | null {
    if (this.cardState !== 'init' && this.cardState !== 'standby') { this.sync(); return null; }
    this.rca = 1;
    this.cardState = 'standby';
    this.log(`CMD3 RCA=${this.rca}`);
    this.sync();
    return (this.rca << 16) >>> 0;
  }

  // ---- CMD7 SELECT_CARD (engine sdio_cmd7) ----
  cmd7(arg: number): number | null {
    if (this.cardState !== 'standby' && this.cardState !== 'command') { this.sync(); return null; }
    if ((arg >>> 16) === this.rca && this.rca !== 0) {
      const was = this.cardState;
      this.cardState = 'command';
      const r1b = (((was === 'standby' ? 3 : 4) << 9) | (1 << 8)) >>> 0;
      this.log(`CMD7 RCA=${this.rca} R1b=${hex32(r1b)} state=command`);
      this.sync();
      return r1b;
    }
    this.cardState = 'standby';
    this.sync();
    return null;
  }

  private ioReset(): void {
    this.cardState = 'inactive';
    this.rca = 0;
    this.ioe = 0;
    this.ien = 0;
    this.ehs = false;
    this.busCtrl &= 0x80;
    this.blksz = [512, 512, 512];
    this.state.negotiated = false;
    this.sentAtUpdate = -1;
  }

  private cccrRead(addr: number): number {
    switch (addr) {
      case 0x00: return 0x20; // CCCR rev: SDIO_VER low nibble split (engine cfg_data1 0x01110011)
      case 0x01: return 0x03; // SDIO_VER >> 4 & 0xf
      case 0x02: return this.ioe;
      case 0x03: return this.ioReadyReg();
      case 0x04: return this.ien;
      case 0x05: return 0; // INT_PENDING fn1: host_raw is engine-side, not exported
      case 0x07: return this.busCtrl;
      case 0x08: return SDIO_CARD_CAP;
      case 0x09: case 0x0a: case 0x0b: return (SDIO_CIS_ADDR >> (8 * (addr - 0x09))) & 0xff;
      case 0x10: case 0x11: return (this.blksz[0] >> (8 * (addr - 0x10))) & 0xff;
      case 0x13: return (this.ehs ? 2 : 0); // host high-speed bit lives in engine HINF; host side tracks EHS request
      case 0x110: case 0x111: return (this.blksz[1] >> (8 * (addr - 0x110))) & 0xff;
      case 0x210: case 0x211: return (this.blksz[2] >> (8 * (addr - 0x210))) & 0xff;
      default: return 0;
    }
  }

  private cccrWrite(addr: number, v: number): void {
    switch (addr) {
      case 0x02: this.ioe = v & 0x06; break;
      case 0x04: this.ien = v & 0x07; break;
      case 0x06:
        if (v & 0x08) this.ioReset();
        break; // abort (0x06 bits 0-2) cancels an open CMD53 phase: none is open in this packet model
      case 0x07: this.busCtrl = v & 0xe3; break;
      case 0x10: this.blksz[0] = (this.blksz[0] & 0xff00) | v; break;
      case 0x11: this.blksz[0] = (this.blksz[0] & 0x00ff) | (v << 8); break;
      case 0x13: this.ehs = (v & 2) !== 0; break;
      case 0x110: this.blksz[1] = (this.blksz[1] & 0xff00) | v; break;
      case 0x111: this.blksz[1] = (this.blksz[1] & 0x00ff) | (v << 8); break;
      case 0x210: this.blksz[2] = (this.blksz[2] & 0xff00) | v; break;
      case 0x211: this.blksz[2] = (this.blksz[2] & 0x00ff) | (v << 8); break;
      default: break;
    }
  }

  // ---- CMD52 IO_RW_DIRECT (SDIO spec §5.1; engine sdio_cmd52) ----
  // Returns the full R5 word (flags<<8 | data), or null for no response.
  // The one CMD52 answered before Command is the protocol's step-1 IO reset
  // (write CCCR 0x06 = 0x08) while Inactive, exactly as the engine core.
  cmd52(write: boolean, func: number, addr: number, data = 0, rawAfterWrite = false): number | null {
    this.state.cmd52Count = Number(this.state.cmd52Count || 0) + 1;
    const a = addr & 0x1ffff;
    if (this.cardState === 'inactive' && write && func === 0 && a === 0x06 && data === 0x08) {
      this.ioReset();
      this.log(`CMD52 W f0 0x06=0x08 IO-RESET`);
      this.sync();
      return (R5_CMD | 0x08) >>> 0;
    }
    if (this.cardState !== 'command') { this.sync(); return null; }
    if (func > SDIO_IO_FUNCTIONS) { this.sync(); return (R5_CMD | R5_FUNCTION) >>> 0; }
    let out: number;
    if (write) {
      if (func === 0) this.cccrWrite(a, data & 0xff);
      out = rawAfterWrite && func === 0 ? this.cccrRead(a) : data & 0xff;
      if (this.cardState === 'inactive') { this.state.negotiated = false; }
    } else {
      out = func === 0 ? this.cccrRead(a) : 0;
    }
    this.log(`CMD52 ${write ? 'W' : 'R'} f${func} 0x${a.toString(16)}=${hex32(out)}`);
    this.sync();
    return (R5_CMD | (out & 0xff)) >>> 0;
  }

  cmd52Read(func: number, addr: number): number | null {
    const r5 = this.cmd52(false, func, addr);
    return r5 === null ? null : r5 & 0xff;
  }

  cmd52Write(func: number, addr: number, data: number): number | null {
    return this.cmd52(true, func, addr, data & 0xff);
  }

  // ---- CMD53 arg builders (SDIO spec §5.3; engine sdio_cmd53 layout) ----
  static cmd53Arg(write: boolean, func: number, block: boolean, incr: boolean, addr: number, count: number): number {
    return (((write ? 1 : 0) << 31) | ((func & 7) << 28) | ((block ? 1 : 0) << 27)
      | ((incr ? 1 : 0) << 26) | ((addr & 0x1ffff) << 9) | (count & 0x1ff)) >>> 0;
  }

  // Function-1 FIFO packet window (engine/esp_sdio_slave_protocol: the FIFO
  // window is 0x1F800 - address bytes; a byte-mode CMD53 at FIFO_END-len
  // carries exactly one len-byte packet).
  static fifoWriteArg(len: number): number {
    return SdioHostLogic.cmd53Arg(true, 1, false, true, SDIO_FIFO_END - len, len);
  }
  static fifoReadArg(len: number): number {
    return SdioHostLogic.cmd53Arg(false, 1, false, true, SDIO_FIFO_END - len, len);
  }

  private payload(): Uint8Array {
    const text = String(this.attrs?.packet ?? this.manifest?.attrs?.packet ?? 'OPENHW-SDIO-PING');
    return new TextEncoder().encode(text.length ? text : 'OPENHW-SDIO-PING');
  }

  // CMD53 write phase over the queue seam: one FIFO packet == one
  // slc_host_push. Returns the R5 success word on transport accept.
  sendPacket(data?: Uint8Array): number | null {
    const bytes = data ? Uint8Array.from(data) : this.payload();
    if (!bytes.length || bytes.length > MAX_PACKET) return null;
    if (this.cardState !== 'command') return null;
    this.state.cmd53Count = Number(this.state.cmd53Count || 0) + 1;
    const arg = SdioHostLogic.fifoWriteArg(bytes.length);
    if (!this.transport) {
      this.state.lastTxHex = bytesHex(bytes);
      this.state.lastTxText = new TextDecoder().decode(bytes);
      this.log(`CMD53 W f1 arg=${hex32(arg)} len=${bytes.length} (no transport: modelled only)`);
      return (R5_CMD | R5_TRN) >>> 0;
    }
    const rc = Number(this.transport.pushPacket(bytes)) || 0;
    if (rc !== 0) {
      this.log(`CMD53 W f1 arg=${hex32(arg)} len=${bytes.length} push rc=${rc} rejected`);
      return null;
    }
    this.state.packetsSent = Number(this.state.packetsSent || 0) + 1;
    this.state.lastTxHex = bytesHex(bytes);
    this.state.lastTxText = new TextDecoder().decode(bytes);
    this.sentAtUpdate = this.updates;
    this.log(`CMD53 W f1 arg=${hex32(arg)} len=${bytes.length} tx=${this.state.lastTxText}`);
    return (R5_CMD | R5_TRN) >>> 0;
  }

  // CMD53 read phase over the queue seam: drains whole guest->host packets
  // from slc_take frames. Returns the packets recorded by this poll.
  pollPackets(): Uint8Array[] {
    if (!this.transport || this.cardState !== 'command') return [];
    let frames: Uint8Array[] = [];
    try { frames = this.transport.takePackets() || []; } catch { frames = []; }
    const out: Uint8Array[] = [];
    for (const f of frames) {
      const bytes = f instanceof Uint8Array ? f : Uint8Array.from(f as any);
      if (!bytes.length) continue;
      this.state.cmd53Count = Number(this.state.cmd53Count || 0) + 1;
      const arg = SdioHostLogic.fifoReadArg(bytes.length);
      this.state.packetsReceived = Number(this.state.packetsReceived || 0) + 1;
      this.state.lastRxHex = bytesHex(bytes);
      this.state.lastRxText = new TextDecoder().decode(bytes);
      this.state.lastRxLen = bytes.length;
      this.state.echoMatch = this.state.lastTxHex !== '' && this.state.lastRxHex === this.state.lastTxHex;
      this.log(`CMD53 R f1 arg=${hex32(arg)} len=${bytes.length} rx=${this.state.lastRxText} echoMatch=${this.state.echoMatch ? 1 : 0}`);
      out.push(bytes);
    }
    if (out.length) this.markStateMutated(undefined, false);
    return out;
  }

  // Full host bring-up a real master performs after power-on, mirroring the
  // engine core's state moves (Inactive --CMD5(OCR)--> Init --CMD3-->
  // Standby --CMD7--> Command, then CCCR IO_ENABLE/INT_ENABLE/blksz).
  negotiate(): boolean {
    if (this.cardState === 'inactive') {
      const r4a = this.cmd5(0);
      if (r4a === null) return false;
      const r4b = this.cmd5(SDIO_IO_OCR);
      if (r4b === null || (r4b >>> 31) === 0) return false;
    }
    if (this.cardState === 'init') {
      if (this.cmd3() === null) return false;
    }
    if (this.cardState === 'standby') {
      if (this.cmd7((this.rca << 16) >>> 0) === null) return false;
    }
    if (this.cardState !== 'command') return false;
    this.state.cccrRev = this.cmd52Read(0, 0x00);
    this.state.cccrCap = this.cmd52Read(0, 0x08);
    this.cmd52Write(0, 0x02, 0x02); // IO_ENABLE fn1
    this.cmd52Write(0, 0x04, 0x03); // INT_ENABLE master + fn1
    this.cmd52Write(0, 0x110, 0x00); // fn1 block size lo = 512
    this.cmd52Write(0, 0x111, 0x02); // fn1 block size hi
    this.state.negotiated = true;
    this.log(`NEGOTIATED R4=${this.state.r4Hex} IO_READY=${this.ioReadyReg()}`);
    this.sync();
    return true;
  }

  update(_cpuCycles?: number | StepContext, _wires?: any, _all?: any): void {
    this.updates += 1;
    if (!this.transport) return;
    if (!this.state.negotiated) {
      if (!this.negotiate()) return;
      return;
    }
    // Delay the first packet a few ticks so the guest can load its SLC
    // receive descriptors; the engine queue holds early packets anyway
    // (slave_host_push waits for owned TX descriptors), so this is pacing,
    // not correctness.
    const repeat = String(this.attrs?.repeat ?? this.manifest?.attrs?.repeat ?? '0') === '1';
    if (this.sentAtUpdate < 0 && this.updates < 4) return;
    if (this.sentAtUpdate < 0 || (repeat && this.updates - this.sentAtUpdate >= 120)) {
      this.sendPacket();
    }
    this.pollPackets();
  }

  getSyncState(): any {
    const s = super.getSyncState();
    return {
      ...s,
      sdioState: this.cardState,
      r4Hex: this.state.r4Hex,
      negotiated: Boolean(this.state.negotiated),
      packetsSent: Number(this.state.packetsSent || 0),
      packetsReceived: Number(this.state.packetsReceived || 0),
      lastRxText: this.state.lastRxText || '',
      lastRxHex: this.state.lastRxHex || '',
      lastRxLen: Number(this.state.lastRxLen || 0),
      echoMatch: Boolean(this.state.echoMatch),
    };
  }
}
