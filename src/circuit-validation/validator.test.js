import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { FullCircuitValidator } from './engine.js';
import { analyzeCodeHardwareSync } from './sync-analyzer.js';
import { formatValidationError, validationCases } from './validation-examples.js';
import { validateComponentManifest } from '../components/component-schema.js';
import { createValidationIssue } from '../components/component-schema.js';

for (const testCase of validationCases) {
    test(testCase.name, () => {
        const validator = new FullCircuitValidator(testCase.project);
        const passed = validator.runValidation();

        assert.equal(passed, testCase.expectPass, `${testCase.name} pass/fail mismatch`);

        if (testCase.expectMessageIncludes) {
            const hasExpectedMessage = validator.errors.some(error =>
                formatValidationError(error).includes(testCase.expectMessageIncludes)
            );
            assert.ok(hasExpectedMessage, `${testCase.name} should include message: ${testCase.expectMessageIncludes}`);
        }

        if (testCase.expectSeverity) {
            const severityMatch = validator.errors.some(error =>
                String(error.severity || error.type || '').toLowerCase() === testCase.expectSeverity
            );
            assert.ok(severityMatch, `${testCase.name} should include severity ${testCase.expectSeverity}`);
        }

        if (testCase.expectRuleId) {
            const ruleMatch = validator.errors.some(error => error.ruleId === testCase.expectRuleId || error.id === testCase.expectRuleId);
            assert.ok(ruleMatch, `${testCase.name} should include rule ${testCase.expectRuleId}`);
        }

        if (testCase.expectVoltageNode) {
            const voltage = validator.calculateVoltageAtNode(testCase.expectVoltageNode);
            const [minVoltage, maxVoltage] = testCase.expectVoltageRange;

            assert.ok(
                voltage >= minVoltage && voltage <= maxVoltage,
                `${testCase.name} expected ${testCase.expectVoltageNode} to be between ${minVoltage}V and ${maxVoltage}V, got ${voltage}V`
            );
        }
    });
}

test('structured errors carry normalized metadata', () => {
    const validator = new FullCircuitValidator(validationCases.find(testCase => testCase.name === 'component_validation_blocks_overvoltage').project);
    validator.runValidation();

    const error = validator.errors.find(entry => entry.ruleId === 'demo-sensor-vin');

    assert.ok(error, 'expected the demo sensor rule to emit an error');
    assert.equal(error.severity, 'error');
    assert.equal(error.type, 'error');
    assert.deepEqual(error.compIds, ['demo_1']);
    assert.match(error.message, /Demo sensor VIN is 5\.00 V/);
});

test('component manifest schema validates representative manifests', () => {
    const unoManifest = JSON.parse(readFileSync(new URL('../components/openhw-arduino-uno/manifest.json', import.meta.url), 'utf8'));
    const maxManifest = JSON.parse(readFileSync(new URL('../components/max30102/manifest.json', import.meta.url), 'utf8'));

    for (const [name, manifest] of [
        ['openhw-arduino-uno', unoManifest],
        ['max30102', maxManifest],
    ]) {
        const result = validateComponentManifest(manifest);
        assert.ok(result.valid, `${name} manifest should be valid: ${result.errors.join('; ')}`);
    }
});

test('auto-fix suggestions are inferred for common wiring issues', () => {
    const issue = createValidationIssue({
        message: '⚠️ [Pushbutton pb_1] Warning: Button is completely disconnected.',
        severity: 'warn',
    });

    assert.equal(issue.autoFix, true);
    assert.match(issue.remediation || '', /wire the pushbutton|wire the component/i);
});

test('fast-run profile ignores warning-only rules for pass/fail', () => {
    const warningCase = validationCases.find(testCase => testCase.name === 'component_validation_warns_but_passes');
    const validator = new FullCircuitValidator(warningCase.project);
    const passed = validator.runValidation({ profile: 'fast-run' });

    assert.equal(passed, true);
    assert.equal(validator.errors.length, 0, 'fast-run should suppress warn/info checks');
});

test('waivers suppress matching errors', () => {
    const failingCase = validationCases.find(testCase => testCase.name === 'component_validation_blocks_overvoltage');
    const validator = new FullCircuitValidator(failingCase.project);

    const passed = validator.runValidation({
        waivers: [
            {
                ruleId: 'demo-sensor-vin',
                componentId: 'demo_1',
                reason: 'temporary lab exception',
            },
        ],
    });

    assert.equal(passed, true, 'waiver should allow run by suppressing fatal issue');
    assert.equal(validator.errors.length, 0);
    assert.equal(validator.lastRunMeta.ignoredErrors.length, 1);
});

