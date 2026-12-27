// Unit tests for the deterministic peripheral models.
// Node 22 can execute the real TypeScript sources with type transformation;
// the small mirror below only appends `.ts` to relative import specifiers so
// the same extensionless imports Vite resolves also resolve in `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateComponentManifest } from './component-schema.js';

const repo = process.cwd();
const src = path.join(repo, 'src');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'emulator-components-'));
const folders = [
  'openhw-ads1115', 'openhw-sht31', 'openhw-bh1750', 'openhw-ina219', 'openhw-ds3231',
  'openhw-mcp3008', 'openhw-mcp23017', 'openhw-pcf8574', 'openhw-uln2003',
  'openhw-tb6612fng', 'openhw-ttp223', 'openhw-74hc138', 'openhw-st7735',
  'MQ2-gas-sensor', 'openhw-bme280', 'openhw-gps', 'openhw-ms5611',
  'openhw-sx1276', 'openhw-sim800l', 'openhw-membrane-keypad',
  'openhw-co5300', 'openhw-cst9220', 'openhw-bq27220', 'openhw-es8311',
  'openhw-bmi270', 'openhw-sc101iot', 'openhw-mosaico-interact',
];
const files = [
  'components/BaseComponent.ts', 'components/bridge-drive.ts', 'components/component-schema.js',
  'protocol-handlers/i2c-device.ts', 'protocol-handlers/spi-device.ts', 'protocol-handlers/pwm-device.ts',
  'protocol-handlers/uart-device.ts', 'protocol-handlers/radio-environment.ts',
  'components/openhw-7segment/logic.ts',
  ...folders.map((f) => `components/${f}/logic.ts`),
  // Mic models mirror here for the onMicrophoneRequest contract test only:
  // their manifests predate the pin-type schema field, so they stay out of
  // the schema-validated folder list above.
  'components/openhw-inmp441/logic.ts', 'components/openhw-sph0645/logic.ts',
  // ESP-Mosaico parts (esp-emulator examples/parts parity).
  'components/openhw-co5300/logic.ts', 'components/openhw-cst9220/logic.ts',
  'components/openhw-bq27220/logic.ts', 'components/openhw-es8311/logic.ts',
  'components/openhw-bmi270/logic.ts', 'components/openhw-sc101iot/logic.ts',
  'components/openhw-mosaico-interact/logic.ts',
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
const manifests = Object.fromEntries(folders.map((f) => [f,
  JSON.parse(fs.readFileSync(path.join(src, 'components', f, 'manifest.json'), 'utf8'))]));
const make = async (folder, cls, attrs = {}) => {
  const Klass = await load(`components/${folder}/logic.ts`, cls);
  const manifest = { ...manifests[folder], attrs: { ...manifests[folder].attrs, ...attrs } };
  const inst = new Klass(`${folder}_1`, manifest);
  const drives = [];
  inst._boardNetOf = (pin) => `board:${pin}`;
  inst._driveBoardPin = (boardPin, high) => drives.push([boardPin, high]);
  return { inst, drives };
};

test('all new manifests are schema-valid and have unique pin ids', () => {
  for (const folder of folders) {
    const manifest = manifests[folder];
    assert.ok(validateComponentManifest(manifest).valid, `${folder} manifest invalid`);
    const ids = manifest.pins.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, `${folder} has duplicate pins`);
  }
});

test('ADS1115 converts a selected single-ended channel and drives ALERT', async () => {
  const { inst, drives } = await make('openhw-ads1115', 'ADS1115Logic', { ain0: '1.65', gain: '2' });
  inst.update(0);
  // Config: OS=1, MUX=AIN0/GND (0x4000), PGA +/-2.048 (2<<9), 128 SPS.
  inst.onI2CWriteRegister(0x01, [0xc4, 0x83]);
  inst.update(9_000_000); // 1/128 s at 16 cycles/us
  const bytes = inst.onI2CReadRequest(0x00, 2);
  const code = (bytes[0] << 8) | bytes[1];
  assert.equal(code, Math.round(1.65 / 2.048 * 32767));
  assert.equal(inst.state.channel, 'AIN0-GND');
  assert.equal(inst.getPinVoltage('ALERT'), 5);
  assert.ok(drives.some(([p]) => p === 'board:ALERT'));
});

test('SHT31 measurement has valid CRCs and decodes back to the modelled values', async () => {
  const { inst } = await make('openhw-sht31', 'SHT31Logic', { temperature: '31.5', humidity: '62' });
  inst.onI2CWriteRegister(0x2c, [0x06]);
  inst.update(0);
  inst.update(16_000_000);
  const frame = inst.onI2CReadRequest(0x00, 6);
  const shtCrc = await load('components/openhw-sht31/logic.ts', 'shtCrc');
  assert.equal(frame[2], shtCrc(frame.slice(0, 2)));
  assert.equal(frame[5], shtCrc(frame.slice(3, 5)));
  const tRaw = (frame[0] << 8) | frame[1];
  const hRaw = (frame[3] << 8) | frame[4];
  assert.ok(Math.abs((tRaw / 65535 * 175) - 45 - 31.5) < 0.01);
  assert.ok(Math.abs((hRaw / 65535 * 100) - 62) < 0.01);
});

test('BH1750 reports modelled lux with MTreg scaling', async () => {
  const { inst } = await make('openhw-bh1750', 'BH1750Logic', { lux: '240', mtreg: '69' });
  inst.onI2CWriteRegister(0x10, []);
  inst.update(0);
  inst.update(130_000_000);
  const [hi, lo] = inst.onI2CReadRequest(0x00, 2);
  assert.equal((hi << 8) | lo, Math.round(240 / 1.2));
});

