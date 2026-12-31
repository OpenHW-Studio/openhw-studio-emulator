import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');
const workDir = fs.mkdtempSync(path.join(repoRoot, '.tmp-vitest', 'can-nrf24-cc1101-'));
const entryPath = path.join(workDir, 'entry.ts');
const bundlePath = path.join(workDir, 'bundle.mjs');

fs.writeFileSync(
    entryPath,
    `export { CanTransceiverLogic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-can-transceiver/logic.ts'))};
export { NRF24L01Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-nrf24l01/logic.ts'))};
export { CC1101Logic } from ${JSON.stringify(path.join(repoRoot, 'src/components/openhw-cc1101/logic.ts'))};
export { CANProtocolShim } from ${JSON.stringify(path.join(repoRoot, 'src/protocol-handlers/shims.ts'))};
export { RadioEnvironment } from ${JSON.stringify(path.join(repoRoot, 'src/protocol-handlers/radio-environment.ts'))};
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

const {
    CanTransceiverLogic,
    NRF24L01Logic,
    CC1101Logic,
    CANProtocolShim,
    RadioEnvironment,
} = await import(pathToFileURL(bundlePath).href);

test.after(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
});

function makeCtx() {
    return {
        engine: {
            capabilities: () => ['gpio', 'spi', 'can'],
            drivePin: () => {},
            nowCycles: () => 160,
            nowUs: () => 10,
            schedule: () => {},
        },
        netOf: () => null,
        peers: () => [],
        rng: () => 0.5,
    };
}

test('openhw-can-transceiver supports CAN1/CAN2/TWAI variants, CANProtocolShim, and IComponent lifecycle', () => {
    const canManifest = (channel, variant) => ({
        type: 'openhw-can-transceiver',
        apiVersion: 1,
        capabilities: ['can'],
        attrs: { channel, variant },
        pins: [
            { id: 'VCC', type: 'power' },
            { id: 'GND', type: 'power' },
            { id: 'TX', type: 'output' },
            { id: 'RX', type: 'input' },
        ],
    });

    for (const [channel, variant] of [
        ['CAN1', 'TJA1050'],
        ['CAN2', 'SN65HVD230'],
        ['TWAI', 'MCP2551'],
    ]) {
        const comp = new CanTransceiverLogic(`can-${channel.toLowerCase()}`, canManifest(channel, variant));
        assert.deepEqual(comp.capabilities(), ['can']);
        assert.equal(comp.state.channel, channel);
        assert.equal(comp.state.variant, variant);

        comp.init(makeCtx());
        assert.equal(comp.state.ready, true);

        comp.setPin('TX', 3.3);
        assert.equal(comp.getPin('TX'), 3.3);

        comp.update({ cycles: 320, dtUs: 20, wires: new Map() });

        const shim = new CANProtocolShim();
        shim.attach(comp);
        const res = shim.onTransfer({
            frame: { id: 0x123, data: [0xaa, 0xbb, 0xcc], extended: false, rtr: false, dlc: 3 },
        });
        assert.equal(res.ack, true);
        assert.equal(res.frames.length, 1);
        assert.equal(res.frames[0].id, 0x123);
        assert.equal(comp.state.lastCanId, 0x123);
        assert.equal(comp.state.lastDlc, 3);
        assert.equal(comp.state.rxCount, 1);

        comp.reset();
        assert.equal(comp.state.ready, false);
        assert.equal(comp.state.rxCount, 0);
        assert.equal(comp.state.lastCanId, null);
        assert.equal(comp.getPin('TX'), 0);

        comp.destroy();
    }
});

test('openhw-nrf24l01 lifecycle: init(ctx), StepContext update, SPI register ops, reset, destroy', () => {
    const manifest = {
        type: 'openhw-nrf24l01',
        apiVersion: 1,
        capabilities: ['spi'],
        pins: [
            { id: 'VCC', type: 'power' },
            { id: 'GND', type: 'power' },
            { id: 'CE', type: 'digital' },
            { id: 'CSN', type: 'digital' },
            { id: 'SCK', type: 'digital' },
            { id: 'MOSI', type: 'digital' },
            { id: 'MISO', type: 'digital' },
            { id: 'IRQ', type: 'digital' },
        ],
    };

    const nrf = new NRF24L01Logic('nrf-1', manifest, {});
    nrf.init(makeCtx());
    assert.equal(nrf.getCSPinName(), 'CSN');
    assert.equal(nrf.frequencyHz, 2402000000);

    // Write RF_CH (0x05) = 0x10 -> 2416 MHz via SPI framing
    nrf.onPinStateChange('CSN', false, 100);
    nrf.onSPIByteExchange(0x20 | 0x05, 0);
    nrf.onSPIByteExchange(0x10, 1);
    nrf.onPinStateChange('CSN', true, 120);
    assert.equal(nrf.frequencyHz, 2416000000);

    nrf.update({ cycles: 320, dtUs: 20, wires: new Map() });
    nrf.reset();
    assert.equal(nrf.frequencyHz, 2402000000);

    nrf.destroy();
    assert.equal(RadioEnvironment.nodes?.has?.('nrf-1') ?? false, false);
});

test('openhw-cc1101 lifecycle: init(ctx), StepContext update, SPI register ops, reset, destroy', () => {
    const manifest = {
        type: 'openhw-cc1101',
        apiVersion: 1,
        capabilities: ['spi'],
        pins: [
            { id: 'VCC', type: 'power' },
            { id: 'GND', type: 'power' },
            { id: 'CSN', type: 'digital' },
            { id: 'SCK', type: 'digital' },
            { id: 'MOSI', type: 'digital' },
            { id: 'MISO', type: 'digital' },
            { id: 'GDO0', type: 'digital' },
            { id: 'GDO2', type: 'digital' },
        ],
    };

    const cc = new CC1101Logic('cc-1', manifest, {});
    cc.init(makeCtx());
    assert.equal(cc.getCSPinName(), 'CSN');
    const initialFreq = cc.frequencyHz;
    assert.ok(Math.abs(initialFreq - 433_000_000) < 1_000_000);

    // Write FREQ2 (0x0D) = 0x20 -> updates frequencyHz; reset() restores 433 MHz default
    cc.onCSAssert();
    cc.onSPIByteExchange(0x0d, 0);
    cc.onSPIByteExchange(0x20, 1);
    cc.onCSDeassert();
    assert.notEqual(cc.frequencyHz, initialFreq);

    // Enter RX strobe (0x34)
    cc.onPinStateChange('CSN', false, 130);
    cc.onSPIByteExchange(0x34, 0);
    cc.onPinStateChange('CSN', true, 140);

    cc.update({ cycles: 320, dtUs: 20, wires: new Map() });
    cc.reset();
    assert.equal(cc.frequencyHz, initialFreq);

    cc.destroy();
    assert.equal(RadioEnvironment.nodes?.has?.('cc-1') ?? false, false);
});
