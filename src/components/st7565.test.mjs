import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');
const workDir = fs.mkdtempSync(path.join(repoRoot, '.tmp-vitest', 'st7565-'));
const entryPath = path.join(workDir, 'entry.ts');
const bundlePath = path.join(workDir, 'bundle.mjs');

fs.writeFileSync(
    entryPath,
    `export { St7565Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-st7565/logic.ts'))};\n`,
);

execFileSync(
    esbuildBin,
    [entryPath, '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${bundlePath}`],
    { cwd: repoRoot, stdio: 'pipe' },
);

const { St7565Logic } = await import(pathToFileURL(bundlePath).href);

test.after(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
});

test('openhw-st7565 handles SPI commands, 128x64 VRAM writes, getSyncState(), and reset()', () => {
    const manifest = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'src/components/openhw-st7565/manifest.json'), 'utf8'),
    );
    const lcd = new St7565Logic('lcd-1', manifest);
    assert.deepEqual(lcd.capabilities(), ['spi', 'display']);
    assert.equal(lcd.getCSPinName(), 'CS');

    lcd.init({
        engine: { capabilities: () => ['spi'], drivePin: () => {}, nowCycles: () => 0, nowUs: () => 0, schedule: () => {} },
        netOf: () => null,
        peers: () => [],
        rng: () => 0.5,
    });

    // Command mode (DC=LOW): display ON (0xAF), start line 0 (0x40), page 2 (0xB2), col 0x15 (hi=0x11, lo=0x05)
    lcd.onPinStateChange('DC', false, 10);
    lcd.onCSAssert();
    for (const cmd of [0xaf, 0x40, 0xb2, 0x11, 0x05]) {
        lcd.onSPIByteReceived(cmd, 0);
    }
    lcd.onCSDeassert();

    // Data mode (DC=HIGH): write 4 solid columns (0xFF)
    lcd.onPinStateChange('DC', true, 20);
    lcd.onCSAssert();
    for (let i = 0; i < 4; i++) {
        lcd.onSPIByteReceived(0xff, i);
    }
    lcd.onCSDeassert();

    const snap = lcd.getSyncState();
    assert.equal(snap.width, 128);
    assert.equal(snap.height, 64);
    assert.equal(snap.displayOn, true);
    assert.equal(snap.vram.length, 1024);
    assert.equal(snap.vram[2 * 128 + 0x15], 0xff);
    assert.equal(snap.vram[2 * 128 + 0x18], 0xff);
    assert.ok(snap.vramFillPercent > 0);

    // Invert & all-pixels-on commands
    lcd.onPinStateChange('DC', false, 30);
    lcd.onSPIByteReceived(0xa7, 0);
    lcd.onSPIByteReceived(0xa5, 1);
    assert.equal(lcd.getSyncState().inverted, true);
    assert.equal(lcd.getSyncState().allPixelsOn, true);

    lcd.update({ cycles: 100, dtUs: 6.25, wires: new Map() });
    lcd.reset();

    const afterReset = lcd.getSyncState();
    assert.equal(afterReset.displayOn, false);
    assert.equal(afterReset.inverted, false);
    assert.equal(afterReset.allPixelsOn, false);
    assert.equal(afterReset.vramFillPercent, 0);
    assert.equal(afterReset.vram[2 * 128 + 0x15], 0);

    lcd.destroy();
});

