// Conformance checks for the frozen v1 contract (core/types.ts +
// core/manifest-validate.ts + protocol-handlers/shims.ts).
//
// Loading approach mirrors src/components/new-components.test.mjs: Node 22
// executes the real TypeScript sources with type stripping; the small
// mirror below only appends `.ts` to relative import specifiers so the
// same extensionless imports Vite resolves also resolve in `node --test`.
// Two extra mirror-only rewrites are required for strip-only loading
// (production sources are untouched; the mirror is a throwaway copy):
//   1. type-only named bindings (interfaces exported by mirrored files)
//      are pruned from value imports — strip-only mode otherwise fails
//      to link them (esbuild/Vite elide them by usage, Node does not).
//   2. parameter-property constructors with empty bodies (the protocol
//      *BusFramer helpers) are lowered to explicit `this.x = x;`
//      assignments — parameter properties are not erasable syntax.
// Scratch root is <repo>/.tmp-vitest (workspace no-/tmp rule), not os.tmpdir().
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = path.join(repo, 'src');
const scratchRoot = path.join(repo, '.tmp-vitest');
fs.mkdirSync(scratchRoot, { recursive: true });
const tempRoot = fs.mkdtempSync(path.join(scratchRoot, 'conformance-'));

// Minimal mirrored set: BaseComponent (+ its WasmComponent/neopixel glue
// chain, pulled in transitively by shims.ts), the manifest validator, and
// the protocol devices shims.ts imports. core/types+extensions are
// type-only at runtime but mirrored so `import type` specifiers resolve
// identically if a future Node mode tries to load them.
const files = [
  'components/BaseComponent.ts',
  'components/WasmComponent.ts',
  'components/openhw-neopixel-matrix/glue.ts',
  'core/types.ts',
  'core/extensions.ts',
  'core/manifest-validate.ts',
  'protocol-handlers/i2c-device.ts',
  'protocol-handlers/spi-device.ts',
  'protocol-handlers/uart-device.ts',
  'protocol-handlers/onewire-device.ts',
  'protocol-handlers/pwm-device.ts',
  'protocol-handlers/pulse-device.ts',
  'protocol-handlers/neopixel-device.ts',
  'protocol-handlers/i2s-device.ts',
  'protocol-handlers/shims.ts',
];

const rawByRel = new Map(files.map((rel) => [rel, fs.readFileSync(path.join(src, rel), 'utf8')]));
// Names exported purely as types by some mirrored file (interfaces/type
// aliases); value imports binding them are pruned in the mirror only.
const typeOnlyNames = new Set();
for (const source of rawByRel.values()) {
  for (const m of source.matchAll(/export\s+(?:interface|type)\s+([A-Za-z_$][\w$]*)/g)) {
    typeOnlyNames.add(m[1]);
  }
}

