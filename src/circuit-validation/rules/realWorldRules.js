import { protocolPinsFor, normalizeBoardPin } from '../boardPins.js';

function isBoardComponent(validator, component) {
    return !!component && validator.isMcuComponent(component);
}

function boardLogicVoltage(validator, component) {
    if (!component) return null;
    const fromAttrs = Number(component?.attrs?.logicVoltage);
    if (Number.isFinite(fromAttrs) && fromAttrs > 0) return fromAttrs;
    if (!isBoardComponent(validator, component)) return null;
    const t = validator.normalizeType(component.type);
    if (/esp32|pico|stm32|microbit|micro:bit|raspberry|openhw-pi|rp4/.test(t)) return 3.3;
    if (/arduino|attiny|8086|8085|8088|8051|6502|z80|rv32/.test(t)) return 5.0;
    return null;
}
const I2C_DEVICE_TYPES = [
    'openhw-lcd1602-i2c',
    'openhw-lcd2004-i2c',
    'openhw-ssd1306-oled',
    'openhw-mpu6050',
    'openhw-ds1307-rtc',
    'openhw-pca9685',
    'openhw-pca9865',
    'openhw-bmp180-breakout',
    'max30102'
];
const DRIVER_TYPES = ['openhw-motor-driver', 'shift_register'];

function getPinId(nodeId) {
    // Endpoints arrive as "comp.pin" (engine graph) or "comp:pin"
    // (frontend wires). Splitting on '.' only made every colon-format
    // wire read as pin '' (silently disabling logic-level checks).
    return String(nodeId || '').split(/[.:]/)[1] || '';
}

function getPinLower(nodeId) {
    return getPinId(nodeId).toLowerCase();
}

function getComponentPins(component) {
    return component?.pins || component?.manifest?.pins || [];
}

function getResolvedPins(validator, component) {
    const local = getComponentPins(component);
    if (local.length) return local;
    if (!validator) return local;
    return validator.getComponentPins(component).map(id => ({ id }));
}

function getNodeType(component, pinId) {
    const pins = getComponentPins(component);
    const pin = pins.find(p => p.id === pinId);
    if (pin?.type) return pin.type;
    // Manifests for ESP32/Pico-class boards often carry no per-pin type;
    // a digital-shaped pin id is still a data path for logic-level checks.
    if (/^(GP\d+|GPIO\d+|P[A-D]\d+|P\d+|\d+|D\d+|A\d+)$/i.test(String(pinId || ''))) return 'digital';
    return null;
}

function getEndpointPinsConnectedToMcuDigital(validator, endpointNode) {
    const hits = [];
    const neighbors = validator.getNeighbors(endpointNode);

    neighbors.forEach(neighbor => {
        const comp = validator.getComponent(neighbor);
        if (!comp || !isBoardComponent(validator, comp)) return;

        const pin = getPinId(neighbor);
        if (/^\d+$/.test(pin) || /^D\d+$/i.test(pin) || /^A\d+$/i.test(pin)) {
            hits.push({ boardId: comp.id, pin });
        }
    });

    return hits;
}

function getMcuDigitalPins(validator, component) {
    const pins = getResolvedPins(validator, component);
    const fromManifest = pins
        .filter(pin => ['digital', 'digital_inout', 'gpio', 'inout', 'input', 'output'].includes(String(pin.type || '').toLowerCase()))
        .map(pin => pin.id);

    if (fromManifest.length) return fromManifest;

    const patterned = pins
        .filter(pin => /^(GP\d+|GPIO\d+|P[A-D]\d+|P\d+|\d+|D\d+|[LR]\d+)$/i.test(String(pin.id || '')))
        .map(pin => pin.id);
    if (patterned.length) return patterned;

    return ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'];
}

function hasConnection(validator, nodeId) {
    return (validator.getNeighbors(nodeId) || []).length > 0;
}


function hasI2CDeviceConnected(validator, startNodes) {
    const queue = [...startNodes];
    const visited = new Set(queue);

    while (queue.length > 0) {
        const current = queue.shift();
        const comp = validator.getComponent(current);
        if (validator.isType(comp, ...I2C_DEVICE_TYPES)) {
            return true;
        }

        const neighbors = validator.getNeighbors(current);
        for (const neighbor of neighbors) {
            if (visited.has(neighbor)) continue;
            visited.add(neighbor);

            const neighborComp = validator.getComponent(neighbor);
            if (validator.isResistiveTraversalComponent(neighborComp)) {
                const otherNode = validator.getOtherTerminalNode(neighborComp, neighbor);
                if (otherNode && !visited.has(otherNode)) {
                    visited.add(otherNode);
                    queue.push(otherNode);
                }
                continue;
            }

            queue.push(neighbor);
        }
    }

    return false;
}

