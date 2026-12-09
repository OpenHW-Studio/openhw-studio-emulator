/**
 * sync-analyzer.js
 *
 * Shared logic to cross-reference source code with circuit wiring.
 * Used by both the CLI and the Web UI.
 *
 * Supports: GPIO, PWM, ADC, I2C, SPI, Serial, LEDC, DAC, TWAI/CAN,
 *           RMT, PCNT, Deep Sleep, Wire1/Serial1/Serial2 secondary buses.
 */

import { protocolPinsFor } from './boardPins.js';

// ── Pin alias normalization ────────────────────────────────────────────────────
// Maps "D16" → "16", "GPIO16" → "16", "A3" preserved, etc.
function normPin(pin) {
    if (typeof pin !== 'string') pin = String(pin);
    if (/^D\d+$/i.test(pin)) return pin.slice(1);        // D16 → 16
    if (/^GPIO\d+$/i.test(pin)) return pin.slice(4);      // GPIO16 → 16
    if (/^GP\d+$/i.test(pin)) return pin.slice(2);       // GP15 → 15 (Pico)
    if (/^P\d+$/i.test(pin)) return pin.slice(1);        // P13 → 13 (ATtiny/micro:bit)
    return pin;
}

// Wire endpoints arrive as "compId:pinId" (frontend) or "compId.pinId"
// (engine graph / imports). Pin ids may themselves contain dots
// (ESP32 "GND.2", CAM "5V.1"), so split on the FIRST separator only.
function parseEndpoint(endpoint) {
    const text = String(endpoint || '');
    const match = /^([^:.]+)[:.](.+)$/.exec(text);
    return match ? [match[1], match[2]] : [text, ''];
}

// Checks if any wired pin for boardComp matches the given raw pin value
function isPinWired(wiredPins, pin) {
    const n = normPin(String(pin));
    return wiredPins.has(n) || wiredPins.has('D' + n) || wiredPins.has('GP' + n) || wiredPins.has('P' + n) || wiredPins.has(pin);
}

const I2C_DEVICE_TYPE_RE = /(ssd1306|oled|lcd1602-i2c|lcd2004-i2c|mpu6050|ds1307|pca9685|bmp180|bmp280|bme280|max30102|aht20|sht3|ina219|ads1115)/i;

// Board-specific pin names that mean the same pad: Pico Arduino maps
// A0..A3 onto GP26..GP29 (the ADC-capable pins).
function resolveBoardPinAliases(boardComp, pin) {
    const aliases = [String(pin)];
    const type = String(boardComp?.type || '').toLowerCase();
    const raw = String(pin);
    if (/pico/.test(type)) {
        const aMatch = /^A(\d)$/.exec(raw);
        if (aMatch) aliases.push(String(26 + Number(aMatch[1])));
        if (/^(26|27|28|29)$/.test(normPin(raw))) aliases.push('A' + (Number(normPin(raw)) - 26));
    }
    return aliases;
}

function isDesignatedI2CPin(boardComp, pinId) {
    const meta = (boardComp.pins || []).find(p => p.id === pinId);
    if (!meta) return false;
    return /i2c|sda|scl/i.test(`${meta.id || ''} ${meta.description || ''} ${(meta.features || []).join(' ')}`);
}