function pruneTypeOnlyImports(source) {
  return source.replace(
    /(^|\n)([ \t]*import\s+)(?!type\b)([^'"]*?)\{([\s\S]*?)\}(\s*from\s+['"][^'"]+['"];?)/g,
    (whole, bol, head, _before, names, tail) => {
      const keep = names.split(',')
        .map((p) => p.trim())
        .filter((p) => p && !p.startsWith('type ') &&
          !typeOnlyNames.has(p.split(/\s+as\s+/)[0].trim()));
      return keep.length ? `${bol}${head}{ ${keep.join(', ')} }${tail}` : bol;
    });
}

function lowerParamPropertyConstructors(source) {
  let result = '';
  let i = 0;
  for (;;) {
    const m = /constructor\s*\(/.exec(source.slice(i));
    if (!m) { result += source.slice(i); break; }
    const start = i + m.index;
    const paren = source.indexOf('(', start);
    let depth = 0;
    let j = paren;
    for (; j < source.length; j++) {
      if (source[j] === '(') depth++;
      else if (source[j] === ')') { depth--; if (depth === 0) break; }
    }
    const params = source.slice(paren + 1, j);
    let k = j + 1;
    while (k < source.length && /\s/.test(source[k])) k++;
    if (source.slice(k, k + 2) !== '{}') { result += source.slice(i, j + 1); i = j + 1; continue; }
    // Split params at top-level commas (types here carry no nested commas
    // beyond balanced <>/{} defaults).
    const parts = [];
    let level = 0;
    let cur = '';
    for (const ch of params) {
      if (ch === '<' || ch === '{' || ch === '[') level++;
      else if (ch === '>' || ch === '}' || ch === ']') level--;
      if (ch === ',' && level === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    if (cur.trim()) parts.push(cur);
    const cleaned = [];
    const assigns = [];
    for (const p of parts) {
      const pm = /^\s*(private|public|protected)?\s*(readonly\s+)?([A-Za-z_$][\w$]*)([\s\S]*)$/.exec(p);
      if (!pm) { cleaned.push(p.trim()); continue; }
      cleaned.push((pm[3] + pm[4]).trim());
      if (pm[1]) assigns.push(`this.${pm[3]} = ${pm[3]};`);
    }
    if (!assigns.length) { result += source.slice(i, j + 1); i = j + 1; continue; }
    result += source.slice(i, start);
    result += `constructor(${cleaned.join(', ')}) { ${assigns.join(' ')} }`;
    i = k + 2;
  }
  return result;
}

for (const [rel, source] of rawByRel) {
  const dest = path.join(tempRoot, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let js = source.replace(/from\s+(['"])(\.[^'"]+)\1/g, (m, q, spec) =>
    /\.ts$|\.json$|\.js$/.test(spec) ? m : `from ${q}${spec}.ts${q}`);
  js = pruneTypeOnlyImports(js);
  js = lowerParamPropertyConstructors(js);
  fs.writeFileSync(dest, js);
}
fs.writeFileSync(path.join(tempRoot, 'package.json'), '{"type":"module"}\n');

const load = async (rel, name) => {
  const mod = await import(pathToFileURL(path.join(tempRoot, rel)).href);
  return name ? mod[name] : mod;
};

// ── (1) IComponent surface over a minimal real subclass ────────────────────

test('minimal BaseComponent subclass satisfies the IComponent surface; reset restores the snapshot', async () => {
  const BaseComponent = await load('components/BaseComponent.ts', 'BaseComponent');

  class Probe extends BaseComponent {
    constructor(id, manifest) {
      super(id, manifest);
      this.state.count = 0;
      this.state.level = 'idle';
    }
    update(ctx) {
      // Accepts the v1 StepContext object (and tolerates the legacy
      // positional cycle count, as BaseComponent.update does).
      this.state.lastCycles = (ctx && typeof ctx === 'object') ? ctx.cycles : ctx;
    }
  }

  const manifest = {
    type: 'conformance-probe',
    apiVersion: 1,
    capabilities: ['gpio'],
    pins: [{ id: 'OUT', type: 'output' }, { id: 'IN', type: 'input' }],
    attrs: {},
  };
  const inst = new Probe('probe_1', manifest);

  assert.equal(inst.id, 'probe_1');
  assert.equal(inst.type, 'conformance-probe');
  for (const method of ['init', 'reset', 'destroy', 'getPin', 'setPin', 'capabilities', 'update']) {
    assert.equal(typeof inst[method], 'function', `IComponent.${method} must be callable`);
  }

  // init(ctx) with a headless-shaped context; must be idempotent-safe.
  const ctx = {
    engine: {
      capabilities: () => ['gpio'],
      drivePin: () => {},
      nowCycles: () => 0,
      nowUs: () => 0,
      schedule: () => {},
    },
    netOf: (pin) => (pin === 'OUT' ? '13' : null),
    peers: () => [],
    rng: () => 0.5,
  };
  inst.init(ctx);
  inst.setPin('OUT', 3.3);
  assert.equal(inst.getPin('OUT'), 3.3);
  assert.equal(inst.getPinVoltage('OUT'), 3.3); // legacy accessor sees the same pin record
  inst.state.count = 99;
  inst.state.level = 'hot';
  inst.state.extra = 'must be deleted by reset';

  inst.init(ctx); // second init must not recapture the mutated state as power-on
  inst.update({ cycles: 4242, dtUs: 265, wires: new Map(), peers: [] });
  assert.equal(inst.state.lastCycles, 4242);

  inst.reset();
  assert.equal(inst.getPin('OUT'), 0, 'reset clears pin voltages to power-on');
  assert.equal(inst.state.count, 0, 'reset restores snapshot state');
  assert.equal(inst.state.level, 'idle');
  assert.ok(!('extra' in inst.state), 'reset deletes non-snapshot keys');
  assert.ok(!('lastCycles' in inst.state), 'snapshot predates update() bookkeeping');

  assert.deepEqual(inst.capabilities(), ['gpio'], 'manifest capabilities[] wins');

  inst.destroy();
  inst.destroy(); // idempotent no-throw
});

// ── (2) validateManifestV1 ─────────────────────────────────────────────────

test('validateManifestV1 accepts minimal v1, warns on legacy, rejects duplicate pin ids', async () => {
  const { validateManifestV1 } = await load('core/manifest-validate.ts');

  const v1 = {
    type: 'conformance-probe',
    apiVersion: 1,
    capabilities: ['gpio'],
    handlers: { gpio: { pin: 'OUT' } },
    pins: [{ id: 'OUT', type: 'output' }, { id: 'IN', type: 'input' }],
  };
  const ok = validateManifestV1(v1);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.warnings, []);

  const legacy = { ...v1 };
  delete legacy.apiVersion;
  const legacyResult = validateManifestV1(legacy);
  assert.equal(legacyResult.ok, true, 'legacy manifests keep validating (shim path)');
  assert.ok(legacyResult.warnings.some((w) => /apiVersion absent/.test(w)),
    `expected legacy warning, got ${JSON.stringify(legacyResult.warnings)}`);

  const dup = validateManifestV1({ ...v1, pins: [{ id: 'A' }, { id: 'A' }] });
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.some((e) => /duplicate pin id 'A'/.test(e)),
    `expected duplicate-pin error, got ${JSON.stringify(dup.errors)}`);

  const v2 = validateManifestV1({ ...v1, apiVersion: 2 });
  assert.equal(v2.ok, false, 'unsupported apiVersion is an error');
});

// ── (3) ProtocolHandler round-trip through the real I2C shim ───────────────

test('I2CProtocolShim attach/onTransfer round-trips over a fake legacy I2CProtocol handler', async () => {
  const I2CProtocol = await load('protocol-handlers/i2c-device.ts', 'I2CProtocol');
  const I2CProtocolShim = await load('protocol-handlers/shims.ts', 'I2CProtocolShim');

  class FakeI2CDevice extends I2CProtocol {
    constructor(id, manifest) {
      super(id, manifest);
      this.regs = { 0x00: 0xab, 0x01: 0xcd };
      this.lastWrite = null;
    }
    onI2CWriteRegister(reg, data) {
      this.lastWrite = [reg, [...data]];
      if (data.length) this.regs[reg] = data[0];
    }
    onI2CReadRequest(reg, count) {
      return Array.from({ length: count }, (_, i) => this.regs[reg + i] ?? 0xff);
    }
  }

  const fake = new FakeI2CDevice('fake_i2c_1', {
    type: 'conformance-fake-i2c',
    pins: [{ id: 'SDA' }, { id: 'SCL' }],
    attrs: { address: 0x40 },
  });
  assert.equal(fake.getI2CAddress(), 0x40);

  const shim = new I2CProtocolShim();
  assert.equal(shim.protocol, 'i2c');
  // Unbound shim: documented empty/NACK result, never throws.
  assert.deepEqual(shim.onTransfer({ op: 'read', reg: 0x00, count: 1 }), { ack: false, data: [] });

  shim.attach(fake);

  const write = shim.onTransfer({ op: 'write', reg: 0x02, data: [0x5a] });
  assert.deepEqual(write, { ack: true, data: [] });
  assert.deepEqual(fake.lastWrite, [0x02, [0x5a]], 'write commits through onI2CWriteRegister on STOP');

  const read = shim.onTransfer({ op: 'read', reg: 0x00, count: 2 });
  assert.deepEqual(read, { ack: true, data: [0xab, 0xcd] });

  const readBack = shim.onTransfer({ op: 'read', reg: 0x02, count: 1 });
  assert.deepEqual(readBack, { ack: true, data: [0x5a] }, 'read-back sees the shim-written register');

  const nack = shim.onTransfer({ op: 'read', addr: 0x41, reg: 0x00, count: 1 });
  assert.deepEqual(nack, { ack: false, data: [] }, 'foreign address NACKs');
});

// ── (4) EngineAdapter stub sanity ──────────────────────────────────────────

test('EngineAdapter stub: capabilities/drivePin/schedule/nowCycles behave per contract order', () => {
  const drives = [];
  let cycles = 1000;
  const scheduled = [];
  // Contract shape (core/types.ts EngineAdapter): schedule takes
  // (delayCycles, cb) — the adapter-side normalization of the legacy
  // _scheduleBoardCycles(cb, delayCycles) order.
  const adapter = {
    capabilities: () => ['gpio', 'i2c'],
    drivePin: (boardPin, high) => drives.push([boardPin, high]),
    readPin: (boardPin) => (boardPin === 'A0' ? 1.65 : null),
    nowCycles: () => cycles,
    nowUs: () => cycles / 16,
    schedule: (delayCycles, cb) => scheduled.push({ at: cycles + delayCycles, cb }),
    stepQuantum: (n) => { cycles += n; },
  };

  assert.deepEqual(adapter.capabilities(), ['gpio', 'i2c']);
  adapter.drivePin('13', true);
  adapter.drivePin('13', false);
  assert.deepEqual(drives, [['13', true], ['13', false]]);
  assert.equal(adapter.readPin('A0'), 1.65);
  assert.equal(adapter.readPin('ZZ'), null, 'unsamplable pin reads null, per contract');

  let fired = 0;
  adapter.schedule(160, () => { fired++; });
  const advanceTo = (target) => {
    cycles = target;
    for (let i = scheduled.length - 1; i >= 0; i--) {
      if (scheduled[i].at <= cycles) scheduled.splice(i, 1).forEach((s) => s.cb());
    }
  };
  advanceTo(1159);
  assert.equal(fired, 0, 'callback must not fire before its delay elapses');
  advanceTo(1160);
  assert.equal(fired, 1, 'callback fires once its delay has elapsed');
  assert.equal(adapter.nowCycles(), 1160);
  assert.equal(adapter.nowUs(), 1160 / 16);
  adapter.stepQuantum(40);
  assert.equal(adapter.nowCycles(), 1200, 'nowCycles is monotonic across stepQuantum');
});

test.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