function getComponentLogicVoltage(validator, component) {
    if (!component) return null;

    const fromAttrs = Number(component?.attrs?.logicVoltage);
    if (Number.isFinite(fromAttrs) && fromAttrs > 0) return fromAttrs;

    if (validator.isType(component, 'max30102')) return 3.3;

    return boardLogicVoltage(validator, component);
}

export function validateMcuPower(validator) {
    console.log('🔍 Checking MCU power input limits...');

    validator.components
        .filter(comp => isBoardComponent(validator, comp))
        .forEach(board => {
            const logicV = boardLogicVoltage(validator, board);
            getResolvedPins(validator, board).forEach(pin => {
                const node = `${board.id}.${pin.id}`;
                if (!hasConnection(validator, node)) return;
                const clean = String(pin.id || '').toLowerCase().replace(/[\.\_\-\:]\d+$/g, '');
                const v = validator.calculateVoltageAtNode(node);

                if (clean === 'vin' && logicV === 5.0) {
                    if (v > 0 && (v < validator.mcuSpecs.vinMin || v > validator.mcuSpecs.vinMax)) {
                        validator.addError(
                            `⚠️ [MCU ${board.id}] VIN out of safe range: ${v.toFixed(2)}V. Use ${validator.mcuSpecs.vinMin}-${validator.mcuSpecs.vinMax}V on VIN.`
                        );
                    }
                } else if (clean === '5v' || clean.startsWith('5v')) {
                    if (v > 5.5) {
                        validator.addError(
                            `⚠️ [MCU ${board.id}] Regulator bypass damage: ${v.toFixed(2)}V applied to 5V pin.`
                        );
                    }
                } else if (clean === '3v3' || clean === '3.3v' || clean.startsWith('3v3') || clean.startsWith('3.3v')) {
                    if (v > 3.6) {
                        validator.addError(
                            `⚠️ [MCU ${board.id}] 3.3V rail over-voltage: ${v.toFixed(2)}V detected on ${pin.id} pin.`
                        );
                    }
                }
            });
        });
}

export function validateComponentLimits(validator) {
    console.log('🔍 Checking LED current and MCU GPIO load limits...');

    const packageCurrentByMcu = new Map();

    validator.components.forEach(component => {
        if (validator.isType(component, 'openhw-led')) {
            const anode = `${component.id}.A`;
            const cathode = `${component.id}.K`;
            if (!hasConnection(validator, anode) || !hasConnection(validator, cathode)) return;

            const anodeMcuPins = getEndpointPinsConnectedToMcuDigital(validator, anode);
            const cathodeMcuPins = getEndpointPinsConnectedToMcuDigital(validator, cathode);
            if (anodeMcuPins.length > 0 && cathodeMcuPins.length > 0) {
                validator.addError(
                    `⚠️ [LED ${component.id}] Unsupported pin-to-pin drive: LED is connected between MCU GPIO pins (${anodeMcuPins[0].boardId}:${anodeMcuPins[0].pin} and ${cathodeMcuPins[0].boardId}:${cathodeMcuPins[0].pin}).`
                );
            }

            let va = validator.calculateVoltageAtNode(anode);
            let vk = validator.calculateVoltageAtNode(cathode);
            const ledSpec = validator.componentSpecs['openhw-led'];

            // Handle Active-Low logic and worst-case states for digital pins:
            // We trace paths to find if any digital pins are reachable.
            const cathodeSources = validator.collectVoltageSources(cathode);
            const anodeSources = validator.collectVoltageSources(anode);
            
            const hasDigitalSink = cathodeSources.some(s => validator.isDigitalPin(s.nodeId));
            const hasDigitalSource = anodeSources.some(s => validator.isDigitalPin(s.nodeId));

            if (hasDigitalSink && vk >= 4.5) {
                vk = 0.0; // Assume pin can sink to GND
            }
            if (hasDigitalSource && va <= 0.5) {
                va = 5.0; // Assume pin can source from VCC
            }

            if (va > vk) {
                const driveVoltage = va - vk - ledSpec.forwardVoltage;
                if (driveVoltage <= 0) return;

                // Sum resistance from both sides.
                // We look for the resistance to a valid source/sink.
                const rAnode = validator.findSeriesResistance(anode, s => s.voltage > 0 || validator.isDigitalPin(s.nodeId));
                const rCathode = validator.findSeriesResistance(cathode, s => s.voltage === 0 || validator.isDigitalPin(s.nodeId));
                
                // If either side is truly open-circuit, skip current calculation (handled by other rules)
                if (rAnode === Infinity || rCathode === Infinity) return;

                const seriesResistance = rAnode + rCathode;
                
                if (seriesResistance <= 0) {
                    validator.addError(
                        `⚠️ [LED ${component.id}] No series resistance detected. LED will burn out. Fix: Add a 220 ohm resistor in series.`
                    );
                    return;
                }

                const currentA = driveVoltage / seriesResistance;
                if (currentA > ledSpec.maxCurrentA) {
                    validator.addError(
                        `⚠️ [LED ${component.id}] Over-current ${Math.round(currentA * 1000)}mA > ${Math.round(ledSpec.maxCurrentA * 1000)}mA. Increase resistor value.`
                    );
                }
            }
        }

        if (!isBoardComponent(validator, component)) return;

        const digitalPins = getMcuDigitalPins(validator, component);
        let packageCurrent = 0;

        digitalPins.forEach(pinId => {
            const pinNode = `${component.id}.${pinId}`;
            const neighbors = validator.getNeighbors(pinNode);
            if (!neighbors.length) return;

            let pinCurrent = 0;

            neighbors.forEach(neighbor => {
                const neighborComp = validator.getComponent(neighbor);
                if (!neighborComp) return;

                if (validator.isType(neighborComp, ...DRIVER_TYPES)) {
                    return;
                }

                let loadCurrent = 0;
                const nPinId = getPinId(neighbor);
                const nPinType = getNodeType(neighborComp, nPinId);

                if (validator.isType(neighborComp, 'openhw-motor')) {
                    loadCurrent = validator.componentSpecs['openhw-motor'].typicalCurrentA;
                    validator.addError(
                        `⚠️ [MCU ${component.id}] GPIO ${pinId} drives DC motor ${neighborComp.id} directly. Use a transistor or motor driver.`
                    );
                } else if (validator.isType(neighborComp, 'openhw-servo')) {
                    // Only warn if we are connected to a power pin. PWM signal is fine.
                    if (nPinType === 'power' || nPinId === 'V+' || nPinId === 'GND') {
                        loadCurrent = validator.componentSpecs['openhw-servo'].typicalCurrentA;
                        validator.addError(
                            `⚠️ [MCU ${component.id}] GPIO ${pinId} is sourcing servo ${neighborComp.id} power directly. Provide external 5V rail.`
                        );
                    }
                } else if (validator.isType(neighborComp, 'openhw-buzzer')) {
                    loadCurrent = validator.componentSpecs['openhw-buzzer'].typicalCurrentA;
                }

                pinCurrent += loadCurrent;
            });

            if (pinCurrent > validator.mcuSpecs.gpioPinMaxCurrentA) {
                validator.addError(
                    `⚠️ [MCU ${component.id}] GPIO ${pinId} current ${Math.round(pinCurrent * 1000)}mA exceeds ${Math.round(validator.mcuSpecs.gpioPinMaxCurrentA * 1000)}mA limit.`
                );
            }

            packageCurrent += pinCurrent;
        });

        packageCurrentByMcu.set(component.id, packageCurrent);
    });

    packageCurrentByMcu.forEach((totalCurrent, mcuId) => {
        if (totalCurrent > validator.mcuSpecs.gpioPackageMaxCurrentA) {
            validator.addError(
                `⚠️ [MCU ${mcuId}] Total GPIO package current ${Math.round(totalCurrent * 1000)}mA exceeds ${Math.round(validator.mcuSpecs.gpioPackageMaxCurrentA * 1000)}mA maximum.`
            );
        }
    });
}