export function analyzeCodeHardwareSync(project, targetBoardId = null) {
    const issues = [];
    let code = project.code || '';
    if (!code.trim()) return { passed: true, issues: [] };

    // Strip comments to avoid analyzing commented-out code
    code = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

    // 1. Determine which board we are analyzing
    const activeBoardId = targetBoardId || project.activeCodeFileId?.split('/')[1] || project.board;
    const boardComp = project.components.find(c =>
        c.id === activeBoardId ||
        /(arduino|pico|esp32|uno|nano|mega|stm32|microbit|raspberry|attiny|openhw-pi|rp4)/i.test(c.type) ||
        /(arduino|pico|esp32|uno|nano|mega|stm32|microbit|raspberry|attiny|openhw-pi|rp4)/i.test(String(c.id || ''))
    );

    if (!boardComp) return { passed: true, issues: [] };

    // 2. Extract Used Pins from Code — standard Arduino API
    const usedPins = new Set();
    const arduinoRegex = /\b(?:digitalWrite|digitalRead|pinMode|analogRead|analogWrite)\s*\(\s*([A-Za-z0-9_]+)/g;
    let match;
    while ((match = arduinoRegex.exec(code)) !== null) {
        usedPins.add(match[1]);
    }

    const pyRegex = /\bPin\((\d+)\)|board\.GP(\d+)/g;
    while ((match = pyRegex.exec(code)) !== null) {
        usedPins.add(match[1] || match[2]);
    }

    // 3. Identify Wired Pins on THIS SPECIFIC BOARD
    const wiredPins = new Set();
    (project.connections || []).forEach(wire => {
        [wire.from, wire.to].forEach(endpoint => {
            const [compId, pinId] = parseEndpoint(endpoint);
            if (compId === boardComp.id) {
                const normalized = normPin(pinId);
                wiredPins.add(normalized);
                wiredPins.add(pinId);
            }
        });
    });

    const protocol = protocolPinsFor(boardComp.type, boardComp.pins || []);

    // 4. Cross-Reference — standard GPIO/analog calls
    const arduinoCalls = [];
    const callRegex = /\b(digitalWrite|digitalRead|pinMode|analogRead|analogWrite)\s*\(\s*([A-Za-z0-9_]+)/g;
    while ((match = callRegex.exec(code)) !== null) {
        arduinoCalls.push({ func: match[1], pin: match[2] });
    }

    arduinoCalls.forEach(({ func, pin }) => {
        if (['HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP', 'LED_BUILTIN'].includes(pin)) return;
        if (Number.isNaN(Number(pin)) && !/^A\d+$/.test(pin)) return;

        // A. Basic Connectivity Check
        if (!resolveBoardPinAliases(boardComp, pin).some((alias) => isPinWired(wiredPins, alias))) {
            issues.push({
                severity: 'warn',
                message: `🔍 Code Mismatch: Code for "${boardComp.id}" uses pin "${pin}", but it is not wired.`
            });
            return;
        }

        // B. PWM Capability Check (analogWrite) — per-family capability
        // (ESP32/Pico/STM32 can PWM almost anywhere; AVR only the '~' pins).
        // Manifests carry no per-pin features on those families, so the
        // old features-only check warned on every ESP32 analogWrite.
        if (func === 'analogWrite') {
            const pinMeta = (boardComp.pins || []).find(p => p.id === pin || p.id === 'D' + pin || p.name === pin);
            const supportsPWM = protocol.pwmCapable(pin) ||
                               pinMeta?.features?.includes('PWM') ||
                               pinMeta?.id?.includes('~') ||
                               pinMeta?.name?.includes('~') ||
                               pinMeta?.name?.includes('PWM');
            if (!supportsPWM) {
                issues.push({
                    severity: 'warn',
                    message: `⚠️ Hardware Limitation: Code calls analogWrite on pin "${pin}", but this pin does not support hardware PWM on ${boardComp.type}.`
                });
            }
        }

        // C. ADC Capability Check (analogRead) — per-family ADC pin sets
        // (ESP32 GPIO34 is a valid ADC input; only A-pin naming was accepted
        // by the old check).
        if (func === 'analogRead') {
            const isAnalogPin = /^A\d+$/.test(pin) || pin.toLowerCase().includes('adc');
            const pinMeta = (boardComp.pins || []).find(p => p.id === pin || p.id === 'D' + pin || p.name === pin);
            const supportsADC = protocol.adcCapable(pin) || resolveBoardPinAliases(boardComp, pin).some((alias) => protocol.adcCapable(alias)) ||
                               pinMeta?.features?.includes('ADC') ||
                               pinMeta?.name?.startsWith('A') ||
                               isAnalogPin;
            if (!supportsADC) {
                issues.push({
                    severity: 'warn',
                    message: `⚠️ Hardware Limitation: Code calls analogRead on pin "${pin}", but this is not an analog-capable pin.`
                });
            }
        }
    });

    // 5. I2C Library/Protocol Check
    const hasI2CInCode = code.includes('Wire.begin') || code.includes('I2C(');
    if (hasI2CInCode) {
        const i2cPins = (boardComp.pins || []).filter(p => p.id?.includes('SDA') || p.id?.includes('SCL') || p.features?.includes('I2C'));
        const i2cPinIds = i2cPins.map(p => normPin(p.id));

        arduinoCalls.forEach(({ func, pin }) => {
            if (i2cPinIds.includes(normPin(pin)) && (func.startsWith('digital') || func.startsWith('analog'))) {
                issues.push({
                    severity: 'warn',
                    message: `🚩 Protocol Conflict: Pin "${pin}" is being used for I2C, but the code is also trying to use it as a standard GPIO (${func}).`
                });
            }
        });

        const hasI2CWiring = (project.connections || []).some(w => {
            const [compId, pinId] = parseEndpoint(w.from);
            const [compId2, pinId2] = parseEndpoint(w.to);
            const boardPinId = compId === boardComp.id ? pinId : compId2 === boardComp.id ? pinId2 : null;
            if (boardPinId === null) return false;
            const otherId = compId === boardComp.id ? compId2 : compId;
            const otherComp = (project.components || []).find(c => c.id === otherId);
            return /sda|a4|scl|a5/i.test(boardPinId)
                || isDesignatedI2CPin(boardComp, boardPinId)
                || I2C_DEVICE_TYPE_RE.test(otherComp?.type || '');
        });
        if (!hasI2CWiring) {
            issues.push({
                severity: 'warn',
                message: `🔍 Protocol Mismatch: Code for "${boardComp.id}" initializes I2C, but no I2C devices are wired to its SDA/SCL pins.`
            });
        }
    }

    // 5b. Secondary I2C bus (Wire1)
    if (code.includes('Wire1.begin')) {
        const hasWire1Wiring = (project.connections || []).some(w => {
            const [compId, pinId] = parseEndpoint(w.from);
            const [compId2, pinId2] = parseEndpoint(w.to);
            return (compId === boardComp.id || compId2 === boardComp.id) &&
                   (pinId?.includes('SDA1') || pinId2?.includes('SDA1'));
        });
        if (!hasWire1Wiring) {
            issues.push({
                severity: 'warn',
                message: `🔍 Protocol Mismatch: Code initializes Wire1 (secondary I2C), but no device is wired to SDA1/SCL1.`
            });
        }
    }

    // 6. Serial/UART Conflict Check — designated UART pins per board, not
    // a universal 0/1 list. On Pico, `Serial` is USB-CDC (only Serial1 uses
    // GP0/GP1), so wiring GP0/GP1 while using Serial is fine there.
    const isPicoBoard = /pico/.test(String(boardComp.type || '').toLowerCase());
    const checkUartConflict = (busyPins, label) => {
        busyPins.forEach(pin => {
            if (wiredPins.has(normPin(pin))) {
                issues.push({
                    severity: 'warn',
                    message: `🚩 Serial Conflict: Pin "${pin}" is wired, but the code initializes ${label}. This may interfere with data transmission.`
                });
            }
        });
    };
    if (code.includes('Serial.begin') || code.includes('UART(')) {
        if (!isPicoBoard && protocol.uart[0]) {
            checkUartConflict([...protocol.uart[0].tx, ...protocol.uart[0].rx], 'Serial');
        }
    }
    if (code.includes('Serial1.begin')) {
        const uart1 = isPicoBoard ? protocol.uart[0] : protocol.uart[1];
        if (uart1) checkUartConflict([...uart1.tx, ...uart1.rx], 'Serial1');
    }
    if (code.includes('Serial2.begin') && protocol.uart[2]) {
        checkUartConflict([...protocol.uart[2].tx, ...protocol.uart[2].rx], 'Serial2');
    }

    // 7. Interrupt Compatibility Check
    const interruptRegex = /\battachInterrupt\s*\(\s*(?:digitalPinToInterrupt\s*\(\s*)?([A-Za-z0-9_]+)/g;
    while ((match = interruptRegex.exec(code)) !== null) {
        const pin = match[1];
        if (!['HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP'].includes(pin)) {
            const pinMeta = (boardComp.pins || []).find(p => p.id === pin || p.id === 'D' + pin || p.name === pin);
            const supportsInterrupt = protocol.interruptCapable(pin) || pinMeta?.features?.includes('INT') ||
                                     pinMeta?.features?.includes('EXTINT') ||
                                     ['2', '3'].includes(pin);
            if (!supportsInterrupt) {
                issues.push({
                    severity: 'warn',
                    message: `⚠️ Interrupt Error: Code tries to attach an interrupt to pin "${pin}", but this pin does not support hardware interrupts on ${boardComp.type}.`
                });
            }
        }
    }

    // 8. LEDC PWM — ledcAttachPin(pin, channel)
    const ledcPinRegex = /\bledcAttachPin\s*\(\s*([A-Za-z0-9_]+)/g;
    while ((match = ledcPinRegex.exec(code)) !== null) {
        const pin = match[1];
        if (!isPinWired(wiredPins, pin) && !Number.isNaN(Number(pin))) {
            issues.push({
                severity: 'warn',
                message: `🔍 LEDC Mismatch: Code calls ledcAttachPin with pin "${pin}", but it is not wired.`
            });
        }
    }

    // 9. DAC — dacWrite(pin, val) — ESP32 DAC-capable pins are 25 and 26 only
    const dacRegex = /\bdacWrite\s*\(\s*([A-Za-z0-9_]+)/g;
    while ((match = dacRegex.exec(code)) !== null) {
        const pin = match[1];
        const isEsp32 = /(esp32)/i.test(boardComp.type || '');
        if (isEsp32 && !Number.isNaN(Number(pin)) && !['25', '26'].includes(pin)) {
            issues.push({
                severity: 'error',
                message: `❌ DAC Error: ESP32 DAC only supports pins 25 and 26, but code calls dacWrite on pin "${pin}".`
            });
        }
        if (!isPinWired(wiredPins, pin) && !Number.isNaN(Number(pin))) {
            issues.push({
                severity: 'warn',
                message: `🔍 DAC Mismatch: Code calls dacWrite on pin "${pin}", but it is not wired.`
            });
        }
    }

    // 10. TWAI/CAN Bus
    const hasTwai = code.includes('twai_driver_install') || code.includes('twai_transmit') ||
                    code.includes('CAN.begin') || code.includes('canBus.begin');
    if (hasTwai) {
        // Default TWAI pins on ESP32 are GPIO4 (TX) and GPIO5 (RX) unless configured otherwise
        const twaiWired = ['4', '5', 'D4', 'D5', 'CANH', 'CANL', 'CANTX', 'CANRX']
            .some(p => wiredPins.has(normPin(p)));
        if (!twaiWired) {
            issues.push({
                severity: 'warn',
                message: `🔍 TWAI/CAN: Code uses CAN bus but no CAN transceiver pins appear to be wired (TX/RX GPIO4/5 expected).`
            });
        }
    }

    // 11. RMT (IR remote / custom pulses) — rmt_tx_channel_new / rmtWrite
    const hasRmt = code.includes('rmt_tx_channel_new') || code.includes('rmtWrite') ||
                   code.includes('RMT.begin') || code.includes('IrSender');
    if (hasRmt) {
        issues.push({
            severity: 'info',
            message: `ℹ️ RMT: Code uses the RMT peripheral. Ensure the RMT output GPIO is wired to an IR LED or receiver.`
        });
    }

    // 12. PCNT (pulse counter)
    const hasPcnt = code.includes('pcnt_unit_config') || code.includes('pcnt_get_count') ||
                    code.includes('PCNT.begin') || code.includes('sim_pcntInit');
    if (hasPcnt) {
        issues.push({
            severity: 'info',
            message: `ℹ️ PCNT: Code uses the pulse counter. Ensure the PCNT input GPIO is wired to a pulse source.`
        });
    }

    // 13. Deep Sleep note
    const hasSleep = code.includes('esp_deep_sleep_start') || code.includes('esp_deep_sleep(') ||
                     code.includes('deepSleep(') || code.includes('ESP.deepSleep(');
    if (hasSleep) {
        issues.push({
            severity: 'info',
            message: `ℹ️ Deep Sleep: Code uses deep sleep. In simulation, sleep is capped at 30 seconds.`
        });
    }

    // 14. SPI bus wiring — SPI.begin() (optionally with ESP32-style
    // begin(sck, miso, mosi, ss) args) but none of the SPI pins wired.
    const spiBegin = /\bSPI\.begin\s*\(([^)]*)\)/.exec(code) || /\b\w*[Ss]pi\w*\.begin\s*\(([^)]*)\)/.exec(code);
    if (spiBegin) {
        const argPins = spiBegin[1].split(',').map((a) => a.trim()).filter((a) => /^\d+$/.test(a));
        const designated = argPins.length
            ? new Set(argPins)
            : new Set([...protocol.spiSck, ...protocol.spiMiso, ...protocol.spiMosi, ...protocol.spiCs]);
        if (designated.size && ![...designated].some((pin) => isPinWired(wiredPins, pin))) {
            issues.push({
                severity: 'warn',
                message: `🔍 SPI Mismatch: Code initializes SPI, but none of its pins (${[...designated].join(', ')}) are wired.`
            });
        }
    }

    // 15. Input-only pins driven as outputs (ESP32 GPIO34-39 etc.): the
    // sketch compiles and runs, but the pin can never output — worth a
    // warning, not an error.
    if (protocol.inputOnly.size) {
        const outputPins = new Set();
        const modeRe = /\bpinMode\s*\(\s*([A-Za-z0-9_]+)\s*,\s*OUTPUT\s*\)/g;
        let modeMatch;
        while ((modeMatch = modeRe.exec(code)) !== null) outputPins.add(normPin(modeMatch[1]));
        arduinoCalls.forEach(({ func, pin }) => {
            if (func === 'digitalWrite' || func === 'analogWrite') outputPins.add(normPin(pin));
        });
        outputPins.forEach((pin) => {
            if (protocol.inputOnly.has(pin)) {
                issues.push({
                    severity: 'warn',
                    message: `⚠️ Input-Only Pin: Code drives pin "${pin}" as an output, but it is input-only on ${boardComp.type}.`
                });
            }
        });
    }

    const seenIssues = new Set();
    const dedupedIssues = issues.filter(issue => {
        const key = `${issue.severity}|${issue.message}`;
        if (seenIssues.has(key)) return false;
        seenIssues.add(key);
        return true;
    });

    return {
        passed: dedupedIssues.every(i => i.severity !== 'error'),
        issues: dedupedIssues
    };
}