test('INA219 scales shunt/bus/current/power and address pins', async () => {
  const { inst } = await make('openhw-ina219', 'INA219Logic', { busVoltage: '5', shuntVoltage: '0.0125', shuntOhms: '0.1' });
  const read16 = (reg) => { const b = inst.onI2CReadRequest(reg, 2); return (b[0] << 8) | b[1]; };
  assert.equal(read16(0x01), Math.round(0.0125 / 0.00004));
  assert.equal(read16(0x02) >> 3, Math.round(5 / 0.004));
  assert.equal(read16(0x04), Math.round(0.125 / 0.0001));
  assert.equal(read16(0x03), Math.round(0.625 / 0.002));
  inst.onPinStateChange('A0', true);
  assert.equal(inst.getI2CAddress(), 0x41);
});

test('DS3231 BCD time advances from cycles and SQW toggles', async () => {
  const { inst, drives } = await make('openhw-ds3231', 'DS3231Logic', { epoch: '1767225600' });
  inst.onI2CWriteRegister(0x00, [0x05]);
  inst.onI2CWriteRegister(0x07, [0x00]); // INTCN clear -> 1 Hz SQW
  inst.update(0);
  inst.update(16_000_000);
  assert.equal(inst.onI2CReadRequest(0x00, 1)[0], 0x06);
  inst.update(24_000_000);
  assert.equal(inst.getPinVoltage('SQW'), 0);
  assert.ok(drives.some(([p]) => p === 'board:SQW'));
});

test('MCP3008 returns the selected channel in the SPI reply', async () => {
  const { inst } = await make('openhw-mcp3008', 'MCP3008Logic', { ch1: '2.5', vref: '5' });
  inst.onPinStateChange('CS', false);
  assert.equal(inst.onSPIByte(0x90), 0x00); // single-ended CH1
  const mid = inst.onSPIByte(0x00);
  const low = inst.onSPIByte(0x00);
  const code = (mid << 2) | (low >> 6);
  assert.equal(code, 512);
  assert.equal(inst.getCode(), 512);
});

test('MCP23017 writes output latches and raises INT on input change', async () => {
  const { inst, drives } = await make('openhw-mcp23017', 'MCP23017Logic');
  inst.onI2CWriteRegister(0x00, [0x00]); // all port A outputs
  inst.onI2CWriteRegister(0x14, [0xa5]);
  assert.equal(inst.getPinVoltage('GPIOA0'), 5);
  assert.equal(inst.getPinVoltage('GPIOA1'), 0);
  assert.ok(drives.some(([p, high]) => p === 'board:GPIOA0' && high));
  inst.onI2CWriteRegister(0x00, [0xff]); // inputs
  inst.onI2CWriteRegister(0x04, [0x01]); // GPINTEN bit 0
  inst.onPinStateChange('GPIOA0', false);
  assert.equal(inst.getPinVoltage('INTA'), 0);
  assert.ok(drives.some(([p, high]) => p === 'board:INTA' && !high));
});

test('PCF8574 quasi-bidirectional read reflects external low and asserts INT', async () => {
  const { inst, drives } = await make('openhw-pcf8574', 'PCF8574Logic');
  inst.onI2CWriteRegister(0x00, [0xff]);
  assert.equal(inst.onI2CReadRequest(0x00, 1)[0], 0xff);
  inst.onPinStateChange('P3', false);
  assert.equal(inst.onI2CReadRequest(0x00, 1)[0], 0xf7);
  assert.equal(inst.getPinVoltage('INT'), 0);
  assert.ok(drives.some(([p, high]) => p === 'board:INT' && !high));
});

test('ULN2003 counts half-steps and infers direction from phase order', async () => {
  const { inst } = await make('openhw-uln2003', 'ULN2003Logic');
  const set = (v) => ['IN1', 'IN2', 'IN3', 'IN4'].forEach((p, i) => { inst.pins[p].voltage = (v & (1 << i)) ? 5 : 0; });
  const seq = [0x01, 0x03, 0x02, 0x06, 0x04, 0x0c, 0x08, 0x09];
  for (const v of seq) { set(v); inst.onPinStateChange('IN1'); }
  assert.equal(inst.getSteps(), 7);
  assert.equal(inst.getAngle(), 7 * 360 / 4096);
  assert.equal(inst.state.direction, 1);
  set(0x08); inst.onPinStateChange('IN1'); // reverse one step
  assert.equal(inst.getSteps(), 6);
  assert.equal(inst.state.direction, -1);
});

test('TB6612FNG maps PWM + direction pins to H-bridge outputs', async () => {
  const { inst, drives } = await make('openhw-tb6612fng', 'TB6612FNGLogic');
  inst.onPinStateChange('AIN1', true);
  inst.onPWMSignal('PWMA', 1000, 0.6, 600);
  assert.equal(inst.state.speedA, 0.6);
  assert.equal(inst.state.dirA, 'forward');
  assert.equal(inst.getPinVoltage('AO1'), 5);
  assert.equal(inst.getPinVoltage('AO2'), 0);
  inst.onPinStateChange('STBY', false);
  assert.equal(inst.state.dirA, 'standby');
  assert.equal(inst.getPinVoltage('AO1'), 0);
  assert.ok(drives.some(([p]) => p === 'board:AO1'));
});

test('TTP223 holds the output for the configured cycle window', async () => {
  const { inst } = await make('openhw-ttp223', 'TTP223Logic', { holdCycles: '100' });
  inst.onEvent({ type: 'touch' });
  assert.equal(inst.getPinVoltage('OUT'), 5);
  inst.onEvent({ type: 'release', cycles: 1000 });
  inst.update(1050);
  assert.equal(inst.getPinVoltage('OUT'), 5);
  inst.update(1100);
  assert.equal(inst.getPinVoltage('OUT'), 0);
});