export function validatePowerDissipation(validator) {
    console.log('🔍 Checking passive component power dissipation...');

    validator.components.forEach(component => {
        if (!validator.isType(component, 'openhw-resistor', 'openhw-potentiometer', 'openhw-slide-potentiometer')) {
            return;
        }

        const pins = getResolvedPins(validator, component).map(pin => pin.id);
        if (pins.length < 2) return;

        const nodeA = `${component.id}.${pins[0]}`;
        const nodeB = `${component.id}.${pins[1]}`;
        if (!hasConnection(validator, nodeA) || !hasConnection(validator, nodeB)) return;

        const vA = validator.calculateVoltageAtNode(nodeA);
        const vB = validator.calculateVoltageAtNode(nodeB);
        const vDrop = Math.abs(vA - vB);

        let resistance = 0;
        if (validator.isType(component, 'openhw-resistor')) {
            resistance = validator.getComponentAttrNumber(component, 'value', 220);
        } else if (validator.isType(component, 'openhw-potentiometer', 'openhw-slide-potentiometer')) {
            resistance = validator.componentSpecs[validator.normalizeType(component.type)].totalResistance;
        }

        if (!Number.isFinite(resistance) || resistance <= 0) return;

        const powerW = (vDrop * vDrop) / resistance;
        const maxPowerW = validator.componentSpecs[validator.normalizeType(component.type)]?.maxPowerW || 0.25;

        if (powerW > maxPowerW) {
            validator.addError(
                `⚠️ [${component.id}] Power dissipation ${powerW.toFixed(2)}W exceeds ${maxPowerW.toFixed(2)}W rating.`
            );
        }
    });
}

