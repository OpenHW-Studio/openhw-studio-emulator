import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');
const workDir = fs.mkdtempSync(path.join(repoRoot, '.tmp-vitest', 'flipper-peripherals-'));
const entryPath = path.join(workDir, 'entry.ts');
const bundlePath = path.join(workDir, 'bundle.mjs');

fs.writeFileSync(
    entryPath,
    `export { validateManifestV1 } from ${JSON.stringify(path.join(repoRoot, 'src/core/manifest-validate.ts'))};
export { Bq25896Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-bq25896/logic.ts'))};
export { St25r3916Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-st25r3916/logic.ts'))};
export { IbuttonLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-ibutton/logic.ts'))};
`,
);

execFileSync(
    esbuildBin,
    [
        entryPath,
        '--bundle',
        '--platform=node',
        '--format=esm',
        '--packages=external',
        '--loader:.wasm=binary',
        `--outfile=${bundlePath}`,
    ],
    { cwd: repoRoot, stdio: 'pipe' },
);

const { validateManifestV1, Bq25896Logic, St25r3916Logic, IbuttonLogic } = await import(
    pathToFileURL(bundlePath).href
);

function readManifest(dir) {
    return JSON.parse(fs.readFileSync(new URL(`./${dir}/manifest.json`, import.meta.url), 'utf8'));
}

test('openhw-bq25896: manifest v1, defaults, I2C event stream, battery/VBUS, reset', () => {
    const manifest = readManifest('openhw-bq25896');
    const v = validateManifestV1(manifest);
    assert.equal(v.ok, true, JSON.stringify(v));
    assert.equal(manifest.attrs.address, '0x6A');

    const comp = new Bq25896Logic('chg1', manifest);
    comp.init({ engine: { capabilities: () => ['i2c'], drivePin: () => {}, nowCycles: () => 0, nowUs: () => 0, schedule: () => {} }, netOf: () => null, peers: () => [] });
    assert.equal(comp.readRegister(0x14), 0x19); // BQ25896 PN=3, REV=1
    comp.setBatteryVoltage(4100);
    assert.equal(comp.getSyncState().batteryMv, 4100);
    comp.setVbusPresent(false);
    assert.equal(comp.regs[0x0b] & 0x04, 0);

    // I2C1 event stream write + read back compatible with stm32f4-emu extDevice
    const rx = [];
    comp.handleI2CEvents(
        [0xc0000000, 0x03, 0x2b, 0x80000000, 0xc0000000, 0x03, 0x80000000, 0x40000000],
        (out, addr) => rx.push({ out, addr }),
    );
    assert.equal(rx.length, 1);
    assert.equal(rx[0].addr, 0x6a);
    assert.equal(rx[0].out[0], 0x2b);

    comp.reset();
    assert.equal(comp.getSyncState().batteryMv, 3840);
    assert.equal(comp.getSyncState().writes, 0);
    comp.destroy();
});

test('openhw-st25r3916: manifest v1, IC identity 0x2A, R/W + Space B + clear-on-read IRQ + tag', () => {
    const manifest = readManifest('openhw-st25r3916');
    const v = validateManifestV1(manifest);
    assert.equal(v.ok, true, JSON.stringify(v));

    const comp = new St25r3916Logic('nfc1', manifest);
    comp.init({ engine: { capabilities: () => ['spi'], drivePin: () => {}, nowCycles: () => 0, nowUs: () => 0, schedule: () => {} }, netOf: () => null, peers: () => [] });

    // Read IC identity (0x40 | 0x3F = 0x7F)
    comp.onSelect(true);
    assert.equal(comp.onSPIByte(0x7f), 0x2a);
    comp.onSelect(false);

    // Write OP_CTRL (0x02) = 0xC8 and read back
    comp.onSelect(true);
    comp.onSPIByte(0x02);
    comp.onSPIByte(0xc8);
    comp.onSelect(false);
    comp.onSelect(true);
    assert.equal(comp.onSPIByte(0x42), 0xc8);
    comp.onSelect(false);

    // Space B prefix (0xFB) write + readback
    comp.onSelect(true);
    comp.onSPIByte(0xfb);
    comp.onSPIByte(0x05);
    comp.onSPIByte(0x55);
    comp.onSelect(false);
    comp.onSelect(true);
    comp.onSPIByte(0xfb);
    assert.equal(comp.onSPIByte(0x45), 0x55);
    comp.onSelect(false);

    // Tag presence sets IRQ_MAIN (0x1A), cleared on read
    comp.setTag([0x04, 0x11, 0x22, 0x33]);
    assert.equal(comp.getSyncState().tagPresent, true);
    comp.onSelect(true);
    assert.equal(comp.onSPIByte(0x40 | 0x1a), 0x08);
    comp.onSelect(false);
    comp.onSelect(true);
    assert.equal(comp.onSPIByte(0x40 | 0x1a), 0x00);
    comp.onSelect(false);

    comp.reset();
    assert.equal(comp.getSyncState().tagPresent, false);
    assert.equal(comp.getSyncState().opCtrl, 0);
    comp.destroy();
});

test('openhw-ibutton: manifest v1, DS1990A ROM + valid CRC-8, touch/release SIG polarity', () => {
    const manifest = readManifest('openhw-ibutton');
    const v = validateManifestV1(manifest);
    assert.equal(v.ok, true, JSON.stringify(v));

    const driven = [];
    const comp = new IbuttonLogic('ib1', manifest);
    comp.init({
        engine: {
            capabilities: () => ['gpio', '1wire'],
            drivePin: (pin, high) => driven.push({ pin, high }),
            nowCycles: () => 0,
            nowUs: () => 0,
            schedule: () => {},
        },
        netOf: (pin) => (pin === 'SIG' ? 'PC0' : null),
        peers: () => [],
    });

    const rom = comp.getRomBytes();
    assert.equal(rom.length, 8);
    assert.equal(rom[0], 0x01); // DS1990A family code
    assert.equal(IbuttonLogic.crc8(rom.subarray(0, 7)), rom[7]);
    assert.equal(comp.getSyncState().crcValid, true);

    comp.onEvent({ type: 'touch' });
    assert.equal(comp.getSyncState().present, true);
    assert.equal(comp.getPin('SIG'), 0);
    comp.onEvent({ type: 'release' });
    assert.equal(comp.getSyncState().present, false);
    assert.equal(comp.getPin('SIG'), 3.3);
    assert.deepEqual(driven.slice(-2), [
        { pin: 'PC0', high: false },
        { pin: 'PC0', high: true },
    ]);

    comp.reset();
    assert.equal(comp.getSyncState().present, false);
    comp.destroy();
});

test.after(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
});