test('74HC138 drives exactly one active-low output', async () => {
  const { inst, drives } = await make('openhw-74hc138', 'HC138Logic');
  inst.pins.G1.voltage = 5;
  inst.pins.A.voltage = 5;
  inst.pins.B.voltage = 0;
  inst.pins.C.voltage = 0;
  inst.onPinStateChange('A');
  assert.equal(inst.getSelected(), 1);
  assert.equal(inst.getPinVoltage('Y1'), 0);
  assert.equal(inst.getPinVoltage('Y0'), 5);
  assert.equal(inst.getDecoded(), 0xfd);
  assert.ok(drives.some(([p, high]) => p === 'board:Y1' && !high));
});

test('ST7735 writes RGB565 pixels into its persistent framebuffer', async () => {
  const { inst } = await make('openhw-st7735', 'ST7735Logic');
  inst.onPinStateChange('CS', false);
  const data = (b) => { inst.pins.DC.voltage = 5; inst.onPinStateChange('DC', true); inst.onSPIByte(b); };
  const cmd = (b) => { inst.pins.DC.voltage = 0; inst.onPinStateChange('DC', false); inst.onSPIByte(b); };
  cmd(0x11); // sleep out
  cmd(0x2a); [0, 5, 0, 6].forEach(data); // x window 5..6
  cmd(0x2b); [0, 7, 0, 7].forEach(data); // y 7
  cmd(0x2c);
  [0x12, 0x34, 0xab, 0xcd].forEach(data);
  assert.equal(inst.getPixel(5, 7), 0x1234);
  assert.equal(inst.getPixel(6, 7), 0xabcd);
  assert.equal(inst.getWritten(), 2);
  assert.equal(inst.framebufferView().length, 128 * 160);
});

test('7-segment sync snapshot is a deep copy of the fixed state shape', async () => {
  const SevenSeg = await load('components/openhw-7segment/logic.ts', 'Wokwi7SegmentLogic');
  const inst = new SevenSeg('seg_1', { type: 'openhw-7segment', attrs: { digits: '2' }, pins: [], telemetry: {} });
  inst.state.digitSegments[1].G = true;
  inst.state.colon = true;
  const originalDigit = inst.state.digitSegments[1];
  const snap = inst.getSyncState();
  assert.deepEqual(snap, {
    digitSegments: [
      { A: false, B: false, C: false, D: false, E: false, F: false, G: false, DP: false },
      { A: false, B: false, C: false, D: false, E: false, F: false, G: true, DP: false },
    ],
    colon: true,
  });
  snap.digitSegments[1].G = false;
  assert.equal(originalDigit.G, true); // mutating the snapshot cannot corrupt the source object
});

test('PWMProtocol still emits the same settled averages after the one-pass change', async () => {
  const PWM = await load('protocol-handlers/pwm-device.ts', 'PWMProtocol');
  const inst = new PWM('pwm_1', { type: 'openhw-buzzer', attrs: {}, pins: [{ id: 'IN+', type: 'input' }] });
  let now = 0;
  inst._runner = { getSimulatedTimeMs: () => (now += 20) };
  for (let i = 0; i < 4; i++) inst.onPWM('IN+', { frequencyHz: 1000 + i, dutyCycle: 0.5, pulseUs: 500 + i, periodUs: 1000 });
  assert.equal(inst.state.pwmFrequencyHz, 1001.5);
  assert.equal(inst.state.pwmDutyCycle, 0.5);
  assert.equal(inst.state.pwmPulseUs, 501.5);
});

test('DS3231 repeated-start pointer write does not reset seconds', async () => {
  const { inst } = await make('openhw-ds3231', 'DS3231Logic', { epoch: '1767225600' });
  inst.onI2CWriteRegister(0x00, [0x30]); // set seconds = 30 BCD
  assert.equal(inst.onI2CReadRequest(0x00, 1)[0], 0x30);
  inst.onI2CWriteRegister(0x00, []); // pointer-only write (repeated start)
  assert.equal(inst.onI2CReadRequest(0x00, 1)[0], 0x30);
});

test('MCP23017 datasheet BANK=0 map: GPIO read returns OLAT pattern', async () => {
  const { inst } = await make('openhw-mcp23017', 'MCP23017Logic');
  inst.onI2CWriteRegister(0x00, [0x00]); // IODIRA = outputs
  inst.onI2CWriteRegister(0x14, [0xa5]); // OLATA = 0xA5
  assert.equal(inst.onI2CReadRequest(0x12, 1)[0], 0xa5); // GPIOA
  assert.equal(inst.onI2CReadRequest(0x14, 1)[0], 0xa5); // OLATA
});

test('MCP23017 GPPU (0x0C) readback is not aliased onto GPINTEN (0x04)', async () => {
  const { inst } = await make('openhw-mcp23017', 'MCP23017Logic');
  inst.onI2CWriteRegister(0x0c, [0xff]); // GPPUA pull-ups on
  assert.equal(inst.onI2CReadRequest(0x0c, 1)[0], 0xff);
  assert.equal(inst.onI2CReadRequest(0x04, 1)[0], 0x00); // GPINTENA untouched
  inst.onI2CWriteRegister(0x0d, [0x3c]); // GPPUB
  assert.equal(inst.onI2CReadRequest(0x0d, 1)[0], 0x3c);
});

test('PCF8574 single-byte write latches the port byte', async () => {
  const { inst } = await make('openhw-pcf8574', 'PCF8574Logic');
  // Register-less device: bus layer delivers lone byte as reg=<byte>, data=[].
  inst.onI2CWriteRegister(0xf0, []);
  assert.equal(inst.state.latch, 0xf0);
});

test('MCP3008 standard framing decodes channel from byte1', async () => {
  const { inst } = await make('openhw-mcp3008', 'MCP3008Logic', { ch1: '2.5', vref: '5' });
  inst.onCSAssert();
  inst.onSPIByteReceived(0x01, 0);
  inst.onSPIByteReceived(0x90, 1); // SGL=1, CH1
  assert.equal(inst.getCode(), Math.round(2.5 / 5 * 1023));
  inst.onSPIByteReceived(0x00, 2);
  assert.equal(inst.onSPIByteExchange(0x00, 1), (inst.getCode() >> 2) & 0xff);
});