export function validateReversePolarity(validator) {
    console.log('🔍 Checking polarized component orientation...');

    validator.components
        .filter(component => validator.isType(component, 'openhw-led'))
        .forEach(led => {
            const anodeNode = `${led.id}.A`;
            const cathodeNode = `${led.id}.K`;
            if (!hasConnection(validator, anodeNode) || !hasConnection(validator, cathodeNode)) return;

            // Judge the solved steady-state voltages only. The previous
            // worst-case GPIO overrides (assume a connected digital pin can
            // drive the LED cathode to +5V) flagged every active-low LED
            // (5V -> resistor -> LED -> GPIO) as reverse breakdown.
            const va = validator.calculateVoltageAtNode(anodeNode);
            const vk = validator.calculateVoltageAtNode(cathodeNode);

            if (vk <= va) return;

            const reverseV = vk - va;
            const ledSpec = validator.componentSpecs['openhw-led'];
            const vBreak = ledSpec.reverseBreakdownVoltage;

            if (reverseV > vBreak) {
                validator.addError(
                    `⚠️ [LED ${led.id}] Reverse breakdown: ${reverseV.toFixed(2)}V exceeds ${vBreak.toFixed(2)}V. LED will be destroyed.`
                );
            } else {
                validator.addError(
                    `⚠️ [LED ${led.id}] Reverse polarity detected. LED is connected backwards and will not light. Flip the LED or check your wiring.`
                );
            }
        });
}

export function validateFloatingPins(validator) {
    console.log('🔍 Checking floating MCU digital inputs...');

    validator.components
        .filter(component => isBoardComponent(validator, component))
        .forEach(mcu => {
            const digitalPins = getMcuDigitalPins(validator, mcu);

            digitalPins.forEach(pinId => {
                // pinMode(pin, INPUT_PULLUP) in the sketch is a deliberate
                // stable bias — the classic button-to-GND wiring. Don't
                // flag it as floating.
                const code = validator.code || '';
                if (code && new RegExp(`pinMode\\s*\\(\\s*D?${pinId}\\s*,\\s*INPUT_PULLUP`).test(code)) return;
                const startNode = `${mcu.id}.${pinId}`;
                const neighbors = validator.getNeighbors(startNode);
                if (!neighbors.length) return;

                let hasStablePath = false;
                let hasSwitchOnlyPath = false;
                const queue = [[startNode, false, new Set([startNode])]];

                while (queue.length > 0) {
                    const [currentNode, throughSwitch, visited] = queue.shift();

                    if (validator.isSupplyNode(currentNode) || validator.isGroundNode(currentNode)) {
                        if (throughSwitch) hasSwitchOnlyPath = true;
                        else hasStablePath = true;
                    }

                    const currentComp = validator.getComponent(currentNode);
                    if (currentComp && validator.isType(currentComp, 'openhw-pushbutton')) {
                        continue;
                    }

                    const currentPin = getPinLower(currentNode);
                    if (currentPin === 'sig') {
                        continue;
                    }

                    const nextNodes = validator.getNeighbors(currentNode);
                    for (const nextNode of nextNodes) {
                        if (visited.has(nextNode)) continue;

                        const nextVisited = new Set(visited);
                        nextVisited.add(nextNode);
                        const nextComp = validator.getComponent(nextNode);
                        const nextThroughSwitch = throughSwitch || validator.isType(nextComp, 'openhw-pushbutton');

                        queue.push([nextNode, nextThroughSwitch, nextVisited]);
                    }
                }

                if (!hasStablePath && hasSwitchOnlyPath) {
                    validator.addError(
                        `[MCU ${mcu.id}] Floating input on D${pinId}: only path to rail is through a pushbutton. Add pull-up or pull-down resistor.`
                    );
                }
            });
        });
}

export function validateLogicLevels(validator) {
    console.log('🔍 Checking digital logic-level compatibility...');

    validator.connections.forEach(connection => {
        const fromComp = validator.getComponent(connection.from);
        const toComp = validator.getComponent(connection.to);
        if (!fromComp || !toComp) return;

        const fromV = getComponentLogicVoltage(validator, fromComp);
        const toV = getComponentLogicVoltage(validator, toComp);
        if (!Number.isFinite(fromV) || !Number.isFinite(toV)) return;

        const fromPinType = getNodeType(fromComp, getPinId(connection.from));
        const toPinType = getNodeType(toComp, getPinId(connection.to));
        const isDataPath = ['digital', 'analog', 'input', 'output'].includes(String(fromPinType))
            || ['digital', 'analog', 'input', 'output'].includes(String(toPinType));

        if (!isDataPath) return;

        if (fromV > toV + 0.6 && toV <= 3.3) {
            validator.addError(
                `⚠️ Logic mismatch: ${fromComp.id} (${fromV.toFixed(1)}V logic) drives ${toComp.id} (${toV.toFixed(1)}V logic). Add level shifting.`
            );
        }
    });
}

