#!/usr/bin/env node
/**
 * Phase 5 headless smoke-consumer test for @openhw/emulator.
 *
 * Creates a temporary consumer project under <repo>/.tmp-vitest/smoke-consumer/
 * (never /tmp per AGENTS.md), bundles a TypeScript consumer importing all 7
 * exported package subpaths (., ./core, ./components, ./protocols, ./schema,
 * ./boards, ./react), and executes one component end-to-end headless.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const workDir = path.join(repoRoot, '.tmp-vitest', 'smoke-consumer');
const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');

if (!fs.existsSync(esbuildBin)) {
    throw new Error(`esbuild binary not found at ${esbuildBin}`);
}

fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(path.join(workDir, 'node_modules', '@openhw'), { recursive: true });

// Link @openhw/emulator -> repoRoot so package.json "exports" resolution is exercised.
fs.symlinkSync(repoRoot, path.join(workDir, 'node_modules', '@openhw', 'emulator'), 'dir');

fs.writeFileSync(
    path.join(workDir, 'package.json'),
    JSON.stringify({ name: 'smoke-consumer', private: true, type: 'module' }, null, 2),
);

const consumerSrc = `
import * as rootPkg from '@openhw/emulator';
import * as corePkg from '@openhw/emulator/core';
import * as componentsPkg from '@openhw/emulator/components';
import * as protocolsPkg from '@openhw/emulator/protocols';
import * as schemaPkg from '@openhw/emulator/schema';
import * as boardsPkg from '@openhw/emulator/boards';
import * as reactPkg from '@openhw/emulator/react';

// 1. Verify all 7 subpaths resolved.
if (!rootPkg.BaseComponent) throw new Error('missing BaseComponent on .');
if (!componentsPkg.openhwLed) throw new Error('missing openhwLed on ./components');
if (!protocolsPkg.AndGateLogic || !protocolsPkg.I2CProtocolShim) {
    throw new Error('missing protocol exports on ./protocols');
}
if (!schemaPkg.createValidationIssue) throw new Error('missing createValidationIssue on ./schema');
if (!boardsPkg.toBoardShell || !boardsPkg.BOARD_PROFILES['openhw-arduino-uno']) {
    throw new Error('missing board exports on ./boards');
}
if (!reactPkg.SvgComponentShell || !reactPkg.resolveComponentBounds) {
    throw new Error('missing react exports on ./react');
}
const shell = boardsPkg.toBoardShell({
    type: 'openhw-arduino-uno',
    apiVersion: 1,
    capabilities: ['gpio'],
    pins: [{ id: '13', type: 'digital' }],
});
if (shell.family !== 'avr' || boardsPkg.getBoardPinIds(shell)[0] !== '13') {
    throw new Error('toBoardShell failed');
}
const bounds = reactPkg.resolveComponentBounds({ w: 120, h: 80 });
if (bounds.w !== 120 || bounds.h !== 80) {
    throw new Error('resolveComponentBounds failed');
}
// ./core is types-only; importing it must succeed without throwing.
const _coreCheck: corePkg.StepContext = { cycles: 100, dtUs: 6.25, wires: new Map() };
void _coreCheck;

// 2. Run one component end-to-end headless via IComponent lifecycle.
const gate = new protocolsPkg.NotGateLogic('not-1', {
    type: 'logic-not-gate',
    apiVersion: 1,
    capabilities: ['gpio'],
    pins: [
        { id: 'IN', type: 'digital' },
        { id: 'OUT', type: 'digital' },
    ],
});

const noopEngine: corePkg.EngineAdapter = {
    capabilities: () => ['gpio'],
    drivePin: () => {},
    nowCycles: () => 0,
    nowUs: () => 0,
    schedule: () => {},
};

gate.init({
    engine: noopEngine,
    netOf: () => null,
    peers: () => [],
    rng: () => 0.5,
});

gate.onPinStateChange('IN', false, 100);
gate.update({ cycles: 160, dtUs: 10, wires: new Map() });
if (gate.getPin('OUT') < 2.5) {
    throw new Error(\`expected NOT gate OUT HIGH, got \${gate.getPin('OUT')}\`);
}

gate.reset();
if (gate.getPin('OUT') !== 0) {
    throw new Error(\`expected NOT gate OUT=0 after reset(), got \${gate.getPin('OUT')}\`);
}
gate.destroy();

const issue = schemaPkg.createValidationIssue({
    ruleId: 'smoke',
    severity: 'warn',
    message: 'ok',
    compIds: ['and-1'],
});
if (issue.ruleId !== 'smoke') throw new Error('schema helper failed');

console.log('SMOKE_CONSUMER_PASS: 7/7 subpaths imported; NotGateLogic lifecycle verified');
`;

const entryPath = path.join(workDir, 'consumer.ts');
const outPath = path.join(workDir, 'bundle.mjs');
fs.writeFileSync(entryPath, consumerSrc);

try {
    execFileSync(
        esbuildBin,
        [
            entryPath,
            '--bundle',
            '--platform=node',
            '--format=esm',
            '--external:react',
            '--external:react-dom',
            '--external:avr8js',
            '--external:intel-hex',
            '--external:littlefs',
            '--external:ws',
            '--loader:.svg=text',
            '--loader:.wasm=binary',
            '--loader:.html=text',
            '--loader:.webp=dataurl',
            '--loader:.png=dataurl',
            `--outfile=${outPath}`,
        ],
        { cwd: workDir, stdio: 'pipe' },
    );

    const output = execFileSync('node', [outPath], { cwd: workDir, encoding: 'utf8' });
    assert.match(output, /SMOKE_CONSUMER_PASS/);
    process.stdout.write(output);
} finally {
    fs.rmSync(workDir, { recursive: true, force: true });
}