test('MQ2 AO scales with the real VCC pin voltage, not the 5V fallback', async () => {
  const { inst } = await make('MQ2-gas-sensor', 'GasSensorLogic', { gasLevel: '600' });
  inst.pins.VCC.voltage = 3.3;
  inst.update(0);
  assert.ok(Math.abs(inst.getPinVoltage('AO') - (600 / 1023) * 3.3) < 0.01,
    `AO=${inst.getPinVoltage('AO')}`);
});

test('SHT31 measurement starts at command byte arrival, not at read drain', async () => {
  const { inst } = await make('openhw-sht31', 'SHT31Logic', { temperature: '24.5', humidity: '48.0' });
  inst.update(0);
  inst.onI2CStart(0x44, false);
  inst.onI2CByte(-1, 0x2c);
  inst.onI2CByte(-1, 0x06);
  // No STOP/drain commit yet: conversion must already be running.
  assert.equal(inst.state.ready, false);
  inst.update(16_000_000); // >> 15ms at the default 16 cycles/us
  assert.equal(inst.state.ready, true);
  const frame = inst.onI2CReadRequest(0, 6);
  assert.equal(frame[0], 0x65); // (24.5+45)/175*65535 = 26030 = 0x65AE
});

test('INMP441/SPH0645 onMicrophoneRequest emits the exact engine pattern frames', async () => {
  // esp32sim i2s_feed DMA-RX contract frames: [L,R] stereo i16, repeating.
  const pat = [0x1234, -2345, 0x5678, 0x1111, -30000, 30000, -1, 1];
  for (const folder of ['openhw-inmp441', 'openhw-sph0645']) {
    const Klass = await load(`components/${folder}/logic.ts`, 'Logic');
    const manifest = JSON.parse(fs.readFileSync(path.join(src, 'components', folder, 'manifest.json'), 'utf8'));
    const inst = new Klass(`${folder}_mic`, { ...manifest, attrs: { ...(manifest.attrs || {}) } });
    assert.equal(typeof inst.onMicrophoneRequest, 'function', `${folder} implements the contract`);
    const a = inst.onMicrophoneRequest(6, 16000);
    assert.ok(a instanceof Int16Array);
    assert.equal(a.length, 12);
    // Chunk 1 = pattern frames 0..3 then 0..1 (absolute counter).
    assert.deepEqual([...a], [...pat, pat[0], pat[1], pat[2], pat[3]]);
    // Chunk 2 continues the absolute counter (frames 6..7 = pattern 2..3).
    const b = inst.onMicrophoneRequest(2, 16000);
    assert.deepEqual([...b], [pat[4], pat[5], pat[6], pat[7]]);
    assert.equal(inst.state.micFramesFed, 8);
    assert.equal(inst.onMicrophoneRequest(0, 16000).length, 0);
  }
});

test('BME280 chip-id, trims, forced mode and exact ADC burst compensation', async () => {
  const { inst } = await make('openhw-bme280', 'BME280Logic', {});
  const BME280 = await load('components/openhw-bme280/logic.ts', 'BME280Logic');
  assert.equal(inst.onI2CReadRequest(0xd0, 1)[0], 0x60); // chip ID
  // Trim readback: dig_P1=32768 (0x8000 LE), dig_T2=8192 (0x2000 LE),
  // dig_H2=8192, dig_H1=0.
  assert.deepEqual(inst.onI2CReadRequest(0x88, 2), [0x00, 0x80]);
  assert.deepEqual(inst.onI2CReadRequest(0x9c, 2), [0x00, 0x20]);
  assert.deepEqual(inst.onI2CReadRequest(0xe1, 2), [0x00, 0x20]);
  assert.equal(inst.onI2CReadRequest(0xa1, 1)[0], 0x00);
  // Forced mode: ctrl_hum then ctrl_meas (osrs x1/x1, forced = 0x25).
  inst.update(0);
  inst.onI2CWriteRegister(0xf2, [0x01]);
  inst.onI2CWriteRegister(0xf4, [0x25]);
  assert.equal(inst.state.measuring, true);
  assert.equal(inst.onI2CReadRequest(0xf3, 1)[0] & 0x08, 0x08); // status.measuring
  inst.update(16_000_000); // 1 s at the default 16 cycles/us >> 10 ms
  assert.equal(inst.state.measuring, false);
  assert.equal(inst.onI2CReadRequest(0xf4, 1)[0], 0x24); // mode fell back to sleep
  // Burst 0xF7..0xFE: default attrs land on exact ADC words
  // P=524288 (20-bit), T=256000 (20-bit), H=36000 (16-bit).
  const burst = inst.onI2CReadRequest(0xf7, 8);
  const adcP = (burst[0] << 12) | (burst[1] << 4) | (burst[2] >> 4);
  const adcT = (burst[3] << 12) | (burst[4] << 4) | (burst[5] >> 4);
  const adcH = (burst[6] << 8) | burst[7];
  assert.equal(adcP, 524288);
  assert.equal(adcT, 256000);
  assert.equal(adcH, 36000);
  const comp = BME280.compensate(adcT, adcP, adcH);
  assert.equal(comp.temperature, 25.0);
  assert.equal(comp.pressure, 100000);
  assert.equal(comp.humidity, 45.0);
  // Soft reset clears ctrl_meas/ctrl_hum.
  inst.onI2CWriteRegister(0xe0, [0xb6]);
  assert.equal(inst.onI2CReadRequest(0xf4, 1)[0], 0x00);
  assert.equal(inst.onI2CReadRequest(0xf2, 1)[0], 0x00);
});