function getBoardI2CPins(validator, board) {
    const pins = getResolvedPins(validator, board);
    const sda = [];
    const scl = [];
    for (const pin of pins) {
        const id = String(pin.id || '');
        const hay = `${id} ${pin.description || ''}`;
        if (/sda/i.test(id) || /i2c.*sda|sda.*i2c/i.test(hay)) { if (!sda.includes(id)) sda.push(id); }
        if (/scl/i.test(id) || /i2c.*scl|scl.*i2c/i.test(hay)) { if (!scl.includes(id)) scl.push(id); }
    }
    if (!sda.length || !scl.length) {
        const t = validator.normalizeType(board.type);
        const fam = [
            [/arduino-mega/, 'SDA', 'SCL'],
            [/arduino-uno|arduino-nano/, 'A4', 'A5'],
            [/esp32-cam/, null, null],
            [/esp32c6|esp32c3|esp32s3/, '8', '9'],
            [/esp32/, '21', '22'],
            [/pico/, 'GP4', 'GP5'],
            [/stm32/, 'PB6', 'PB7'],
            [/attiny/, 'P0', 'P2'],
            [/microbit/, 'P19', 'P20'],
            [/openhw-pi|rp4/, '2', '3'],
        ];
        const hit = fam.find(([re]) => re.test(t));
        if (hit) {
            if (!sda.length && hit[1]) sda.push(hit[1]);
            if (!scl.length && hit[2]) scl.push(hit[2]);
        }
    }
    const have = new Set(pins.map(pin => String(pin.id)));
    return { sda: sda.filter(id => have.has(id)), scl: scl.filter(id => have.has(id)) };
}

export function validateI2CPullups(validator) {
    console.log('🔍 Checking I2C pull-up requirements...');

    validator.components
        .filter(component => isBoardComponent(validator, component))
        .forEach(mcu => {
            const { sda, scl } = getBoardI2CPins(validator, mcu);
            const sdaNodes = sda.map(id => `${mcu.id}.${id}`);
            const sclNodes = scl.map(id => `${mcu.id}.${id}`);
            const allNodes = [...sdaNodes, ...sclNodes];
            if (!allNodes.some(node => hasConnection(validator, node))) return;
            if (!hasI2CDeviceConnected(validator, allNodes)) return;

            sdaNodes.forEach(node => {
                if (hasConnection(validator, node) && !validator.hasResistivePathToSupply(node)) {
                    validator.addError(`⚠️ [I2C ${mcu.id}] SDA missing pull-up. Fix: Add 4.7k I2C pull-up resistors.`);
                }
            });
            sclNodes.forEach(node => {
                if (hasConnection(validator, node) && !validator.hasResistivePathToSupply(node)) {
                    validator.addError(`⚠️ [I2C ${mcu.id}] SCL missing pull-up. Fix: Add 4.7k I2C pull-up resistors.`);
                }
            });
        });
}export function validateSerialPinConflict(validator) {
    console.log('🔍 Checking Serial pin (D0/D1) conflicts...');
    validator.components
        .filter(comp => validator.isType(comp, 'openhw-arduino-uno', 'openhw-arduino-nano', 'openhw-arduino-mega'))
        .forEach(uno => {
            ['0', '1'].forEach(pin => {
                const node = `${uno.id}.${pin}`;
                const neighbors = validator.getNeighbors(node);
                if (neighbors.length > 0) {
                    validator.addError(`⚠️ [Arduino ${uno.id}] Pin D${pin} is connected. This may conflict with Serial USB communication/upload.`);
                }
            });
        });
}

export function validateI2CDeviceWithoutMcu(validator) {
    console.log('🔍 Checking for I2C devices without MCU...');
    const hasMcu = validator.components.some(comp => isBoardComponent(validator, comp));
    if (hasMcu) return;

    validator.components.forEach(comp => {
        if (validator.isType(comp, ...I2C_DEVICE_TYPES)) {
            validator.addError(`⚠️ [I2C ${comp.id}] Device detected but no MCU found on canvas to control it. Fix: Add an Arduino/Pico and connect its I2C pins (A4/A5 or GP4/5).`);
        }
    });
}

export function validateLedFloatingPins(validator) {
    console.log('🔍 Checking for floating LED pins...');
    validator.components
        .filter(comp => validator.isType(comp, 'openhw-led'))
        .forEach(led => {
            const anode = `${led.id}.A`;
            const cathode = `${led.id}.K`;
            const aConn = hasConnection(validator, anode);
            const kConn = hasConnection(validator, cathode);

            if (!aConn && !kConn) {
                validator.addError(`⚠️ [LED ${led.id}] Component is unconnected.`);
            } else if (!aConn) {
                validator.addError(`⚠️ [LED ${led.id}] Anode (A) is floating. Fix: Connect to power or digital pin.`);
            } else if (!kConn) {
                validator.addError(`⚠️ [LED ${led.id}] Cathode (K) is floating. Fix: Connect to GND.`);
            }
        });
}

