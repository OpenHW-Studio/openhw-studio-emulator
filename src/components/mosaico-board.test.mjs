import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');
const workDir = fs.mkdtempSync(path.join(repoRoot, '.tmp-vitest', 'mosaico-board-'));
const entryPath = path.join(workDir, 'entry.ts');
const bundlePath = path.join(workDir, 'bundle.mjs');

fs.writeFileSync(
  entryPath,
  [
    `export { validateManifestV1 } from ${JSON.stringify(path.join(repoRoot, 'src/core/manifest-validate.ts'))};`,
    `export { ESP32MosaicoLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/ESP32Mosaico/logic.ts'))};`,
    `export { CO5300Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-co5300/logic.ts'))};`,
    `export { CST9220Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-cst9220/logic.ts'))};`,
    `export { ES8311Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-es8311/logic.ts'))};`,
    `export { Logic as SpeakerLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-5w-speaker/logic.ts'))};`,
    `export { BMI270Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-bmi270/logic.ts'))};`,
    `export { BQ27220Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-bq27220/logic.ts'))};`,
    `export { SC101IOTLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-sc101iot/logic.ts'))};`,
    `export { MosaicoInteractLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-mosaico-interact/logic.ts'))};`,
  ].join('\n'),
);

execFileSync(
  esbuildBin,
  [entryPath, '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${bundlePath}`],
  { cwd: repoRoot, stdio: 'pipe' },
);

const mod = await import(pathToFileURL(bundlePath).href);
const {
  validateManifestV1,
  ESP32MosaicoLogic,
  CO5300Logic,
  CST9220Logic,
  ES8311Logic,
  SpeakerLogic,
  BMI270Logic,
  BQ27220Logic,
  SC101IOTLogic,
  MosaicoInteractLogic,
} = mod;

const loadManifest = (dir) =>
  JSON.parse(fs.readFileSync(path.join(repoRoot, 'src/components', dir, 'manifest.json'), 'utf8'));

const stubCtx = () => ({
  engine: {
    capabilities: () => ['gpio', 'i2c', 'spi', 'display', 'audio', 'pwm'],
    drivePin: () => {},
    nowCycles: () => 0,
    nowUs: () => 0,
    schedule: () => {},
  },
  netOf: () => null,
  peers: () => [],
  rng: () => 0.5,
});

test.after(() => {
  fs.rmSync(workDir, { recursive: true, force: true });
});

test('ESP-Mosaico + all 8 peripherals pass validateManifestV1 and IComponent lifecycle', () => {
  const specs = [
    ['ESP32Mosaico', ESP32MosaicoLogic],
    ['openhw-co5300', CO5300Logic],
    ['openhw-cst9220', CST9220Logic],
    ['openhw-es8311', ES8311Logic],
    ['openhw-5w-speaker', SpeakerLogic],
    ['openhw-bmi270', BMI270Logic],
    ['openhw-bq27220', BQ27220Logic],
    ['openhw-sc101iot', SC101IOTLogic],
    ['openhw-mosaico-interact', MosaicoInteractLogic],
  ];

  for (const [dir, Cls] of specs) {
    const manifest = loadManifest(dir);
    const res = validateManifestV1(manifest);
    assert.deepEqual(res.errors, [], `${dir} manifest errors: ${JSON.stringify(res.errors)}`);
    assert.deepEqual(res.warnings, [], `${dir} manifest warnings: ${JSON.stringify(res.warnings)}`);

    const inst = new Cls(`test_${dir}`, manifest);
    for (const fn of ['init', 'update', 'reset', 'destroy', 'getPin', 'setPin', 'capabilities']) {
      assert.equal(typeof inst[fn], 'function', `${dir} missing IComponent.${fn}()`);
    }
    inst.init(stubCtx());
    inst.update({ cycles: 1000, dtUs: 62.5, wires: new Map() }, [], [inst]);
    inst.reset();
    inst.destroy();
  }

  const boardManifest = loadManifest('ESP32Mosaico');
  assert.equal(boardManifest.group, 'Boards');
  assert.equal(boardManifest.board, true);
  assert.equal(boardManifest.apiVersion, 1);
  const pinIds = new Set(boardManifest.pins.map((p) => p.id));
  for (const required of ['EN', '0', '6', '9', '36', '40', '42', '43', '45', '50', '51', '52', '53', '55', '56', 'GND', 'GND.1', 'GND.2', '3V3', '5V']) {
    assert.ok(pinIds.has(required), `ESP32Mosaico missing pin ${required}`);
  }
});

test('ESP32MosaicoLogic composes all 8 internal peripherals, buses, AudioSink, and reset()', () => {
  const boardManifest = loadManifest('ESP32Mosaico');
  const board = new ESP32MosaicoLogic('mosaico1', boardManifest);
  board.init(stubCtx());

  for (const key of ['display', 'touch', 'codec', 'speaker', 'imu', 'gauge', 'camera', 'interact']) {
    assert.ok(board.getPeripheral(key), `missing internal peripheral ${key}`);
  }

  // AudioSink forwarding via ES8311 -> 5W Speaker
  const pushed = [];
  board.setAudioSink({
    push: (pcm, rate) => pushed.push({ len: pcm.length, rate }),
    setGain: () => {},
  });
  board.routeI2CWrite(0x19, 0x32, [0xbf]); // ES8311 0 dB
  board.codec.setPinVoltage('PA', 3.3);
  board.onI2SFrame(0, (32767 << 16) | 0, 16);
  board.update({ cycles: 1000, dtUs: 62.5, wires: new Map() }, [], [board]);
  assert.ok(pushed.length > 0 && pushed[0].len > 0, 'AudioSink received PCM from ES8311');

  // Internal I2C bus routing across Mosaico peripherals
  assert.deepEqual(board.routeI2CRead(0x69, 0x00, 1), [0x24]); // BMI270 chip id
  assert.deepEqual(board.routeI2CRead(0x19, 0xfd, 2), [0x83, 0x11]); // ES8311 id
  assert.deepEqual(board.routeI2CRead(0x50, 0x00, 3), [0x45, 0x53, 0x50]); // MosaicoInteract 'ESP'

  // Internal QSPI display (CO5300 SLPOUT + DISPON + 0x38 RAMWR RGB565 pixel)
  for (const cmd of [0x11, 0x29]) {
    board.onCSAssert();
    board.onSPIByteReceived(0x02);
    board.onSPIByteReceived(0x00);
    board.onSPIByteReceived(cmd);
    board.onSPIByteReceived(0x00);
    board.onCSDeassert();
  }
  board.onCSAssert();
  board.onSPIByteReceived(0x38);
  board.onSPIByteReceived(0x00);
  board.onSPIByteReceived(0x2c);
  board.onSPIByteReceived(0x00);
  board.onSPIByteReceived(0xf8);
  board.onSPIByteReceived(0x00);
  board.onCSDeassert();
  const dispSync = board.getSyncState();
  assert.equal(dispSync.display.displayOn, true);
  assert.equal(dispSync.vramWidth, 480);
  assert.equal(dispSync.vramHeight, 480);
  assert.ok(dispSync.vram instanceof Uint8ClampedArray);
  assert.equal(dispSync.vram.length, 480 * 480 * 4);
  assert.ok(dispSync.vramFillPercent > 0, 'vramFillPercent > 0 after RAMWR');
  assert.deepEqual([...dispSync.vram.subarray(0, 4)], [255, 0, 0, 255]);

  // Event routing (touch + battery)
  board.onEvent({ type: 'touch-down', x: 120, y: 240 });
  board.onEvent({ type: 'battery-set', charge: 42, current: -150 });
  const snap = board.getSyncState();
  assert.equal(snap.touch.touched, true);
  assert.equal(snap.gauge.charge, 42);

  // Reset restores initial state across peripherals
  board.reset();
  const afterReset = board.getSyncState();
  assert.equal(afterReset.display.displayOn, false);
  assert.equal(afterReset.touch.touched, false);
  assert.equal(afterReset.gauge.charge, 80);

  board.destroy();
});