test('BME280 non-default attrs round-trip within ADC quantization', async () => {
  const { inst } = await make('openhw-bme280', 'BME280Logic', { temperature: '30', pressure: '101325', humidity: '50' });
  const BME280 = await load('components/openhw-bme280/logic.ts', 'BME280Logic');
  const burst = inst.onI2CReadRequest(0xf7, 8);
  const adcP = (burst[0] << 12) | (burst[1] << 4) | (burst[2] >> 4);
  const adcT = (burst[3] << 12) | (burst[4] << 4) | (burst[5] >> 4);
  const adcH = (burst[6] << 8) | burst[7];
  const comp = BME280.compensate(adcT, adcP, adcH);
  // Quantization: 1 LSB = 0.0001 C / 0.19 Pa / 0.00125 %RH.
  assert.ok(Math.abs(comp.temperature - 30) < 0.001, `T=${comp.temperature}`);
  assert.ok(Math.abs(comp.pressure - 101325) < 0.2, `P=${comp.pressure}`);
  assert.ok(Math.abs(comp.humidity - 50) < 0.002, `H=${comp.humidity}`);
});

test('GPS emits checksummed GGA+RMC at 1 Hz with modelled coordinates', async () => {
  const { inst } = await make('openhw-gps', 'GPSLogic', {});
  const drain = () => {
    let text = '';
    let b;
    while ((b = inst.getNextTXByte()) !== null) text += String.fromCharCode(b);
    return text;
  };
  const checksumOk = (line) => {
    const m = /^\$(.*)\*([0-9A-F]{2})$/.exec(line);
    if (!m) return false;
    let cs = 0;
    for (const ch of m[1]) cs ^= ch.charCodeAt(0);
    return cs === parseInt(m[2], 16);
  };
  inst.update(0);
  const first = drain();
  const lines = first.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*'));
  assert.ok(lines[1].startsWith('$GPRMC,123519,A,4807.038,N,01131.000,E,0.0,0.0,230394,,,A*'));
  assert.ok(checksumOk(lines[0]), lines[0]);
  assert.ok(checksumOk(lines[1]), lines[1]);
  // Coordinate decode: NMEA quantization 1e-4 minutes.
  const lat = 48 + 7.038 / 60;
  const lon = 11 + 31.0 / 60;
  assert.ok(Math.abs(lat - 48.1173) < 1e-9);
  assert.ok(Math.abs(lon - 11.516667) < 1e-6);
  // No re-emission inside the 1 s period; a pair again after it.
  inst.update(8_000_000); // 0.5 s at 16 cycles/us
  assert.equal(drain(), '');
  inst.update(16_000_001); // >1 s
  assert.equal(drain().trim().split('\r\n').length, 2);
  assert.equal(inst.state.sentencesEmitted >= 4, true);
});

test('MS5611 PROM coefficients, D1/D2 conversions and exact compensation', async () => {
  const { inst } = await make('openhw-ms5611', 'MS5611Logic', {});
  const MS5611 = await load('components/openhw-ms5611/logic.ts', 'MS5611Logic');
  const prom = (reg) => inst.onI2CReadRequest(reg, 2);
  assert.deepEqual(prom(0xa2), [0x80, 0x00]); // C1 = 32768
  assert.deepEqual(prom(0xa4), [0x9c, 0x40]); // C2 = 40000
  assert.deepEqual(prom(0xaa), [0x75, 0x30]); // C5 = 30000
  const adcRead = () => {
    inst.onI2CWriteRegister(0x00, []);
    const b = inst.onI2CReadRequest(0x00, 3);
    return (b[0] << 16) | (b[1] << 8) | b[2];
  };
  inst.onI2CWriteRegister(0x46, []); // D1 conversion, OSR 4096
  assert.equal(adcRead(), 11520000);
  inst.onI2CWriteRegister(0x56, []); // D2 conversion, OSR 4096
  assert.equal(adcRead(), 7680000);
  const comp = MS5611.compensate(11520000, 7680000);
  assert.equal(comp.pressurePa, 100000);
  assert.equal(comp.temperatureC, 20.0);
});