export function validateRp2040VoltageInputs(validator) {
    console.log('🔍 Checking 3.3V logic limits...');

    validator.components
        .filter(comp => isBoardComponent(validator, comp) && boardLogicVoltage(validator, comp) === 3.3)
        .forEach(board => {
            const digitalIds = new Set(getMcuDigitalPins(validator, board));
            getResolvedPins(validator, board).forEach(pin => {
                if (!digitalIds.has(pin.id)) return;
                const node = `${board.id}.${pin.id}`;
                if (!hasConnection(validator, node)) return;

                const v = validator.calculateVoltageAtNode(node);
                if (v > 3.6) {
                    validator.addError(`⚠️ [${board.id}] Over-voltage on ${pin.id}: ${v.toFixed(1)}V exceeds 3.3V logic limit! Fix: Use a voltage divider.`);
                }
            });
        });
}

export function validateBuzzerResistor(validator) {
    console.log('🔍 Checking buzzer series resistance...');
    validator.components
        .filter(comp => validator.isType(comp, 'openhw-buzzer'))
        .forEach(buzzer => {
            const pins = getResolvedPins(validator, buzzer).map(p => p.id);
            if (pins.length < 2) return;

            const sigPin = pins.find(pin => /sig/i.test(pin))
                || pins.find(pin => pin.toUpperCase() !== 'GND')
                || pins[0];
            const node1 = `${buzzer.id}.${sigPin}`;
            if (!hasConnection(validator, node1)) return;

            const res = validator.findSeriesResistance(node1);
            if (res === 0) {
                validator.addError(`⚠️ [Buzzer ${buzzer.id}] No series resistance. GPIO might overload. Fix: Add a 220 ohm resistor.`);
            }
        });
}

export function validateDuplicateI2CAddress(validator) {
    console.log('🔍 Checking for duplicate I2C addresses...');
    const addressMap = new Map();

    validator.components
        .filter(comp => validator.isType(comp, ...I2C_DEVICE_TYPES))
        .forEach(comp => {
            let addr = comp.attrs?.i2cAddress || comp.attrs?.i2c_address;
            if (!addr) {
                if (validator.isType(comp, 'openhw-mpu6050')) {
                    const adoNeighbors = validator.getNeighbors?.(`${comp.id}.ADO`) || [];
                    const isHigh = adoNeighbors.some(n => n.includes('5V') || n.includes('3V3') || n.includes('VCC') || n.includes('VIN') || n.includes('3.3V') || n.includes('5.0V'));
                    addr = isHigh ? '0x69' : '0x68';
                } else if (validator.isType(comp, 'openhw-ssd1306-oled')) {
                    addr = '0x3C';
                } else if (validator.isType(comp, 'openhw-lcd1602-i2c', 'openhw-lcd2004-i2c')) {
                    addr = '0x27';
                } else if (validator.isType(comp, 'openhw-ds1307-rtc')) {
                    addr = '0x68';
                } else if (validator.isType(comp, 'openhw-pca9685', 'openhw-pca9865')) {
                    addr = '0x40';
                } else if (validator.isType(comp, 'openhw-bmp180-breakout')) {
                    addr = '0x77';
                } else if (validator.isType(comp, 'max30102')) {
                    addr = '0x57';
                } else {
                    addr = comp.type;
                }
            } else {
                if (typeof addr === 'number') {
                    addr = `0x${addr.toString(16).toUpperCase()}`;
                } else if (typeof addr === 'string') {
                    if (!addr.startsWith('0x') && !isNaN(addr)) {
                        addr = `0x${parseInt(addr, 10).toString(16).toUpperCase()}`;
                    } else {
                        addr = addr.toUpperCase();
                    }
                }
            }

            if (addressMap.has(addr)) {
                validator.addError(`⚠️ [I2C] Potential address conflict between ${comp.id} and ${addressMap.get(addr)} (both configured to ${addr}). Fix: Change I2C address attribute.`);
            } else {
                addressMap.set(addr, comp.id);
            }
        });
}

export function validatePotentiometer(validator) {
    console.log('🔍 Checking potentiometer wiring safety...');
    validator.components
        .filter(comp => validator.isType(comp, 'openhw-potentiometer', 'openhw-slide-potentiometer'))
        .forEach(pot => {
            const pins = (pot.pins || []).map(p => p.id);
            // Typically 1, 2 (wiper), 3
            const vccNode = `${pot.id}.${pins[0]}`;
            const wiperNode = `${pot.id}.${pins[1]}`;
            const gndNode = `${pot.id}.${pins[2]}`;

            if (validator.getNeighbors(vccNode).length > 0 && 
                validator.getNeighbors(gndNode).length > 0 && 
                validator.getNeighbors(wiperNode).length === 0) {
                validator.addError(`⚠️ [Pot ${pot.id}] Power and GND are connected, but the Wiper (output) is floating.`);
            }
        });
}

