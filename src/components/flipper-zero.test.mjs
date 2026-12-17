import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');
const workDir = fs.mkdtempSync(path.join(repoRoot, '.tmp-vitest', 'flipper-zero-'));
const entryPath = path.join(workDir, 'entry.ts');
const bundlePath = path.join(workDir, 'bundle.mjs');

fs.writeFileSync(
    entryPath,
    `export { FlipperZeroLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-flipper-zero/logic.ts'))};
export { validateManifestV1 } from ${JSON.stringify(path.join(repoRoot, 'src/core/manifest-validate.ts'))};
`,
);

execFileSync(
    esbuildBin,
    [entryPath, '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${bundlePath}`],
    { cwd: repoRoot, stdio: 'pipe' },
);

const { FlipperZeroLogic, validateManifestV1 } = await import(pathToFileURL(bundlePath).href);

test.after(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
});

test('openhw-flipper-zero composite board: manifest v1, ST7565 SPI VRAM, D-pad/Back, buzzer/LED, reset', () => {
    const manifest = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'src/components/openhw-flipper-zero/manifest.json'), 'utf8'),
    );
    const v = validateManifestV1(manifest);
    assert.equal(v.ok, true, v.errors.join('; '));
    assert.equal(manifest.board, true);
    assert.equal(manifest.group, 'Boards');

    const driven = [];
    const flipper = new FlipperZeroLogic('flipper-1', manifest);
    assert.deepEqual(flipper.capabilities(), ['gpio', 'spi', 'display', 'audio', 'pwm']);

    flipper.init({
        engine: {
            capabilities: () => ['gpio', 'spi', 'pwm'],
            drivePin: (pin, high) => driven.push([pin, high]),
            nowCycles: () => 0,
            nowUs: () => 0,
            schedule: () => {},
        },
        netOf: (pin) => pin,
        peers: () => [],
        rng: () => 0.5,
    });

    // Drive internal ST7565 display: ON (0xAF), page 0 (0xB0), col 0 (0x10, 0x00), data 0xFF
    flipper.setDisplayDC(false, 10);
    flipper.setDisplayCS(true);
    for (const cmd of [0xaf, 0xb0, 0x10, 0x00]) flipper.onSPIByte(cmd, 0);
    flipper.setDisplayDC(true, 20);
    flipper.onSPIByte(0xff, 0);
    flipper.onSPIByte(0xaa, 1);
    flipper.setDisplayCS(false);

    // Interactive D-pad & Back button + LED + buzzer
    flipper.onEvent({ type: 'button', button: 'OK', pressed: true });
    flipper.setButton('BACK', true);
    flipper.setLed(0, 255, 128);
    flipper.onPWMSignal('PB3', 440, 0.5);

    const snap = flipper.getSyncState();
    assert.equal(snap.displayOn, true);
    assert.equal(snap.vram.length, 1024);
    assert.equal(snap.vram[0], 0xff);
    assert.equal(snap.vram[1], 0xaa);
    assert.ok(snap.vramFillPercent > 0);
    assert.equal(snap.buttons.OK, true);
    assert.equal(snap.buttons.BACK, true);
    assert.equal(snap.lastButton, 'BACK');
    assert.deepEqual(snap.ledRgb, [0, 255, 128]);
    assert.equal(snap.buzzerHz, 440);
    assert.ok(driven.some(([p, hi]) => p === 'PH3' && hi === false));
    assert.ok(driven.some(([p, hi]) => p === 'PC13' && hi === false));

    flipper.update({ cycles: 160, dtUs: 10, wires: new Map() });
    flipper.reset();

    const after = flipper.getSyncState();
    assert.equal(after.displayOn, false);
    assert.equal(after.vramFillPercent, 0);
    assert.equal(after.lastButton, 'NONE');
    assert.equal(after.buzzerHz, 0);

    flipper.destroy();
});