const SYNC_ESP_PINS = [
    { id: '13', type: 'digital' }, { id: '34', type: 'digital' }, { id: '18', type: 'digital' },
    { id: '19', type: 'digital' }, { id: '23', type: 'digital' }, { id: '5', type: 'digital' },
    { id: '3V3', type: 'power' }, { id: 'GND.2', type: 'power' },
];
const SYNC_PICO_PINS = [
    { id: 'GP0', type: 'digital' }, { id: 'GP1', type: 'digital' }, { id: 'GP15', type: 'digital' },
    { id: 'GP26', type: 'digital' }, { id: 'GND', type: 'power' }, { id: '3V3', type: 'power' },
];

test('sync: ESP32 analogWrite anywhere does not warn about PWM', () => {
    const res = analyzeCodeHardwareSync({
        components: [{ id: 'esp1', type: 'openhw-esp32', pins: SYNC_ESP_PINS }],
        connections: [{ from: 'esp1:13', to: 'ext:1' }],
        code: 'void setup(){pinMode(13,OUTPUT);}\nvoid loop(){analogWrite(13,128);}',
    });
    assert.ok(!res.issues.some(i => i.message.includes('does not support hardware PWM')));
});

test('sync: ESP32 input-only GPIO34 driven as output warns', () => {
    const res = analyzeCodeHardwareSync({
        components: [{ id: 'esp1', type: 'openhw-esp32', pins: SYNC_ESP_PINS }],
        connections: [{ from: 'esp1:34', to: 'ext:1' }],
        code: 'void setup(){pinMode(34,OUTPUT);}\nvoid loop(){digitalWrite(34,HIGH);}',
    });
    assert.ok(res.issues.some(i => i.message.includes('Input-Only Pin')));
});

test('sync: ESP32 SPI.begin unwired warns, wired VSPI does not', () => {
    const bare = analyzeCodeHardwareSync({
        components: [{ id: 'esp1', type: 'openhw-esp32', pins: SYNC_ESP_PINS }],
        connections: [],
        code: '#include <SPI.h>\nvoid setup(){SPI.begin();}\nvoid loop(){}',
    });
    assert.ok(bare.issues.some(i => i.message.includes('SPI Mismatch')));

    const wired = analyzeCodeHardwareSync({
        components: [{ id: 'esp1', type: 'openhw-esp32', pins: SYNC_ESP_PINS }],
        connections: [{ from: 'esp1:18', to: 'nrf:SCK' }, { from: 'esp1:23', to: 'nrf:MOSI' }],
        code: '#include <SPI.h>\nvoid setup(){SPI.begin();}\nvoid loop(){}',
    });
    assert.ok(!wired.issues.some(i => i.message.includes('SPI Mismatch')));
});

test('sync: Pico Serial (USB) tolerates GP0 wiring; Serial1 does not', () => {
    const usb = analyzeCodeHardwareSync({
        components: [{ id: 'pico1', type: 'openhw-pico', pins: SYNC_PICO_PINS }],
        connections: [{ from: 'pico1:GP0', to: 'ext:1' }],
        code: 'void setup(){Serial.begin(115200);}\nvoid loop(){}',
    });
    assert.ok(!usb.issues.some(i => i.message.includes('Serial Conflict')));

    const uart = analyzeCodeHardwareSync({
        components: [{ id: 'pico1', type: 'openhw-pico', pins: SYNC_PICO_PINS }],
        connections: [{ from: 'pico1:GP0', to: 'ext:1' }],
        code: 'void setup(){Serial1.begin(115200);}\nvoid loop(){}',
    });
    assert.ok(uart.issues.some(i => i.message.includes('Serial Conflict')));
});

test('sync: Pico analogRead(A0) resolves to wired GP26 without mismatch', () => {
    const res = analyzeCodeHardwareSync({
        components: [{ id: 'pico1', type: 'openhw-pico', pins: SYNC_PICO_PINS }],
        connections: [{ from: 'pico1:GP26', to: 'pot:SIG' }],
        code: 'void setup(){pinMode(A0,INPUT);}\nvoid loop(){ int v=analogRead(A0); }',
    });
    assert.ok(!res.issues.some(i => i.message.includes('not wired')), JSON.stringify(res.issues));
    assert.ok(!res.issues.some(i => i.message.includes('analog-capable')), JSON.stringify(res.issues));
});
