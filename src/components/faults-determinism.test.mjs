// Phase 3C fault-model + determinism proof (catalog §9.7/§9.8).
// Node --test style mirrors new-components.test.mjs: node executes the real
// TS sources with type transformation; the small mirror below only appends
// `.ts` to relative import specifiers so the same extensionless imports Vite
// resolves also resolve in `node --test`. Scratch lives under
// <repo>/.tmp-vitest (AGENTS.md: no /tmp scratch).
//
// PROOF SCOPE (honest limits):
//   component-level only — BME280Logic + MCP3008Logic driven through their
//   real protocol entry points with a fake ComponentContext. This does NOT
//   prove full-runner determinism (no guest sketch, engine, or runner tick
//   loop is involved) and does NOT exercise ctx.rng(): neither reference
//   component consumes rng(), so the "different seed ⇒ different run"
//   assertion is inapplicable here — instead we assert seed-INDEPENDENCE
//   for these two models, same-seed-twice equality, and fault on/off
//   divergence. Runner-side seed wiring is proven FE-side (avr-runner.ts
//   AvrEngineAdapter mulberry32 + setSeed + contextFor, verified by read).
//   Fault gates never use ctx.rng()/Math.random() by design (descriptor-
//   seeded LCG in the reference logics; hash-of-counter in fault-model).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = process.cwd();
const src = path.join(repo, 'src');
const scratchParent = path.join(repo, '.tmp-vitest');
fs.mkdirSync(scratchParent, { recursive: true });
const tempRoot = fs.mkdtempSync(path.join(scratchParent, 'faults-determinism-'));
const files = [
  'core/fault-model.ts',
  'components/BaseComponent.ts',
  'components/bridge-drive.ts',
  'protocol-handlers/i2c-device.ts',
  'protocol-handlers/spi-device.ts',
  'components/openhw-bme280/logic.ts',
  'components/openhw-mcp3008/logic.ts',
];
for (const rel of files) {
  const dest = path.join(tempRoot, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const source = fs.readFileSync(path.join(src, rel), 'utf8');
  const js = source.replace(/from\s+(['"])(\.[^'"]+)\1/g, (m, q, spec) =>
    /\.ts$|\.json$|\.js$/.test(spec) ? m : `from ${q}${spec}.ts${q}`);
  fs.writeFileSync(dest, js);
}
fs.writeFileSync(path.join(tempRoot, 'package.json'), '{"type":"module"}\n');

const load = async (rel, name) => {
  const mod = await import(pathToFileURL(path.join(tempRoot, rel)).href);
  return mod[name];
};
const loadAll = async (rel) => import(pathToFileURL(path.join(tempRoot, rel)).href);

// mulberry32 — identical algorithm to the FE AvrEngineAdapter rng (avr-runner.ts).
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    let t = (state = (state + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fake ComponentContext (catalog §5 headless default): no-op engine adapter,
// rng from the test-local mulberry32. Neither reference component reads
// ctx.rng() today (proven by the seed-independence assert below).
function makeCtx(seed) {
  let rng = mulberry32(seed);
  return {
    engine: {
      capabilities: () => ['gpio', 'i2c', 'spi', 'pwm'],
      drivePin: () => {},
      nowCycles: () => 0,
      nowUs: () => 0,
      schedule: () => {},
    },
    netOf: () => null,
    peers: () => [],
    rng: () => rng(),
    setSeed: (s) => { rng = mulberry32(s); },
  };
}

const manifestOf = (folder) =>
  JSON.parse(fs.readFileSync(path.join(src, 'components', folder, 'manifest.json'), 'utf8'));

async function makeBme(attrs = {}) {
  const Klass = await load('components/openhw-bme280/logic.ts', 'BME280Logic');
  const manifest = manifestOf('openhw-bme280');
  const inst = new Klass('bme280_fault_1', { ...manifest, attrs: { ...manifest.attrs, ...attrs } });
  inst.init(makeCtx(42));
  return inst;
}

async function makeMcp(attrs = {}) {
  const Klass = await load('components/openhw-mcp3008/logic.ts', 'MCP3008Logic');
  const manifest = manifestOf('openhw-mcp3008');
  const inst = new Klass('mcp3008_fault_1', { ...manifest, attrs: { ...manifest.attrs, ...attrs } });
  inst.init(makeCtx(42));
  return inst;
}

// Standard MCP3008 framing via the real received/exchange entry points:
// start byte, then SGL/CH1 control byte, then the two result bytes.
function mcpTransfer(inst) {
  inst.onCSAssert();
  inst.onSPIByteReceived(0x01, 0);
  inst.onSPIByteReceived(0x90, 1); // SGL=1, CH1
  return [inst.onSPIByteExchange(0x00, 1), inst.onSPIByteExchange(0x00, 2)];
}

test('fault-model: validation, clamps, deterministic gates, pure helpers', async () => {
  const fm = await loadAll('core/fault-model.ts');
  // Rejections: non-object, unknown kind, invalid durationCycles.
  assert.equal(fm.validateFault(null), null);
  assert.equal(fm.validateFault([{ kind: 'nack-storm' }]), null);
  assert.equal(fm.validateFault({ kind: 'bogus' }), null);
  assert.equal(fm.validateFault({ kind: 'nack-storm', durationCycles: 0 }), null);
  assert.equal(fm.validateFault({ kind: 'nack-storm', durationCycles: Number.NaN }), null);
  // Clamps + drops: rate clamped per kind, empty pin dropped, duration floored.
  assert.deepEqual(
    fm.validateFault({ kind: 'nack-storm', rate: 1.7, pin: 'SDA', durationCycles: 12.9 }),
    { kind: 'nack-storm', pin: 'SDA', rate: 1, durationCycles: 12 },
  );
  assert.equal(fm.validateFault({ kind: 'corrupt-byte', rate: -0.2 }).rate, 0);
  assert.equal(fm.validateFault({ kind: 'clock-drift', rate: -2 }).rate, -0.9);
  assert.equal(fm.validateFault({ kind: 'stuck-at', pin: '' }).pin, undefined);
  // shouldTrigger: extremes are counter-independent; mid-rate is a stable
  // deterministic sequence with both outcomes present.
  const always = { kind: 'nack-storm', rate: 1 };
  const never = { kind: 'nack-storm', rate: 0 };
  for (let c = 1; c <= 50; c++) {
    assert.equal(fm.shouldTrigger(always, c), true);
    assert.equal(fm.shouldTrigger(never, c), false);
  }
  const half = { kind: 'nack-storm', rate: 0.5 };
  const seq = Array.from({ length: 200 }, (_, i) => fm.shouldTrigger(half, i + 1));
  assert.deepEqual(seq, Array.from({ length: 200 }, (_, i) => fm.shouldTrigger(half, i + 1)));
  assert.ok(seq.some(Boolean) && seq.some((v) => !v), 'rate 0.5 gate produces both outcomes');
  // Descriptor-seeded LCG streams replay exactly; different rate ⇒ different seed.
  const stream = (fault) => { const next = fm.createFaultLcg(fault); return Array.from({ length: 20 }, () => next()); };
  assert.deepEqual(stream(half), stream({ kind: 'nack-storm', rate: 0.5 }));
  assert.notDeepEqual(stream(half), stream({ kind: 'nack-storm', rate: 0.6 }));
  assert.equal(fm.faultSeed(half), fm.faultSeed({ kind: 'nack-storm', rate: 0.5 }));
  assert.notEqual(fm.faultSeed(half), fm.faultSeed({ kind: 'nack-storm', rate: 0.6 }));
  // Pure application helpers.
  assert.equal(fm.applyStuckPin(3.3, 5.0), 5.0);
  assert.equal(fm.applyStuckPin(3.3, Number.NaN), 0);
  assert.equal(fm.STUCK_AT_HIGH_VOLTS, 5.0);
  for (let bit = 0; bit < 8; bit++) {
    const flipped = fm.corruptByte(0xa5, bit);
    const xor = flipped ^ 0xa5;
    assert.ok(xor !== 0 && (xor & (xor - 1)) === 0, `corruptByte flips exactly one bit (bit ${bit})`);
  }
  assert.equal(fm.driftedCycles(1000, 0.1), 1100);
  assert.equal(fm.driftedCycles(1000, -0.1), 900);
  assert.equal(fm.driftedCycles(1000, 5), 1900); // clamped to +0.9
  assert.equal(fm.driftedCycles(1000, Number.NaN), 1000);
  assert.equal(fm.isFaultExpired({ kind: 'nack-storm', durationCycles: 5 }, 5), false);
  assert.equal(fm.isFaultExpired({ kind: 'nack-storm', durationCycles: 5 }, 6), true);
  assert.equal(fm.isFaultExpired({ kind: 'nack-storm' }, 1e9), false);
  assert.equal(fm.effectiveRate({ kind: 'nack-storm' }), 1);
  assert.equal(fm.effectiveRate({ kind: 'clock-drift' }), 0);
});

test('BaseComponent: stuck-pin/stuck-at plumbing on getPin/setPin only', async () => {
  // stuck-at: reads HIGH (5.0 convention), writes swallowed, other pins free,
  // legacy getPinVoltage bypasses (documented pre-v1-path limit), clear recovers.
  const a = await makeBme();
  a.setPin('SDA', 0);
  a.injectFault({ kind: 'stuck-at', pin: 'SDA' });
  assert.equal(a.getPin('SDA'), 5.0);
  a.setPin('SDA', 0); // swallowed
  assert.equal(a.getPin('SDA'), 5.0);
  assert.equal(a.getPinVoltage('SDA'), 0); // legacy accessor: stored value untouched
  a.setPin('SDO', 3.3);
  assert.equal(a.getPin('SDO'), 3.3);
  a.clearFault();
  assert.equal(a._activeFault, null);
  a.setPin('SDA', 1.2);
  assert.equal(a.getPin('SDA'), 1.2);

  // stuck-pin: frozen at the voltage held at inject time; stored value never moves.
  const b = await makeBme();
  b.setPin('SDA', 2.0);
  b.injectFault({ kind: 'stuck-pin', pin: 'SDA' });
  b.setPin('SDA', 0);
  assert.equal(b.getPin('SDA'), 2.0);
  b.clearFault();
  assert.equal(b.getPin('SDA'), 2.0);

  // Counter + counter-based durationCycles expiry on the pin path.
  const c = await makeBme();
  c.pins.SDA.voltage = 0.7; // direct legacy store, as a runner/comm peer would
  c.injectFault({ kind: 'stuck-at', pin: 'SDA', durationCycles: 2 });
  assert.equal(c._faultCounter, 0);
  assert.equal(c.getPin('SDA'), 5.0); // event 1
  assert.equal(c.getPin('SDA'), 5.0); // event 2
  assert.equal(c.getPin('SDA'), 0.7); // event 3 > duration: expired, stored value readable
  assert.equal(c._activeFault, null);

  // Invalid descriptors are ignored (previous fault unchanged); rate clamped.
  const d = await makeBme();
  d.injectFault({ kind: 'bogus', pin: 'SDA' });
  assert.equal(d._activeFault, null);
  d.injectFault({ kind: 'nack-storm', rate: 1.7 });
  assert.equal(d._activeFault.rate, 1);
  d.injectFault({ kind: 'nack-storm', durationCycles: 0 });
  assert.equal(d._activeFault.kind, 'nack-storm'); // rejected, prior fault kept
  d.clearFault();
  assert.equal(d._activeFault, null);
});

test('BME280 nack-storm lifecycle: inject → NACKs → clear → recovered reads', async () => {
  const inst = await makeBme();
  assert.equal(inst.onI2CStart(0x76, false), true);
  assert.equal(inst.onI2CStart(0x76, true), true);
  inst.injectFault({ kind: 'nack-storm', rate: 1 });
  assert.equal(inst.onI2CStart(0x76, false), false);
  assert.equal(inst.onI2CStart(0x76, true), false);
  inst.clearFault();
  assert.equal(inst.onI2CStart(0x76, true), true);
  assert.equal(inst.onI2CReadRequest(0xd0, 1)[0], 0x60); // chip ID recovered

  // Sync-state divergence at rate 1: a NACKed read never fills lastReadData.
  const clean = await makeBme();
  clean.onI2CStart(0x76, true);
  const stormed = await makeBme();
  stormed.injectFault({ kind: 'nack-storm', rate: 1 });
  assert.equal(stormed.onI2CStart(0x76, true), false);
  assert.notDeepEqual(stormed.getSyncState(), clean.getSyncState());
});

test('MCP3008 corrupt-byte lifecycle: inject → single-bit flips → clear → exact bytes', async () => {
  const inst = await makeMcp({ ch1: '2.5', vref: '5' });
  assert.deepEqual(mcpTransfer(inst), [128, 0]); // code 512: 512>>2=128, low bits 0
  inst.injectFault({ kind: 'corrupt-byte', rate: 1 });
  const corrupted = mcpTransfer(inst);
  assert.equal(inst.getCode(), 512); // wire-only fault: true conversion unchanged
  for (const [got, want] of [[corrupted[0], 128], [corrupted[1], 0]]) {
    const xor = got ^ want;
    assert.ok(xor !== 0 && (xor & (xor - 1)) === 0, `exactly one flipped bit (got ${got}, want ${want})`);
  }
  inst.clearFault();
  assert.deepEqual(mcpTransfer(inst), [128, 0]);

  // Device-side sync state is identical fault-on vs fault-off (corruption is
  // on the returned byte only) — transfer bytes above are the observable.
  const clean = await makeMcp({ ch1: '2.5', vref: '5' });
  mcpTransfer(clean);
  mcpTransfer(inst);
  assert.deepEqual(inst.getSyncState(), clean.getSyncState());
});

test('determinism proof: same seed+fault+inputs twice ⇒ identical outcomes and sync state', async () => {
  const runScenario = async (seed, withFault) => {
    const bme = await makeBme();
    bme.init(makeCtx(seed));
    const mcp = await makeMcp({ ch1: '2.5', vref: '5' });
    mcp.init(makeCtx(seed));
    if (withFault) {
      bme.injectFault({ kind: 'nack-storm', rate: 0.5 });
      mcp.injectFault({ kind: 'corrupt-byte', rate: 0.5 });
    }
    bme.update(0);
    const acks = [];
    for (let i = 0; i < 20; i++) acks.push(bme.onI2CStart(0x76, i % 2 === 0));
    bme.update(160_000);
    const frames = [];
    for (let t = 0; t < 10; t++) frames.push(mcpTransfer(mcp));
    return { acks, frames, bmeSync: bme.getSyncState(), mcpSync: mcp.getSyncState() };
  };

  const run1 = await runScenario(42, true);
  const run2 = await runScenario(42, true);
  assert.deepEqual(run2, run1); // bit-exact replay from reset (fresh instances)

  const faultOff = await runScenario(42, false);
  assert.ok(faultOff.acks.every(Boolean));
  assert.notDeepEqual(run1.acks, faultOff.acks); // NACK storm is observable
  assert.notDeepEqual(run1.frames, faultOff.frames); // corruption is observable

  // Neither reference component consumes ctx.rng(), so a different seed must
  // NOT change anything (seed-independence). The different-seed-differs proof
  // belongs to a component that actually consumes rng() — none exists in
  // this harness; claiming it here would be false (see header scope note).
  const otherSeed = await runScenario(7, true);
  assert.deepEqual(otherSeed, run1);

  // Reset-reuse: reset() restores the init snapshot; re-driving the same
  // START sequence reproduces the same sync state. (Faults are NOT cleared
  // by reset() — runner-owned lifecycle, fault-model.ts header point 2.)
  const bme = await makeBme();
  const drive = () => {
    bme.onI2CStart(0x76, true);
    bme.onI2CStart(0x76, false);
    bme.onI2CStart(0x76, true);
    return bme.getSyncState();
  };
  const firstSync = drive();
  bme.reset();
  assert.deepEqual(drive(), firstSync);
});

test.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
