#!/usr/bin/env node
/**
 * Phase 5 Component Scaffolder (`npm run new:component`).
 *
 * Generates a SimulatorPage-compatible v1 component folder in one command:
 *   - manifest.json (apiVersion: 1, capabilities[], pins[], optional stimuli[])
 *   - logic.ts (IComponent template for --protocol can|i2c|spi|uart|gpio|analog)
 *   - ui.tsx (SimulatorPage React SVG shell + BOUNDS + ContextMenu)
 *   - validation.ts (delegates to logic.ts::validate())
 *   - schematic.ts (SchematicSymbol matching manifest.pins)
 *   - index.ts (component v2 registry record)
 *
 * Automatically runs validateManifestV1 + IComponent surface check on the
 * generated files so authors get instant pass/fail feedback.
 *
 * Usage:
 *   node scripts/new-component.mjs <type> [options]
 *
 * Options:
 *   --protocol can|i2c|spi|uart|gpio|analog   (default: gpio)
 *   --label "<Display Name>"
 *   --group "<Catalog Group>"                 (default: Modules)
 *   --stimuli "temp:number:25,active:boolean:false"
 *   --out <dir>                               (default: src/components/<type>)
 *   --no-verify                               Skip post-generation checks
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const VALID_PROTOCOLS = ['can', 'i2c', 'spi', 'uart', 'gpio', 'analog'];

function parseArgs(argv) {
    const opts = {
        type: '',
        protocol: 'gpio',
        label: '',
        group: 'Modules',
        stimuli: '',
        out: '',
        verify: true,
    };
    const positional = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--protocol' && argv[i + 1]) opts.protocol = argv[++i].toLowerCase();
        else if (a === '--label' && argv[i + 1]) opts.label = argv[++i];
        else if (a === '--group' && argv[i + 1]) opts.group = argv[++i];
        else if (a === '--stimuli' && argv[i + 1]) opts.stimuli = argv[++i];
        else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
        else if (a === '--no-verify') opts.verify = false;
        else if (a === '--help' || a === '-h') {
            console.log('Usage: node scripts/new-component.mjs <type> [--protocol can|i2c|spi|uart|gpio|analog] [--label "..."] [--group "..."] [--stimuli "k:type:default,..."] [--out <dir>] [--no-verify]');
            process.exit(0);
        } else if (!a.startsWith('-')) {
            positional.push(a);
        }
    }
    opts.type = positional[0] || '';
    return opts;
}

function toPascal(slug) {
    return slug
        .replace(/^openhw-/, '')
        .split(/[^a-zA-Z0-9]+/)
        .filter(Boolean)
        .map((s) => s[0].toUpperCase() + s.slice(1))
        .join('');
}

function relImport(fromDir, targetPath) {
    let rel = path.relative(fromDir, targetPath).replace(/\\/g, '/');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return rel;
}

function defaultPinsFor(protocol) {
    const base = [
        { id: 'VCC', x: 16, y: 60, type: 'power', description: 'Power supply' },
        { id: 'GND', x: 32, y: 60, type: 'power', description: 'Ground' },
    ];
    switch (protocol) {
        case 'can':
            return [...base,
                { id: 'TX', x: 52, y: 60, type: 'output', description: 'CAN TX' },
                { id: 'RX', x: 72, y: 60, type: 'input', description: 'CAN RX' },
            ];
        case 'i2c':
            return [...base,
                { id: 'SDA', x: 52, y: 60, type: 'digital', description: 'I2C Data' },
                { id: 'SCL', x: 72, y: 60, type: 'digital', description: 'I2C Clock' },
            ];
        case 'spi':
            return [...base,
                { id: 'CS', x: 48, y: 60, type: 'digital', description: 'SPI Chip Select' },
                { id: 'SCK', x: 60, y: 60, type: 'digital', description: 'SPI Clock' },
                { id: 'MOSI', x: 72, y: 60, type: 'digital', description: 'SPI MOSI' },
                { id: 'MISO', x: 84, y: 60, type: 'digital', description: 'SPI MISO' },
            ];
        case 'uart':
            return [...base,
                { id: 'TX', x: 52, y: 60, type: 'output', description: 'UART TX' },
                { id: 'RX', x: 72, y: 60, type: 'input', description: 'UART RX' },
            ];
        case 'analog':
            return [...base,
                { id: 'AO', x: 64, y: 60, type: 'analog', description: 'Analog Output' },
            ];
        case 'gpio':
        default:
            return [...base,
                { id: 'SIG', x: 64, y: 60, type: 'digital', description: 'Digital Signal' },
            ];
    }
}

function parseStimuli(raw) {
    if (!raw.trim()) return [];
    return raw.split(',').map((entry) => {
        const [id, typeRaw = 'number', defRaw = '0'] = entry.split(':').map((s) => s.trim());
        const type = ['number', 'boolean', 'string'].includes(typeRaw) ? typeRaw : 'number';
        let defVal = defRaw;
        if (type === 'number') defVal = Number.isFinite(Number(defRaw)) ? Number(defRaw) : 0;
        else if (type === 'boolean') defVal = defRaw === 'true';
        return { id, key: id, type, default: defVal, label: id };
    }).filter((s) => s.id);
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.type) {
    console.error('Error: component <type> is required (e.g. openhw-my-sensor)');
    process.exit(1);
}
if (!VALID_PROTOCOLS.includes(opts.protocol)) {
    console.error(`Error: invalid --protocol '${opts.protocol}'. Expected one of: ${VALID_PROTOCOLS.join(', ')}`);
    process.exit(1);
}

const outDir = opts.out
    ? path.resolve(repoRoot, opts.out)
    : path.join(repoRoot, 'src', 'components', opts.type);

if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) {
    console.error(`Error: target directory already exists and is non-empty: ${outDir}`);
    process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const pascal = toPascal(opts.type) || 'CustomComponent';
const label = opts.label || `${pascal} (${opts.protocol.toUpperCase()})`;
const pins = defaultPinsFor(opts.protocol);
const stimuli = parseStimuli(opts.stimuli);
const capabilities = [opts.protocol];
const w = 100;
const h = 64;

const manifest = {
    type: opts.type,
    apiVersion: 1,
    capabilities,
    label,
    group: opts.group,
    description: `${label} — v1 unified component (${opts.protocol}).`,
    w,
    h,
    attrs: opts.protocol === 'i2c' ? { address: '0x40' } : {},
    ...(stimuli.length ? { stimuli } : {}),
    telemetry: {
        template: 'ready=${state.ready}',
        criticalKeys: ['state.ready'],
    },
    pins,
    ui: { svg: './ui.tsx', interactive: [] },
    sim: { runtime: 'js', validation: 'inline' },
    bounds: { x: 0, y: 0, w, h },
};

const baseImport = relImport(outDir, path.join(repoRoot, 'src/components/BaseComponent.ts'));
const typesImport = relImport(outDir, path.join(repoRoot, 'src/core/types.ts'));
const extImport = relImport(outDir, path.join(repoRoot, 'src/core/extensions.ts'));
const protoImport = relImport(outDir, path.join(repoRoot, 'src/protocol-handlers/index.ts'));
const schemaImport = relImport(outDir, path.join(repoRoot, 'src/components/component-schema.js'));

const baseClassMap = {
    i2c: 'I2CProtocol',
    spi: 'SPIProtocol',
    uart: 'UARTProtocol',
    analog: 'AnalogProtocol',
    can: 'BaseComponent',
    gpio: 'BaseComponent',
};
const baseClass = baseClassMap[opts.protocol];
const needsProtoImport = baseClass !== 'BaseComponent';
const hasStimulus = stimuli.length > 0 || opts.protocol === 'analog';

const logicTs = `import { BaseComponent } from '${baseImport}';
${needsProtoImport ? `import { ${baseClass} } from '${protoImport}';\n` : ''}import type { ComponentContext, StepContext } from '${typesImport}';
${hasStimulus ? `import type { StimulusTarget } from '${extImport}';\n` : ''}
export class ${pascal}Logic extends ${baseClass}${hasStimulus ? ' implements StimulusTarget' : ''} {
    private ready = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { ...this.state, ready: false };
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
        this.ready = true;
        this.setState({ ready: true });
    }

    override reset(): void {
        super.reset();
        this.ready = false;
        this.state = { ...this.state, ready: false };
    }

    override destroy(): void {
        this.ready = false;
        super.destroy();
    }

    override capabilities(): string[] {
        return ${JSON.stringify(capabilities)};
    }

    override update(ctxOrCycles: number | StepContext, _wires?: any[], _instances?: BaseComponent[]): void {
        const cycles = typeof ctxOrCycles === 'object' && ctxOrCycles !== null
            ? ctxOrCycles.cycles
            : Number(ctxOrCycles ?? 0);
        void cycles;
    }
${hasStimulus ? `
    onEnvironmentChanged(env: Readonly<Record<string, number | boolean | string>>): void {
        this.setState({ ...env });
    }
` : ''}${opts.protocol === 'can' ? `
    onCANFrame(frame: { id: number; data: Uint8Array; extended?: boolean; rtr?: boolean; dlc?: number }): void {
        this.setState({ lastCanId: frame.id, lastDlc: frame.dlc ?? frame.data.length });
    }
` : ''}
    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}

export { ${pascal}Logic as Logic };
`;

const uiTsx = `import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: ${w}, h: ${h} };

export const ${pascal}UI = ({ state }: { state?: any }) => (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
        <svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
            <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="5" fill="#0f172a" stroke="#334155" />
            <text x="8" y="20" fill="#93c5fd" fontSize="9" fontFamily="monospace">${opts.type}</text>
            <text x="8" y="36" fill="#f8fafc" fontSize="8" fontFamily="monospace">{state?.ready ? 'READY' : 'IDLE'}</text>
        </svg>
    </div>
);

export const ${pascal}ContextMenu = () => null;
`;

const validationTs = `import { createValidationIssue } from '${schemaImport}';
import type { ComponentValidationRule } from '${schemaImport}';
import { ${pascal}Logic } from './logic';

const delegate = ${pascal}Logic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
          ${pascal}Logic.prototype.validate!.call(undefined, component, graph)
    : () => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [{
        id: '${opts.type}-connectivity',
        name: '${label} connectivity',
        severity: 'warn',
        priority: 10,
        description: 'Validate ${label} wiring.',
        check: (component: any, graph: Map<string, string[]>) => {
            const raw = delegate(component, graph);
            if (!raw) return null;
            const items = Array.isArray(raw) ? raw : [raw];
            return items.map((r: any) => createValidationIssue({
                ruleId: String(r.ruleId || '${opts.type}-connectivity'),
                severity: r.severity || 'warn',
                message: String(r.message || ''),
                compIds: r.compIds || [component.id],
                remediation: r.remediation,
                autoFix: r.autoFix,
            }));
        },
    }],
};
`;

const schematicTs = `import type { SchematicSymbol } from '${relImport(outDir, path.join(repoRoot, 'src/components/schematic-types.ts'))}';

const symbol: SchematicSymbol = {
    width: ${w},
    height: ${h},
    pins: ${JSON.stringify(pins.map((p, idx) => ({ id: p.id, x: 0, y: 12 + idx * 12, side: 'left' })))},
};

export default symbol;
`;

const indexTs = `import manifest from './manifest.json';
import { ${pascal}Logic } from './logic';
import { ${pascal}UI, ${pascal}ContextMenu, BOUNDS } from './ui';
import schematic from './schematic';
import { validation } from './validation';

export default {
    manifest,
    LogicClass: ${pascal}Logic,
    Logic: ${pascal}Logic,
    UI: ${pascal}UI,
    ContextMenu: ${pascal}ContextMenu,
    BOUNDS,
    schematic,
    validation,
};
`;

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, 'logic.ts'), logicTs);
fs.writeFileSync(path.join(outDir, 'ui.tsx'), uiTsx);
fs.writeFileSync(path.join(outDir, 'validation.ts'), validationTs);
fs.writeFileSync(path.join(outDir, 'schematic.ts'), schematicTs);
fs.writeFileSync(path.join(outDir, 'index.ts'), indexTs);

console.log(`Generated ${opts.type} (${opts.protocol}) in ${path.relative(repoRoot, outDir)}`);

if (opts.verify) {
    const manifestPath = path.join(outDir, 'manifest.json');
    const logicPath = path.join(outDir, 'logic.ts');
    const validatorPath = path.join(repoRoot, 'src/core/manifest-validate.ts');
    const esbuildBin = path.resolve(repoRoot, '../OpenHW-studio-frontend/node_modules/.bin/esbuild');
    const verifyTmpDir = path.join(repoRoot, '.tmp-vitest', 'new-comp-verify');
    fs.mkdirSync(verifyTmpDir, { recursive: true });
    const verifyEntry = path.join(verifyTmpDir, 'verify.ts');
    const verifyBundle = path.join(verifyTmpDir, 'verify.mjs');

    const verifyScript = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateManifestV1 } from ${JSON.stringify(validatorPath)};
import { Logic } from ${JSON.stringify(logicPath)};

const manifest = JSON.parse(fs.readFileSync(${JSON.stringify(manifestPath)}, 'utf8'));
const res = validateManifestV1(manifest);
assert.equal(res.ok, true, 'manifest validation failed: ' + res.errors.join('; '));

const inst = new Logic('test-1', manifest);
for (const m of ['init', 'update', 'reset', 'destroy', 'getPin', 'setPin', 'capabilities']) {
    assert.equal(typeof inst[m], 'function', 'missing IComponent method: ' + m);
}
inst.init({
    engine: { capabilities: () => [], drivePin: () => {}, nowCycles: () => 0, nowUs: () => 0, schedule: () => {} },
    netOf: () => null,
    peers: () => [],
    rng: () => 0.5,
});
inst.update({ cycles: 100, dtUs: 6.25, wires: new Map() });
inst.reset();
inst.destroy();
console.log('NEW_COMPONENT_VERIFY_PASS:', manifest.type, 'warnings=' + res.warnings.length);
`;

    try {
        if (fs.existsSync(esbuildBin)) {
            fs.writeFileSync(verifyEntry, verifyScript);
            execFileSync(
                esbuildBin,
                [verifyEntry, '--bundle', '--platform=node', '--format=esm', '--packages=external', '--loader:.wasm=binary', `--outfile=${verifyBundle}`],
                { cwd: repoRoot, stdio: 'pipe' },
            );
            execFileSync(process.execPath, [verifyBundle], { cwd: repoRoot, stdio: 'inherit' });
        } else {
            const validatorUrl = new URL('../src/core/manifest-validate.ts', import.meta.url).href;
            const logicUrl = new URL(`file://${logicPath}`).href;
            const directScript = verifyScript
                .replace(JSON.stringify(validatorPath), JSON.stringify(validatorUrl))
                .replace(JSON.stringify(logicPath), JSON.stringify(logicUrl));
            execFileSync(
                process.execPath,
                ['--no-warnings', '--experimental-transform-types', '--input-type=module', '-e', directScript],
                { cwd: repoRoot, stdio: 'inherit' },
            );
        }
    } finally {
        fs.rmSync(verifyTmpDir, { recursive: true, force: true });
    }
}