export function validateDiodePolarity(validator) {
    console.log('🔍 Checking diode orientation...');
    validator.components
        .filter(comp => validator.isType(comp, 'openhw-diode'))
        .forEach(diode => {
            const anode = `${diode.id}.A`;
            const cathode = `${diode.id}.K`;
            
            const vA = validator.calculateVoltageAtNode(anode);
            const vK = validator.calculateVoltageAtNode(cathode);

            if (vK > vA + 0.1 && validator.getNeighbors(anode).length > 0 && validator.getNeighbors(cathode).length > 0) {
                validator.addError(`⚠️ [Diode ${diode.id}] Reverse bias detected. Current will be blocked. Fix: Flip component polarity.`);
            }
        });
}

export function validateTotalPowerBudget(validator) {
    console.log('🔍 Checking total system power budget...');
    const MCU_REGULATOR_LIMIT = 0.5; // 500mA typical USB limit
    let totalCurrent = 0.05; // 50mA baseline for MCU itself

    validator.components.forEach(comp => {
        // Estimate current for common components
        if (validator.isType(comp, 'openhw-led')) totalCurrent += 0.02; // 20mA per LED
        if (validator.isType(comp, 'openhw-motor', 'openhw-stepper-motor', 'openhw-servo')) totalCurrent += 0.15; // ~150mA for a small motor
        if (validator.isType(comp, 'openhw-lcd1602-i2c', 'openhw-lcd2004-i2c', 'openhw-ssd1306-oled')) totalCurrent += 0.04; // 40mA
        if (validator.isType(comp, 'openhw-neopixel', 'openhw-neopixel-matrix', 'openhw-neopixel-ring')) {
            const count = comp.attrs?.pixels || 16;
            totalCurrent += (count * 0.02); // 20mA per pixel
        }
        if (validator.isType(comp, 'openhw-buzzer')) totalCurrent += 0.03; // 30mA
    });

    if (totalCurrent > MCU_REGULATOR_LIMIT) {
        validator.addError(`⚠️ Power Budget Warning: Total estimated current is ${(totalCurrent * 1000).toFixed(0)}mA. This exceeds the standard 500mA regulator limit. Consider an external power supply.`);
    }
}

export function validateBatteryLife(validator) {
    console.log('🔍 Estimating battery life...');
    const stats = validator.calculatePowerStats();
    const battery = validator.components.find(c => validator.isType(c, 'openhw-battery'));
    
    if (battery) {
        const capacity = parseFloat(battery.attrs?.capacityMah || '2000');
        const drawMa = stats.totalCurrent * 1000;
        const hours = capacity / drawMa;
        
        if (hours < 1) {
            validator.addError(`⚠️ [Battery] High drain detected. Estimated runtime: ${Math.round(hours * 60)} minutes.`, 'warn');
        } else {
            validator.addError(`💡 [Battery] Estimated runtime: ${hours.toFixed(1)} hours.`, 'warn');
        }
    }
}

export function validateVoltageDrops(validator) {
    console.log('🔍 Checking wire voltage drops...');
    const stats = validator.calculatePowerStats();
    if (stats.totalCurrent > 0.4) {
        const drop = validator.calculateVoltageDrop(stats.totalCurrent);
        if (drop > 0.05) {
            validator.addError(`⚠️ [System] High current draw causing ${drop.toFixed(2)}V drop on main rails. Expect minor signal instability.`);
        }
    }
}

export function validateDeadlocks(validator) {
    // Basic software deadlock check (simulated based on code analysis)
    // This looks for blocking calls without interrupts
    const mcus = validator.components.filter(c => isBoardComponent(validator, c));
    mcus.forEach(mcu => {
        const code = validator.code || '';
        if (code.includes('while(1)') && !code.includes('interrupt') && !code.includes('millis()')) {
            validator.addError(`⚠️ [${mcu.id}] Potential Deadlock: Code contains a tight while(1) loop without non-blocking timing. Board might become unresponsive.`);
        }
    });
}

export function validateSignalIntegrity(validator) {
    console.log('🔍 Analyzing signal integrity...');
    // Check for high-speed signals crossing power lines or missing bypass caps
    const hasMotor = validator.components.some(c => validator.isType(c, 'openhw-motor', 'openhw-servo'));
    const hasDigitalDisplay = validator.components.some(c => validator.isType(c, 'openhw-lcd1602-i2c', 'openhw-lcd2004-i2c', 'openhw-ssd1306-oled'));
    
    if (hasMotor && hasDigitalDisplay) {
        validator.addError(`💡 [Signal] EMI Risk: Motors and digital displays detected. Ensure you use decoupling capacitors (0.1uF) to avoid I2C noise.`, 'warn');
    }
}