test('SX1276 register file: version, Frf, OpMode sleep rule, DIO mapping, IRQ W1C, FIFO TX/RX', async () => {
  const { inst: rx } = await make('openhw-sx1276', 'SX1276Logic', {});
  const SX1276 = await load('components/openhw-sx1276/logic.ts', 'SX1276Logic');
  const rxManifest = manifests['openhw-sx1276'];
  const tx = new SX1276('sx1276_tx_1', rxManifest);
  const txn = (dev, bytes) => bytes.map((b, i) => dev.onSPIByteExchange(b, i));
  const wr = (dev, reg, ...data) => txn(dev, [0x80 | reg, ...data]);
  const rd = (dev, reg, n = 1) => txn(dev, [reg, ...Array(n).fill(0)]).slice(1);

  assert.equal(rd(tx, 0x42)[0], 0x12); // RegVersion
  assert.deepEqual(rd(tx, 0x06, 3), [0x6c, 0x80, 0x00]); // POR Frf = 434 MHz
  assert.equal(rd(tx, 0x0e)[0], 0x80); // POR FifoTxBaseAddr
  assert.equal(tx.state.frequencyHz, 434000000);

  // LongRangeMode changes only in Sleep: POR is Standby FSK (0x01).
  wr(tx, 0x01, 0x80);
  assert.equal(rd(tx, 0x01)[0], 0x00); // bit7 locked out in Standby; mode bits (Sleep) still applied → FSK Sleep
  wr(tx, 0x01, 0x00); // Sleep (already there)
  wr(tx, 0x01, 0x80); // LoRa Sleep
  assert.equal(rd(tx, 0x01)[0], 0x80);
  wr(tx, 0x06, 0xd9, 0x00, 0x00); // 868 MHz
  assert.deepEqual(rd(tx, 0x06, 3), [0xd9, 0x00, 0x00]);
  assert.equal(tx.state.frequencyHz, 868000000);
  wr(tx, 0x01, 0x01); // in Sleep: LongRange change allowed → FSK Standby 0x01
  wr(tx, 0x01, 0x80); // in Standby: bit7 locked (stays FSK), mode bits apply → FSK Sleep 0x00
  assert.equal(rd(tx, 0x01)[0], 0x00);
  wr(tx, 0x01, 0x00); // Sleep FSK
  wr(tx, 0x01, 0x80); // LoRa Sleep again
  assert.equal(rd(tx, 0x01)[0], 0x80);

  wr(tx, 0x40, 0x40); // DIO0 = TxDone mapping
  assert.equal(rd(tx, 0x40)[0], 0x40);
  wr(tx, 0x41, 0x00);
  assert.equal(rd(tx, 0x41)[0], 0x00);

  // RX peer: same frequency, LoRa RX-continuous.
  wr(rx, 0x01, 0x00); wr(rx, 0x01, 0x80);
  wr(rx, 0x06, 0xd9, 0x00, 0x00);
  wr(rx, 0x01, 0x85);
  assert.equal(rd(rx, 0x01)[0], 0x85);

  // TX payload "P2PROTO!" (8 bytes) at FIFO TX base 0x80.
  const payload = [0x50, 0x32, 0x50, 0x52, 0x4f, 0x54, 0x4f, 0x21];
  wr(tx, 0x0d, 0x80); // FifoAddrPtr
  wr(tx, 0x22, 8); // PayloadLength
  wr(tx, 0x00, ...payload);
  wr(tx, 0x01, 0x81); // Standby
  wr(tx, 0x01, 0x83); // TX → TxDone + airwaves
  assert.equal(rd(tx, 0x12)[0] & 0x08, 0x08); // TxDone bit
  assert.equal(tx.state.txPackets, 1);
  assert.equal(tx.state.lastTxHex, '503250524f544f21');
  wr(tx, 0x12, 0x08); // W1C clear TxDone
  assert.equal(rd(tx, 0x12)[0] & 0x08, 0);
  wr(tx, 0x01, 0x81);

  // RX peer landed the packet in its FIFO.
  assert.equal(rx.state.rxPackets, 1);
  assert.equal(rd(rx, 0x12)[0] & 0x40, 0x40); // RxDone
  assert.equal(rd(rx, 0x13)[0], 8); // RxNbBytes
  assert.equal(rd(rx, 0x10)[0], 0x00); // FifoRxCurrentAddr = RxBase
  wr(rx, 0x0d, 0x00);
  assert.deepEqual(rd(rx, 0x00, 8), payload);

  // NRST pulse restores POR state.
  tx.onPinStateChange('NRST', false, 0);
  assert.equal(rd(tx, 0x42)[0], 0x12);
  assert.equal(rd(tx, 0x01)[0], 0x01);
  assert.deepEqual(rd(tx, 0x06, 3), [0x6c, 0x80, 0x00]);
  assert.equal(tx.state.txPackets, 0);
  tx.onDestroy(); rx.onDestroy();
});

test('SIM800L AT subset: echo toggle, CMGF, CMGS prompt/body/Ctrl-Z, CSQ, CREG, ERROR', async () => {
  const { inst } = await make('openhw-sim800l', 'SIM800LLogic', {});
  const drain = () => {
    let s = '';
    let b;
    while ((b = inst.getNextTXByte()) !== null) s += String.fromCharCode(b);
    return s;
  };
  const feed = (text) => { for (let i = 0; i < text.length; i++) inst.onUARTByte(text.charCodeAt(i) & 0xff); };

  inst.update(0);
  assert.equal(drain(), 'RDY\r\n'); // boot URC

  feed('AT\r\n');
  assert.equal(drain(), 'AT\r\r\nOK\r\n'); // echo on by default (bytes verbatim, then CRLF result)
  feed('AT+CSQ\r\n');
  assert.equal(drain(), 'AT+CSQ\r\r\n+CSQ: 23,99\r\n\r\nOK\r\n');

  feed('ATE0\r\n');
  assert.equal(drain(), 'ATE0\r\r\nOK\r\n'); // echoed once, then echo off
  feed('AT+CSQ\r\n');
  assert.equal(drain(), '\r\n+CSQ: 23,99\r\n\r\nOK\r\n'); // no echo
  assert.equal(inst.state.echoOn, false);

  feed('AT+CMGF=1\r\n');
  assert.equal(drain(), '\r\nOK\r\n');
  assert.equal(inst.state.textMode, true);

  feed('AT+CMGS="+15551234567"\r\n');
  assert.equal(drain(), '\r\n> ');
  feed('PROTO-P2-OK');
  assert.equal(drain(), ''); // body bytes are not echoed / answered yet
  feed('\x1a');
  assert.equal(drain(), '\r\n+CMGS: 1\r\n\r\nOK\r\n');
  assert.equal(inst.state.smsSent, 1);
  assert.equal(inst.state.lastSmsBody, 'PROTO-P2-OK');
  assert.equal(inst.state.lastCmgsRef, 1);

  feed('AT+CREG?\r\n');
  assert.equal(drain(), '\r\n+CREG: 0,1\r\n\r\nOK\r\n');
  feed('AT+FOOBAR\r\n');
  assert.equal(drain(), '\r\nERROR\r\n');

  feed('ATE1\r\n');
  assert.equal(drain(), '\r\nOK\r\n');
  assert.equal(inst.state.echoOn, true);
});

