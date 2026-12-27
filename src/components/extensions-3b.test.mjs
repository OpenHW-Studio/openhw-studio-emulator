// Phase 3B extension conformance fixture (AnalogDevice §6B, PhysicsDevice
// §6C, HostProvider §6E, AudioSink §9.10, FirmwareTarget §9.9).
//
// Run: node --no-warnings --experimental-transform-types --test src/components/extensions-3b.test.mjs
//
// Mirrors new-components.test.mjs: real TS sources are copied to a temp
// tree under the repo's .tmp-vitest (never /tmp) with `.ts` appended to
// relative specifiers, then executed by Node's type transformation. The
// servo logic's barrel import ('../../protocol-handlers/index') is mapped
// to pwm-device.ts directly in the mirror so the whole barrel (and its
// unrelated dependencies) is not dragged in — test-only rewrite.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = process.cwd();
const src = path.join(repo, 'src');
fs.mkdirSync(path.join(repo, '.tmp-vitest'), { recursive: true });
const tempRoot = fs.mkdtempSync(path.join(repo, '.tmp-vitest', 'ext3b-'));

const files = [
  'components/BaseComponent.ts',
  'components/component-schema.js',
  'protocol-handlers/pwm-device.ts',
  'core/types.ts',
  'core/extensions.ts',
  'core/host-providers.ts',
  'core/audio-sink.ts',
  'components/openhw-resistor/logic.ts',
  'components/openhw-diode/logic.ts',
  'components/openhw-npn-transistor/logic.ts',
  'components/openhw-photodiode/logic.ts',
  'components/openhw-photoresistor/logic.ts',
  'components/openhw-ntc-thermistor/logic.ts',
  'components/openhw-battery/logic.ts',
  'components/openhw-analog-joystick/logic.ts',
  'components/openhw-servo/logic.ts',
  'components/openhw-motor/logic.ts',
  'components/openhw-arduino-uno/logic.ts',
];
for (const rel of files) {
  const dest = path.join(tempRoot, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let source = fs.readFileSync(path.join(src, rel), 'utf8');
  if (rel === 'components/openhw-servo/logic.ts') {
    source = source.replace("from '../../protocol-handlers/index'", "from '../../protocol-handlers/pwm-device'");
  }
  const js = source.replace(/from\s+(['"])(\.[^'"]+)\1/g, (m, q, spec) =>
    /\.ts$|\.json$|\.js$/.test(spec) ? m : `from ${q}${spec}.ts${q}`);
  fs.writeFileSync(dest, js);
}
fs.writeFileSync(path.join(tempRoot, 'package.json'), '{"type":"module"}\n');

const load = async (rel, name) => {
  const mod = await import(pathToFileURL(path.join(tempRoot, rel)).href);
  return mod[name];
};

const manifestOf = (folder) =>
  JSON.parse(fs.readFileSync(path.join(src, 'components', folder, 'manifest.json'), 'utf8'));

const make = async (folder, cls, attrs = {}, id = `${folder}_1`) => {
  const Klass = await load(`components/${folder}/logic.ts`, cls);
  const manifest = manifestOf(folder);
  const inst = new Klass(id, { ...manifest, attrs: { ...(manifest.attrs || {}), ...attrs } });
  return { inst, id };
};

/** Fake AnalogSolverLike recording every call; set() throws on unknown
 * elements like the real solver. */
class FakeAnalogSolver {
  constructor() {
    this.calls = [];
    this.elements = new Map();
  }
  add(type, name, a, b, value, extra) {
    const key = String(name).toUpperCase();
    const rec = { type, name: key, a, b, value, extra };
    this.calls.push(rec);
    this.elements.set(key, rec);
    return key;
  }
  set(name, value) {
    const key = String(name).toUpperCase();
    if (!this.elements.has(key)) throw new Error(`no analog element ${name}`);
    this.calls.push({ type: 'SET', name: key, value });
    this.elements.get(key).value = value;
    return value;
  }
  solve() { return {}; }
  voltage() { return 0; }
  current() { return 0; }
  charge() { return 0; }
  get kclResidual() { return 0; }
  /** Recorded values set() after the initial stamp, in order. */
  sets(name) {
    return this.calls.filter((c) => c.type === 'SET' && c.name === name.toUpperCase()).map((c) => c.value);
  }
}

// ---------------------------------------------------------------------------
// AnalogDevice (§6B)
// ---------------------------------------------------------------------------

test('resistor stamps R from attrs (manifest default 220) and onParamsChanged sets it', async () => {
  const { inst, id } = await make('openhw-resistor', 'ResistorLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  assert.equal(solver.calls.length, 1);
  const [call] = solver.calls;
  assert.equal(call.type, 'R');
  assert.equal(call.a, `${id}:p1`);
  assert.equal(call.b, `${id}:p2`);
  assert.equal(call.value, 220); // manifest attrs.value

  const { inst: inst470 } = await make('openhw-resistor', 'ResistorLogic', { value: '470' }, 'r470');
  inst470.stamp(solver);
  assert.equal(solver.calls.at(-1).value, 470);

  inst.onParamsChanged({ resistance: 1000 });
  assert.deepEqual(solver.sets(`${id}_R`), [1000]);
  assert.equal(inst.state.value, 1000);
});

test('diode stamps PWL D with legacy vdrop 0.7 / ron 0.01', async () => {
  const { inst, id } = await make('openhw-diode', 'DiodeLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  assert.equal(solver.calls.length, 1);
  const [call] = solver.calls;
  assert.equal(call.type, 'D');
  assert.equal(call.a, `${id}:A`);
  assert.equal(call.b, `${id}:C`);
  assert.deepEqual(call.extra, { vdrop: 0.7, ron: 0.01 });
});

test('npn stamps Q collector->emitter with base in extra.c/d', async () => {
  const { inst, id } = await make('openhw-npn-transistor', 'NPNTransistorLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  const [call] = solver.calls;
  assert.equal(call.type, 'Q');
  assert.equal(call.a, `${id}:C`);
  assert.equal(call.b, `${id}:E`);
  assert.equal(call.value, 100); // beta (legacy model is switch-only)
  assert.equal(call.extra.c, `${id}:B`);
  assert.equal(call.extra.d, `${id}:B`);
  assert.equal(call.extra.vbeOn, 0.6);
  assert.equal(call.extra.vceSat, 0.2);
});

test('battery stamps V + series R; onParamsChanged applies voltage and discharge curve', async () => {
  const { inst, id } = await make('openhw-battery', 'BatteryLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  assert.equal(solver.calls.length, 2);
  const [v, r] = solver.calls;
  assert.equal(v.type, 'V');
  assert.equal(v.a, `${id}:__src`);
  assert.equal(v.b, `${id}:GND`);
  assert.equal(v.value, 3.7); // nominalVoltage attr
  assert.equal(r.type, 'R');
  assert.equal(r.a, `${id}:VCC`);
  assert.equal(r.b, `${id}:__src`);
  assert.equal(r.value, 0.1); // solver-path ESR

  inst.onParamsChanged({ voltage: 4.1 });
  assert.deepEqual(solver.sets(`${id}_V`), [4.1]);
  inst.onParamsChanged({ chargeMah: 1000 }); // 1000/2000 -> 3.2 + 0.5 = 3.7
  assert.deepEqual(solver.sets(`${id}_V`), [4.1, 3.7]);
});

test('photoresistor stamps R via existing lux formula; onParamsChanged(lux) re-sets it', async () => {
  const { inst, id } = await make('openhw-photoresistor', 'PhotoresistorLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  const [call] = solver.calls;
  assert.equal(call.type, 'R');
  assert.equal(call.a, `${id}:p1`);
  assert.ok(Math.abs(call.value - 10000 * Math.pow(10 / 100, 0.7)) < 1e-6, `R=${call.value}`);
  inst.onParamsChanged({ lux: 10 });
  assert.deepEqual(solver.sets(`${id}_R`), [10000]); // 10000 * (10/10)^0.7
  assert.equal(inst.state.lux, 10);
});

test('ntc stamps fixed + NTC legs; onParamsChanged(temperature) follows calcResistance', async () => {
  const { inst, id } = await make('openhw-ntc-thermistor', 'NTCThermistorLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  assert.equal(solver.calls.length, 2);
  const [fixed, ntc] = solver.calls;
  assert.equal(fixed.type, 'R');
  assert.equal(fixed.value, 10000);
  assert.equal(fixed.a, `${id}:VCC`);
  assert.equal(fixed.b, `${id}:A0`);
  assert.equal(ntc.value, 10000); // calcResistance(25)
  assert.equal(ntc.a, `${id}:A0`);
  assert.equal(ntc.b, `${id}:GND`);
  inst.onParamsChanged({ temperature: 85 });
  assert.deepEqual(solver.sets(`${id}_R_NTC`), [inst.calcResistance(85)]);
  assert.ok(inst.calcResistance(85) < 10000);
});

test('photodiode stamps R from light; onParamsChanged(light) follows the conductance law', async () => {
  const { inst, id } = await make('openhw-photodiode', 'PhotodiodeLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  const [call] = solver.calls;
  assert.equal(call.type, 'R');
  assert.equal(call.a, `${id}:C`);
  assert.equal(call.b, `${id}:A`);
  assert.ok(Math.abs(call.value - 1e9) < 1, `R=${call.value}`); // dark: 1 / 1e-9 S leakage
  inst.onParamsChanged({ light: 100 });
  const [set] = solver.sets(`${id}_R`);
  assert.ok(Math.abs(set - 1000) < 0.01, `R=${set}`);
  assert.equal(inst.state.light, 100);
});

test('joystick stamps two-axis pots (4 R) + switch; onParamsChanged moves wipers', async () => {
  const { inst, id } = await make('openhw-analog-joystick', 'JoystickLogic');
  const solver = new FakeAnalogSolver();
  inst.stamp(solver);
  assert.equal(solver.calls.length, 5);
  const byName = Object.fromEntries(solver.calls.map((c) => [c.name, c]));
  assert.equal(byName[`${id}_RX_TOP`.toUpperCase()].value, 5000); // x=0.5
  assert.equal(byName[`${id}_RX_WIPER`.toUpperCase()].value, 5000);
  assert.equal(byName[`${id}_RY_TOP`.toUpperCase()].value, 5000); // y=0.5
  assert.equal(byName[`${id}_SW`.toUpperCase()].type, 'SW');
  assert.equal(byName[`${id}_SW`.toUpperCase()].value, 0);
  inst.onParamsChanged({ x: 1 });
  assert.deepEqual(solver.sets(`${id}_RX_TOP`), [0.1]); // clamped >= 0.1 like getMnaStamps
  assert.deepEqual(solver.sets(`${id}_RX_WIPER`), [10000]);
  assert.equal(inst.state.x, 1);
});

// ---------------------------------------------------------------------------
// PhysicsDevice (§6C)
// ---------------------------------------------------------------------------

test('servo step() slews toward the PWM target at 500 deg/s; torqueInfo shape', async () => {
  const { inst } = await make('openhw-servo', 'ServoLogic');
  inst.onPWMSignal('PWM', 50, 0.5, 1472); // (1472-544)*180/1856 = 90 deg
  const elec = { voltage: () => 5 };
  inst.step(0, elec);
  assert.equal(inst.state.angle, 0);
  inst.step(100_000, elec); // 100 ms * 500 deg/s = 50 deg
  assert.equal(inst.state.angle, 50);
  let info = inst.torqueInfo();
  assert.deepEqual(Object.keys(info).sort(), ['speedRadS', 'torqueNm']);
  assert.equal(info.torqueNm, 0); // no load model in ServoLogic (documented)
  assert.ok(Math.abs(info.speedRadS - 500 * Math.PI / 180) < 1e-12);
  inst.step(1_000_000, elec); // overshoot request clamps at target
  assert.equal(inst.state.angle, 90);
  info = inst.torqueInfo();
  assert.equal(info.speedRadS, 0);
});

test('motor step() back-EMF integration preserves legacy speed behaviour', async () => {
  const { inst } = await make('openhw-motor', 'MotorLogic');
  const fwd = { voltage: (pin) => (pin === '1' ? 5 : 0) };
  inst.step(16_000, fwd); // dtMs=16, factor 0.8, drive (5-0)/5 = 1
  assert.equal(inst.state.speed, 0.8);
  let info = inst.torqueInfo();
  assert.deepEqual(Object.keys(info).sort(), ['speedRadS', 'torqueNm']);
  assert.ok(Math.abs(info.torqueNm - 0.05) < 1e-12); // driveError 1 * 0.05 stall scale
  for (let i = 0; i < 40; i++) inst.step(16_000, fwd);
  const fullRadS = 2 * Math.PI * 6000 / 60;
  info = inst.torqueInfo();
  assert.ok(Math.abs(info.speedRadS / fullRadS - 1) < 1e-3,
    `normalized speed=${info.speedRadS / fullRadS}`);
  // Reverse drive goes negative; deadband decays to 0.
  const rev = { voltage: (pin) => (pin === '2' ? 5 : 0) };
  for (let i = 0; i < 40; i++) inst.step(16_000, rev);
  info = inst.torqueInfo();
  assert.ok(info.speedRadS / fullRadS < -0.99, `normalized speed=${info.speedRadS / fullRadS}`);
  const idle = { voltage: () => 0 };
  for (let i = 0; i < 60; i++) inst.step(16_000, idle);
  assert.ok(Math.abs(inst.torqueInfo().speedRadS) < 1e-6);
});

// ---------------------------------------------------------------------------
// HostProvider (§6E)
// ---------------------------------------------------------------------------

const CAPS = ['camera', 'network', 'location', 'audio', 'usb', 'files'];

test('null providers: every capability present but unavailable, invoke never throws', async () => {
  const mod = await import(pathToFileURL(path.join(tempRoot, 'core/host-providers.ts')).href);
  const providers = mod.createNullProviders();
  for (const cap of CAPS) {
    assert.ok(providers[cap], `${cap} provider present`);
    assert.equal(providers[cap].capability, cap);
    assert.equal(providers[cap].available(), false, `${cap} unavailable`);
    assert.equal(providers[cap].invoke('anything', { x: 1 }), null);
    assert.equal(providers[cap].invoke(), null);
  }
});

test('browser providers report available only for injected APIs', async () => {
  const mod = await import(pathToFileURL(path.join(tempRoot, 'core/host-providers.ts')).href);
  const none = mod.createBrowserProviders({});
  for (const cap of CAPS) assert.equal(none[cap].available(), false, `${cap} unavailable with no env`);

  const stream = { fake: 'stream' };
  class FakeWS { constructor(url, protocols) { this.url = url; this.protocols = protocols; } }
  class FakeAudioCtx { constructor() { this.sampleRate = 48000; } }
  const env = {
    camera: { getUserMedia: async () => stream },
    webSocket: FakeWS,
    location: { getCurrentPosition: (ok) => ok({ coords: { latitude: 1, longitude: 2 } }) },
    audioContext: FakeAudioCtx,
    serial: { requestPort: async (opts) => ({ port: opts }) },
    opfs: { getDirectory: async () => ({ kind: 'directory' }) },
  };
  const providers = mod.createBrowserProviders(env);
  for (const cap of CAPS) assert.equal(providers[cap].available(), true, `${cap} available with fake`);

  assert.equal(await providers.camera.invoke('capture', { video: true }), stream);
  const socket = providers.network.invoke('connect', 'ws://example.invalid');
  assert.ok(socket instanceof FakeWS);
  assert.equal(socket.url, 'ws://example.invalid');
  assert.deepEqual(await providers.location.invoke('getCurrentPosition'),
    { coords: { latitude: 1, longitude: 2 } });
  assert.ok(providers.audio.invoke('createContext') instanceof FakeAudioCtx);
  assert.deepEqual(await providers.usb.invoke('requestPort', { baudRate: 115200 }),
    { port: { baudRate: 115200 } });
  assert.deepEqual(await providers.files.invoke('getDirectory'), { kind: 'directory' });

  // Partial injection: only the injected capability reports available.
  const partial = mod.createBrowserProviders({ camera: env.camera });
  assert.equal(partial.camera.available(), true);
  assert.equal(partial.network.available(), false);
  assert.equal(partial.network.invoke('connect', 'ws://x'), null);
});

// ---------------------------------------------------------------------------
// AudioSink (§9.10)
// ---------------------------------------------------------------------------

function fakeAudioCtx(state = 'running') {
  const started = [];
  const buffers = [];
  const gains = [];
  const ctx = {
    sampleRate: 48000,
    currentTime: 10,
    state,
    destination: { name: 'destination' },
    resume() { this.state = 'running'; return Promise.resolve(); },
    createBuffer(channels, length, rate) {
      const buf = {
        channels, rate, data: new Float32Array(length),
        getChannelData() { return this.data; },
      };
      buffers.push(buf);
      return buf;
    },
    createBufferSource() {
      return {
        buffer: null,
        connectedTo: null,
        when: null,
        connect(dest) { this.connectedTo = dest; },
        start(when) { this.when = when; started.push(this); },
      };
    },
    createGain() {
      const gain = { gain: { value: 1 }, connectedTo: null, connect(dest) { this.connectedTo = dest; } };
      gains.push(gain);
      return gain;
    },
  };
  return { ctx, started, buffers, gains };
}

test('NullAudioSink and context-less WebAudioSink never throw', async () => {
  const { NullAudioSink, WebAudioSink } =
    await import(pathToFileURL(path.join(tempRoot, 'core/audio-sink.ts')).href);
  const nullSink = new NullAudioSink();
  nullSink.push(new Int16Array([1, -1]), 44100);
  nullSink.setGain(0.5);
  for (const absent of [null, undefined]) {
    const sink = new WebAudioSink(absent);
    sink.push(new Int16Array([1000, -1000]), 8000);
    sink.setGain(2);
    sink.push(new Int16Array(0), 8000);
    sink.push(new Int16Array([1]), 0);
  }
});

test('WebAudioSink schedules resample-free chunks through the gain node', async () => {
  const { WebAudioSink } =
    await import(pathToFileURL(path.join(tempRoot, 'core/audio-sink.ts')).href);
  const { ctx, started, buffers, gains } = fakeAudioCtx('running');
  const sink = new WebAudioSink(ctx);
  sink.setGain(0.25);
  assert.equal(gains[0].gain.value, 0.25);

  sink.push(Int16Array.from([16384, -16384, 0]), 8000);
  assert.equal(buffers.length, 1);
  assert.equal(buffers[0].rate, 8000);
  assert.deepEqual([...buffers[0].data], [0.5, -0.5, 0]);
  assert.equal(started.length, 1);
  assert.equal(started[0].when, 10); // max(currentTime, nextStart=0)
  assert.equal(started[0].connectedTo, gains[0]);

  sink.push(Int16Array.from([8192]), 8000); // back-to-back after chunk 1
  assert.equal(started[1].when, 10 + 3 / 8000);

  // Suspended context: resume is attempted, nothing throws.
  const susp = fakeAudioCtx('suspended');
  const suspSink = new WebAudioSink(susp.ctx);
  suspSink.push(Int16Array.from([100]), 8000);
  assert.equal(susp.ctx.state, 'running');
  assert.equal(susp.started.length, 1);
});

// ---------------------------------------------------------------------------
// FirmwareTarget (§9.9)
// ---------------------------------------------------------------------------

test('Uno firmwareArtifacts() is the honest null seam default (FE owns transport)', async () => {
  const { inst } = await make('openhw-arduino-uno', 'UnoLogic');
  assert.equal(typeof inst.firmwareArtifacts, 'function');
  assert.equal(inst.firmwareArtifacts(), null);
});

test.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