export function validateRailConflicts(validator) {
    console.log('🔍 Checking for mixed rail conflicts...');

    const supplyNodes = [];
    const seenSupplyNode = new Set();
    const pushSupplyNode = (node, voltage) => {
        if (seenSupplyNode.has(node)) return;
        seenSupplyNode.add(node);
        supplyNodes.push({ node, voltage });
    };
    validator.components.forEach(component => {
        const pins = getResolvedPins(validator, component);
        pins.forEach(pin => {
            const node = `${component.id}.${pin.id}`;
            const label = validator.getPinNumericVoltageLabel(pin.id);
            if (label !== null && label > 0) {
                // Rail pin (5V/VBUS/VSYS/3V3/12V): source voltage is the
                // solved node voltage (its own label wins at R=0).
                pushSupplyNode(node, validator.calculateVoltageAtNode(node));
                return;
            }
            if (validator.isPowerSupplyComponent(component)) {
                const v = validator.getNodeDirectVoltage(node);
                if (Number.isFinite(v) && v > 0) pushSupplyNode(node, v);
            }
        });
    });

    for (let i = 0; i < supplyNodes.length; i += 1) {
        for (let j = i + 1; j < supplyNodes.length; j += 1) {
            const left = supplyNodes[i];
            const right = supplyNodes[j];
            const delta = Math.abs(left.voltage - right.voltage);
            if (delta < 0.8) continue;

            const resistance = validator.findResistanceBetween(left.node, right.node);
            if (!Number.isFinite(resistance)) continue;

            if (resistance <= 1) {
                validator.addError({
                    ruleId: 'validateRailConflicts',
                    severity: 'error',
                    message: `Mixed-rail hard tie detected between ${left.node} (${left.voltage.toFixed(1)}V) and ${right.node} (${right.voltage.toFixed(1)}V).`,
                    compIds: [validator.getComponentIdFromNode(left.node), validator.getComponentIdFromNode(right.node)].filter(Boolean),
                    remediation: 'Separate 5V/3.3V rails or add proper level shifting/regulation between domains.',
                    confidence: 0.95,
                });
            } else if (resistance < 50) {
                validator.addError({
                    ruleId: 'validateRailConflicts',
                    severity: 'warn',
                    message: `Potential rail conflict path between ${left.node} and ${right.node} (${resistance.toFixed(1)}Ω).`,
                    remediation: 'Inspect resistor network to ensure rails are intentionally isolated.',
                    confidence: 0.75,
                });
            }
        }
    }
}

export function validateCrossComponentInteractions(validator) {
    console.log('🔍 Checking cross-component interaction risks...');

    const highSurgeTypes = ['openhw-motor', 'openhw-servo', 'openhw-stepper-motor'];
    const sensitiveTypes = ['openhw-ssd1306-oled', 'openhw-lcd1602-i2c', 'openhw-lcd2004-i2c', 'max30102'];

    const surgeComponents = validator.components.filter(component => validator.isType(component, ...highSurgeTypes));
    const sensitiveComponents = validator.components.filter(component => validator.isType(component, ...sensitiveTypes));

    if (!surgeComponents.length || !sensitiveComponents.length) return;

    const hasSharedSupplyPath = surgeComponents.some(surge => {
        const surgePins = getResolvedPins(validator, surge);
        return surgePins.some(pin => {
            const surgeNode = `${surge.id}.${pin.id}`;
            return sensitiveComponents.some(sensitive => {
                const sensitivePins = getResolvedPins(validator, sensitive);
                return sensitivePins.some(sensitivePin => {
                    const sensitiveNode = `${sensitive.id}.${sensitivePin.id}`;
                    const resistance = validator.findResistanceBetween(surgeNode, sensitiveNode);
                    return Number.isFinite(resistance) && resistance <= 5;
                });
            });
        });
    });

    if (hasSharedSupplyPath) {
        validator.addError({
            ruleId: 'validateCrossComponentInteractions',
            severity: 'warn',
            message: 'High-surge loads and sensitive peripherals appear to share a low-impedance rail path.',
            compIds: [...surgeComponents.map(component => component.id), ...sensitiveComponents.map(component => component.id)],
            remediation: 'Isolate sensitive devices with dedicated decoupling and separate high-current return paths.',
            autoFix: false,
            confidence: 0.8,
        });
    }
}

export function validateStrappingPins(validator) {
    console.log('🔍 Checking strapping pin ties...');
    validator.components
        .filter(component => isBoardComponent(validator, component))
        .forEach(board => {
            const proto = protocolPinsFor(board.type, getResolvedPins(validator, board));
            if (!proto.strapping.size) return;
            getResolvedPins(validator, board).forEach(pin => {
                if (!proto.strapping.has(normalizeBoardPin(pin.id))) return;
                const node = `${board.id}.${pin.id}`;
                if (!hasConnection(validator, node)) return;
                const tiedDirectly = (validator.getNeighbors(node) || []).some(neighbor =>
                    validator.getNodeDirectVoltage(neighbor) !== null &&
                    validator.findResistanceBetween(node, neighbor) === 0);
                if (tiedDirectly) {
                    validator.addError(`⚠️ [${board.id}] Pin ${pin.id} is a strapping pin tied directly to a rail/GND — this can change the boot mode. Use a resistor or a different pin.`);
                }
            });
        });
}