test('Membrane keypad derives its contact pair from post-construction pressedKey attrs', async () => {
  const { inst } = await make('openhw-membrane-keypad', 'KeypadLogic', {});
  assert.deepEqual(inst.getMnaStamps(), []);
  // Runners apply instance attrs into state after construction:
  inst.setState({ pressedKey: '7' });
  inst.update();
  assert.deepEqual(inst.getMnaStamps(), [{ pins: ['R3', 'C1'], g: 1000 }]);
  assert.deepEqual(inst.state.connectedPair, ['R3', 'C1']);
  inst.setState({ pressedKey: null });
  assert.deepEqual(inst.getMnaStamps(), []);
});

// ── ESP-Mosaico parts (upstream esp-emulator example vectors) ─────────────

test('CO5300: opcode-word frames, window+RMAWR split pixel, render rows, brightness', async () => {
  const { inst } = await make('openhw-co5300', 'CO5300Logic', {});
  const cmd = (c, args = []) => inst.onQspiTransfer([0x02, 0, c, 0, ...args], false);
  cmd(0x11); cmd(0x29);
  const first = inst.renderRows(); // drain the initial whole-dark-panel rows
  assert.equal(first.firstRow, 0);
  assert.equal(first.rowCount, 480);
  const span = (a) => [a >> 8, a & 0xff];
  cmd(0x2a, [...span(10), ...span(11)]);
  cmd(0x2b, [...span(100), ...span(101)]);
  const px = [0xf8, 0x00, 0xf8, 0x00, 0xf8, 0x00, 0xf8, 0x00]; // 4 red RGB565
  inst.onQspiTransfer([0x32, 0, 0x2c, 0], true);
  inst.onQspiTransfer(px.slice(0, 3), true); // cut inside pixel 2
  inst.onQspiTransfer(px.slice(3), false);
  assert.equal(inst.getWritten(), 4);
  assert.equal(inst.getPixel(10, 100), 0xff0000);
  assert.equal(inst.getPixel(11, 101), 0xff0000);
  const rows = inst.renderRows();
  assert.equal(rows.firstRow, 100);
  assert.equal(rows.rowCount, 2);
  assert.deepEqual([...rows.data.subarray(10 * 4, 12 * 4)], [255, 0, 0, 255, 255, 0, 0, 255]);
  assert.equal(inst.renderRows(), null);
  cmd(0x51, [204]);
  assert.equal(inst.brightness, 204);
  assert.equal(inst.state.brightness, 204);
});

test('CST9220: ids, resolution, touch report bytes, release reported once', async () => {
  const { inst } = await make('openhw-cst9220', 'CST9220Logic', {});
  const rd = (reg, n) => { inst.onI2CWriteRegister(reg >> 8, [reg & 0xff]); return inst.onI2CReadRequest(0, n); };
  assert.deepEqual(rd(0xd204, 4), [0x54, 0x68, 0x20, 0x92]);
  assert.deepEqual(rd(0xd1f8, 4), [0xe0, 0x01, 0xe0, 0x01]);
  assert.deepEqual(rd(0xd000, 7), [0, 0, 0, 0, 0, 0, 0]);
  inst.onEvent({ type: 'touch-down', x: 300, y: 45 });
  inst.update(16000); // first poll stamps the press time
  assert.deepEqual(rd(0xd000, 7), [0x06, 0x12, 0x02, 0xcd, 0x10, 1, 0xab]);
  inst.onEvent({ type: 'touch-up' });
  inst.update(2_000_000); // >50 ms min press at 16 cycles/us
  assert.deepEqual(rd(0xd000, 7), [0, 0, 0, 0, 0, 1, 0xab]);
  inst.onI2CWriteRegister(0xd0, [0x00, 0xab]); // driver ACK
  assert.deepEqual(rd(0xd000, 7), [0, 0, 0, 0, 0, 0, 0]);
});

test('BQ27220: SBS defaults, Control() device number, unseal keys, set battery', async () => {
  const { inst } = await make('openhw-bq27220', 'BQ27220Logic', {});
  const word = (cmd) => { const b = inst.onI2CReadRequest(cmd, 2); return b[0] | (b[1] << 8); };
  assert.equal(word(0x2c), 80);
  assert.equal(word(0x08), 3900);
  assert.equal(word(0x06), 2982);
  assert.equal(word(0x10), 1600);
  assert.equal(word(0x0a), 0);
  assert.equal(word(0x3a) >> 1 & 3, 3); // sealed
  inst.onI2CWriteRegister(0x00, [0x01, 0x00]);
  assert.equal(word(0x40), 0x0220);
  assert.equal(word(0x3e), 0x0001);
  inst.onI2CWriteRegister(0x00, [0x14, 0x04]);
  inst.onI2CWriteRegister(0x00, [0x72, 0x36]);
  assert.equal(word(0x3a) >> 1 & 3, 2); // unsealed
  inst.onEvent({ type: 'battery-set', charge: 100, current: -250 });
  assert.equal(word(0x2c), 100);
  assert.equal((word(0x0c) << 16) >> 16, -250);
  assert.equal(word(0x0a), 0x0201); // discharging | full
});

test('ES8311: register readback + fixed identity, DAC gain/mute/PA, mic feed + tone', async () => {
  const { inst } = await make('openhw-es8311', 'ES8311Logic', {});
  inst.onI2CWriteRegister(0x09, [0x0c, 0x0d]);
  assert.deepEqual(inst.onI2CReadRequest(0x09, 2), [0x0c, 0x0d]);
  assert.deepEqual(inst.onI2CReadRequest(0xfd, 2), [0x83, 0x11]);
  inst.onI2CWriteRegister(0xfd, [0x00]);
  assert.deepEqual(inst.onI2CReadRequest(0xfd, 1), [0x83]);
  inst.onI2CWriteRegister(0x32, [0xbf]); // 0 dB
  inst.setPinVoltage('PA', 0);
  for (let i = 0; i < 16; i++) inst.onI2SFrame(0, (32767 << 16) | 0, 32);
  assert.ok(inst.drainAudioOut().every((s) => s === 0), 'PA low silences');
  inst.setPinVoltage('PA', 3.3);
  inst.onI2SFrame(0, (32767 << 16) | 0, 16); // esp32sc TX-tap shape: shifted sample, bits=16
  assert.equal(inst.drainAudioOut()[0], 32767);
  inst.onI2CWriteRegister(0x31, [0x60]); // mute
  inst.onI2SFrame(0, (32767 << 16) | 0, 32);
  assert.equal(inst.drainAudioOut()[0], 0);
  inst.onI2CWriteRegister(0x31, [0x00]);
  inst.feedAudioIn([0x1234, -0x1234]);
  const mic = inst.onMicrophoneRequest(2, 16000);
  assert.deepEqual([...mic], [0x1234, 0x1234, -0x1234, -0x1234]);
  inst.onEvent({ type: 'tone', hz: 1000 });
  const tone = inst.onMicrophoneRequest(800, 16000);
  let peak = 0;
  for (const s of tone) peak = Math.max(peak, Math.abs(s));
  assert.ok(peak >= 8000 && peak <= 8400, `-12 dBFS tone peak ${peak}`);
});

test('BMI270: chip id, config upload handshake, scaled axes, tilt', async () => {
  const { inst } = await make('openhw-bmi270', 'BMI270Logic', {});
  const rd = (reg, n) => inst.onI2CReadRequest(reg, n);
  const axes = () => { const d = rd(0x0c, 12); return Array.from({ length: 6 }, (_, i) => (d[2 * i] | (d[2 * i + 1] << 8)) << 16 >> 16); };
  assert.deepEqual(rd(0x00, 1), [0x24]);
  inst.onI2CWriteRegister(0x7e, [0xb6]); // soft reset
  inst.onI2CWriteRegister(0x59, [0x00]);
  assert.deepEqual(rd(0x21, 1), [0]);
  inst.onI2CWriteRegister(0x5e, new Array(256).fill(0xc8)); // config burst, not kept
  assert.deepEqual(rd(0x5f, 1), [0]);
  inst.onI2CWriteRegister(0x59, [0x01]);
  assert.deepEqual(rd(0x21, 1), [1]);
  assert.deepEqual(axes(), [0, 0, 4096, 0, 0, 0]); // flat, ±8 g power-on
  inst.onI2CWriteRegister(0x41, [0x00]); // ±2 g
  assert.equal(axes()[2], 16384);
  inst.onI2CWriteRegister(0x41, [0x02]); // back to ±8 g
  inst.onEvent({ type: 'tilt', x: 30, y: 0 });
  const a = axes();
  assert.equal(a[0], 2048);
  assert.ok(Math.abs(a[2] - 3547) <= 1, `az ${a[2]}`);
  inst.onEvent({ type: 'imu-set', gz: 1000 });
  assert.equal(axes()[5], 16384); // half of ±2000 dps
});

test('SC101IOT: page-31 chip id, VGA UYVY window programming, colour-bar frame', async () => {
  const { inst } = await make('openhw-sc101iot', 'SC101IOTLogic', {});
  const wr = (reg, v) => inst.onI2CWriteRegister(reg, [v]);
  const rd1 = () => inst.onI2CReadRequest(0, 1)[0];
  assert.equal(inst.mode(), null);
  wr(0xf0, 0x31);
  inst.onI2CWriteRegister(0xf7, []);
  assert.equal(rd1(), 0xda);
  inst.onI2CWriteRegister(0xf8, []);
  assert.equal(rd1(), 0x4a);
  wr(0xf0, 0x01);
  for (const [r, v] of [[0x70, 0x40], [0x71, 0xc0], [0x72, 0x31], [0x73, 0x78], [0x74, 0x58], [0x75, 0x20], [0x79, 0x02]]) wr(r, v);
  wr(0xf0, 0x31); wr(0x00, 0x00); wr(0x00, 0x01); // awake (3100h bit0)
  assert.deepEqual(inst.mode(), { width: 640, height: 480, format: 'UYVY' });
  const frame = inst.generateFrame();
  assert.equal(frame.length, 640 * 480 * 2);
  assert.deepEqual([...frame.subarray(0, 4)], [128, 236, 128, 236]); // white bar UYVY
  assert.equal(inst.state.frames, 1);
});

test('MosaicoInteract: EEPROM identity+CRCs, set:type camera, keys/LDR levels', async () => {
  const { inst } = await make('openhw-mosaico-interact', 'MosaicoInteractLogic', {});
  const crc16 = (data) => { let c = 0xffff; for (const b of data) { c ^= b; for (let i = 0; i < 8; i++) c = (c & 1) ? (c >> 1) ^ 0xa001 : c >> 1; } return c & 0xffff; };
  const raw = inst.onI2CReadRequest(0, 0x86);
  assert.deepEqual(raw.slice(0, 3), [0x45, 0x53, 0x50]);
  assert.equal(raw[3], 0x16);
  assert.equal(raw[0x34] | (raw[0x35] << 8), crc16(raw.slice(0, 0x34)));
  assert.equal(raw[0x3e] | (raw[0x3f] << 8), crc16(raw.slice(0x36, 0x3e)));
  assert.equal(raw[0x84] | (raw[0x85] << 8), crc16(raw.slice(0x40, 0x84)));
  inst.onEvent({ type: 'input', value: 'set:type=7' });
  assert.equal(inst.onI2CReadRequest(3, 1)[0], 7);
  inst.onEvent({ type: 'press', key: 'l' });
  assert.equal(inst.getPinVoltage('KEY_L'), 0);
  inst.onEvent({ type: 'release', key: 'l' });
  assert.equal(inst.getPinVoltage('KEY_L'), 3.3);
  inst.onEvent({ type: 'light', percent: 25 });
  assert.ok(Math.abs(inst.getPinVoltage('LDR') - 0.825) < 1e-9);
});

test.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
