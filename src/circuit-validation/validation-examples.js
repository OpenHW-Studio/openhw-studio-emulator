const UNO_PINS = [
    { id: '13', type: 'digital' },
    { id: '10', type: 'digital' },
    { id: 'A4', type: 'analog' },
    { id: 'A5', type: 'analog' },
    { id: '5V', type: 'power' },
    { id: '3v3', type: 'power' },
    { id: 'vin', type: 'power' },
    { id: 'gnd', type: 'power' },
    { id: 'gnd_1', type: 'power' },
    { id: 'gnd_2', type: 'power' },
    { id: 'gnd_3', type: 'power' },
];

const LED_PINS = [
    { id: 'A', type: 'input' },
    { id: 'K', type: 'input' },
];

const RES_PINS = [
    { id: 'p1', type: 'passive' },
    { id: 'p2', type: 'passive' },
];

const PUSHBUTTON_PINS = [
    { id: '1l', type: 'input' },
    { id: '2l', type: 'input' },
];

const POWER_SUPPLY_PINS = [
    { id: '5V', type: 'power' },
    { id: 'gnd', type: 'power' },
];

export function formatValidationError(error) {
    if (typeof error === 'string') return error;
    if (!error) return '';
    return error.message || error.text || JSON.stringify(error);
}

function makeUno(id) {
    return { id, type: 'openhw-arduino-uno', pins: UNO_PINS };
}

function makeLed(id) {
    return { id, type: 'openhw-led', pins: LED_PINS };
}

function makeResistor(id, value = '220') {
    return { id, type: 'openhw-resistor', pins: RES_PINS, attrs: { value } };
}

function makePowerSupply(id, voltage = 5) {
    return { id, type: 'openhw-power-supply', pins: POWER_SUPPLY_PINS, attrs: { voltage } };
}

function makePushbutton(id) {
    return { id, type: 'openhw-pushbutton', pins: PUSHBUTTON_PINS };
}

function makeDemoSensor(id, severity = 'warn') {
    return {
        id,
        type: 'demo-sensor',
        pins: [
            { id: 'VIN', type: 'power' },
            { id: 'GND', type: 'power' },
        ],
        validation: {
            rules: [
                {
                    id: 'demo-sensor-vin',
                    severity,
                    priority: 10,
                    description: 'Demo sensor VIN must stay below 3.6 V',
                    check(component, _graph, validator) {
                        const vin = validator.calculateVoltageAtNode(`${component.id}.VIN`);

                        if (vin === null || vin === undefined) {
                            return {
                                id: 'demo-sensor-vin-missing',
                                ruleId: 'demo-sensor-vin',
                                severity: 'error',
                                message: 'Demo sensor VIN is not connected.',
                                compIds: [component.id],
                                remediation: 'Wire VIN to a valid supply.',
                            };
                        }

                        if (vin > 3.6) {
                            return {
                                id: 'demo-sensor-vin-high',
                                ruleId: 'demo-sensor-vin',
                                severity,
                                message: `Demo sensor VIN is ${vin.toFixed(2)} V. Maximum allowed is 3.6 V.`,
                                compIds: [component.id],
                                remediation: 'Use a 3.3 V supply or add level shifting.',
                            };
                        }

                        return null;
                    },
                },
            ],
        },
    };
}

function makeDemoSensorProject(severity = 'warn', supplyVoltage = 5) {
    return {
        components: [
            makePowerSupply('ps_demo', supplyVoltage),
            makeDemoSensor('demo_1', severity),
        ],
        connections: [
            { from: 'ps_demo.5V', to: 'demo_1.VIN' },
            { from: 'ps_demo.gnd', to: 'demo_1.GND' },
        ],
    };
}

function makeVoltageDividerProject() {
    return {
        components: [
            makePowerSupply('ps_divider', 5),
            makeResistor('r_top', '1000'),
            makeResistor('r_bottom', '1000'),
        ],
        connections: [
            { from: 'ps_divider.5V', to: 'r_top.p1' },
            { from: 'r_top.p2', to: 'r_bottom.p1' },
            { from: 'r_bottom.p2', to: 'ps_divider.gnd' },
        ],
    };
}

export const validationCases = [
    {
        name: 'invalid_led_between_gpio_pins',
        expectPass: true,
        expectMessageIncludes: 'Unsupported pin-to-pin drive',
        project: {
            components: [
                makeUno('openhw-arduino-uno_2'),
                makeLed('openhw-led_4'),
            ],
            connections: [
                { from: 'openhw-arduino-uno_2.13', to: 'openhw-led_4.A' },
                { from: 'openhw-led_4.K', to: 'openhw-arduino-uno_2.10' },
            ],
        },
    },
    {
        name: 'esp32_strapping_gpio12_tied_to_gnd_warns',
        expectPass: true,
        expectMessageIncludes: 'strapping pin',
        project: {
            components: [
                { id: 'esp_strap', type: 'openhw-esp32', pins: [{ id: '12', type: 'digital' }, { id: '13', type: 'digital' }, { id: 'GND.2', type: 'power' }, { id: '3V3', type: 'power' }, { id: 'VIN', type: 'power' }] },
            ],
            connections: [
                { from: 'esp_strap.12', to: 'esp_strap.GND.2' },
            ],
        },
    },
    {
        name: 'cross_board_rail_tie_blocks',
        expectPass: false,
        expectMessageIncludes: 'Mixed-rail hard tie detected',
        project: {
            components: [
                makeUno('uno_tie'),
                { id: 'pico_tie', type: 'openhw-pico', pins: [{ id: 'GP15', type: 'digital' }, { id: '3V3', type: 'power' }, { id: 'VBUS', type: 'power' }, { id: 'GND', type: 'power' }] },
            ],
            connections: [
                { from: 'uno_tie.5V', to: 'pico_tie.3V3' },
            ],
        },
    },
    {
        name: 'valid_led_active_low',
        expectPass: true,
        project: {
            components: [
                makeUno('uno_al'),
                makeResistor('r_al'),
                makeLed('led_al'),
            ],
            connections: [
                { from: 'uno_al.5V', to: 'r_al.p1' },
                { from: 'r_al.p2', to: 'led_al.A' },
                { from: 'led_al.K', to: 'uno_al.13' },
            ],
        },
    },
    {
        name: 'valid_led_pins_less',
        expectPass: true,
        project: {
            components: [
                { id: 'uno_pl', type: 'openhw-arduino-uno', attrs: {} },
                { id: 'r_pl', type: 'openhw-resistor', attrs: { value: '220' } },
                { id: 'led_pl', type: 'openhw-led', attrs: {} },
            ],
            connections: [
                { from: 'uno_pl.13', to: 'r_pl.p1' },
                { from: 'r_pl.p2', to: 'led_pl.A' },
                { from: 'led_pl.K', to: 'uno_pl.gnd' },
            ],
        },
    },
    {
        name: 'valid_led_with_series_resistor_to_ground',
        expectPass: true,
        project: {
            components: [
                makeUno('uno_1'),
                makeResistor('r1'),
                makeLed('led_1'),
            ],
            connections: [
                { from: 'uno_1.13', to: 'r1.p1' },
                { from: 'r1.p2', to: 'led_1.A' },
                { from: 'led_1.K', to: 'uno_1.gnd' },
            ],
        },
    },
    {
        name: 'fatal_short_vcc_to_gnd',
        expectPass: false,
        expectMessageIncludes: 'FATAL SHORT CIRCUIT',
        project: {
            components: [
                makeUno('uno_short'),
            ],
            connections: [
                { from: 'uno_short.5V', to: 'uno_short.gnd' },
            ],
        },
    },
    {
        name: 'serial_pin_conflict_d0',
        expectPass: true,
        expectMessageIncludes: 'Serial USB communication',
        project: {
            components: [
                makeUno('uno_serial'),
                makeLed('led_serial'),
            ],
            connections: [
                { from: 'uno_serial.0', to: 'led_serial.A' },
            ],
        },
    },
    {
        name: 'led_floating_cathode',
        expectPass: true,
        expectMessageIncludes: 'Cathode (K) is floating',
        project: {
            components: [
                makeUno('uno_f'),
                makeLed('led_f'),
            ],
            connections: [
                { from: 'uno_f.13', to: 'led_f.A' },
            ],
        },
    },
    {
        name: 'component_validation_warns_but_passes',
        expectPass: true,
        expectMessageIncludes: 'Demo sensor VIN is 5.00 V',
        expectSeverity: 'warn',
        expectRuleId: 'demo-sensor-vin',
        project: makeDemoSensorProject('warn', 5),
    },
    {
        name: 'component_validation_blocks_overvoltage',
        expectPass: false,
        expectMessageIncludes: 'Demo sensor VIN is 5.00 V',
        expectSeverity: 'error',
        expectRuleId: 'demo-sensor-vin',
        project: makeDemoSensorProject('error', 5),
    },
    {
        name: 'resistive_divider_midpoint',
        expectPass: true,
        expectVoltageNode: 'r_top.p2',
        expectVoltageRange: [2.2, 2.8],
        project: makeVoltageDividerProject(),
    },
    {
        name: 'pushbutton_isolated_warning',
        expectPass: true,
        expectMessageIncludes: 'Button is completely disconnected',
        project: {
            components: [
                {
                    id: 'pb_1',
                    type: 'openhw-pushbutton',
                    pins: PUSHBUTTON_PINS,
                    validation: {
                        rules: [
                            {
                                id: 'pushbutton-floating',
                                severity: 'warn',
                                priority: 1,
                                check(component, graph) {
                                    const p1 = graph.get(`${component.id}.1l`);
                                    const p2 = graph.get(`${component.id}.2l`);

                                    if ((!p1 || p1.length === 0) && (!p2 || p2.length === 0)) {
                                        return {
                                            id: 'pushbutton-floating',
                                            ruleId: 'pushbutton-floating',
                                            severity: 'warn',
                                            message: 'Button is completely disconnected.',
                                            compIds: [component.id],
                                            remediation: 'Wire the switch into a circuit.',
                                        };
                                    }

                                    return null;
                                },
                            },
                        ],
                    },
                },
            ],
            connections: [],
        },
    },
    {
        name: 'mixed_rail_conflict_detected',
        expectPass: false,
        expectMessageIncludes: 'Mixed-rail hard tie detected',
        project: {
            components: [
                makeUno('uno_conflict'),
            ],
            connections: [
                { from: 'uno_conflict.5V', to: 'uno_conflict.3v3' },
            ],
        },
    },
    {
        name: 'colon_separator_resilience',
        expectPass: false,
        expectMessageIncludes: 'FATAL SHORT CIRCUIT',
        project: {
            components: [
                makeUno('uno_colon'),
            ],
            connections: [
                { from: 'uno_colon:5V', to: 'uno_colon:gnd' },
            ],
        },
    },
    {
        name: 'valid_servo_wiring',
        expectPass: true,
        project: {
            components: [
                makeUno('uno1'),
                makePowerSupply('psu', 5),
                { id: 'openhw_servo_1', type: 'openhw-servo', pins: [
                    { id: 'GND', type: 'power' },
                    { id: 'V+', type: 'power' },
                    { id: 'PWM', type: 'digital' }
                ]}
            ],
            connections: [
                { from: 'psu.gnd', to: 'uno1.gnd' },
                { from: 'openhw_servo_1.GND', to: 'uno1.gnd' },
                { from: 'openhw_servo_1.V+', to: 'psu.5V' },
                { from: 'openhw_servo_1.PWM', to: 'uno1.6' }
            ],
        },
    },
    {
        name: 'valid_i2c_pullup',
        expectPass: true,
        project: {
            components: [
                makeUno('uno1'),
                { 
                    id: 'oled', 
                    type: 'openhw-ssd1306-oled',
                    pins: [{id: 'GND'}, {id: 'VCC'}, {id: 'SCL'}, {id: 'SDA'}]
                },
                { 
                    id: 'r1', 
                    type: 'openhw-resistor', 
                    attrs: { value: '4700' },
                    pins: [{id: 'p1'}, {id: 'p2'}]
                },
                { 
                    id: 'r2', 
                    type: 'openhw-resistor', 
                    attrs: { value: '4700' },
                    pins: [{id: 'p1'}, {id: 'p2'}]
                }
            ],
            connections: [
                { from: 'uno1.A4', to: 'oled.SDA' },
                { from: 'uno1.A5', to: 'oled.SCL' },
                { from: 'uno1.A4', to: 'r1.p1' },
                { from: 'r1.p2', to: 'uno1.5V' },
                { from: 'uno1.A5', to: 'r2.p1' },
                { from: 'r2.p2', to: 'uno1.5V' },
                { from: 'uno1.GND', to: 'oled.GND' },
                { from: 'uno1.5V', to: 'oled.VCC' }
            ]
        }
    },
    {
        name: 'valid_i2c_oled_direct',
        expectPass: true,
        project: {
            components: [
                makeUno('uno1'),
                { 
                    id: 'oled', 
                    type: 'openhw-ssd1306-oled',
                    pins: [{id: 'GND'}, {id: 'VCC'}, {id: 'SCL'}, {id: 'SDA'}]
                }
            ],
            connections: [
                { from: 'uno1.A4', to: 'oled.SDA' },
                { from: 'uno1.A5', to: 'oled.SCL' },
                { from: 'uno1.GND', to: 'oled.GND' },
                { from: 'uno1.5V', to: 'oled.VCC' }
            ]
        }
    },
    {
        name: 'valid_lcd1602_i2c_wiring',
        expectPass: true,
        project: {
            components: [
                makeUno('uno1'),
                {
                    id: 'lcd1602_i2c_1',
                    type: 'openhw-lcd1602-i2c',
                    pins: [{ id: 'GND' }, { id: 'VCC' }, { id: 'SDA' }, { id: 'SCL' }]
                }
            ],
            connections: [
                { from: 'uno1.5V', to: 'lcd1602_i2c_1.VCC' },
                { from: 'uno1.gnd', to: 'lcd1602_i2c_1.GND' },
                { from: 'uno1.A4', to: 'lcd1602_i2c_1.SDA' },
                { from: 'uno1.A5', to: 'lcd1602_i2c_1.SCL' }
            ]
        }
    },
    {
        name: 'valid_potentiometer_wiring',
        expectPass: true,
        project: {
            components: [
                makeUno('uno1'),
                {
                    id: 'pot1',
                    type: 'openhw-potentiometer',
                    attrs: { value: '10000' },
                    pins: [{ id: '1' }, { id: 'SIG' }, { id: '2' }]
                }
            ],
            connections: [
                { from: 'uno1.gnd', to: 'pot1.1' },
                { from: 'uno1.A0', to: 'pot1.SIG' },
                { from: 'uno1.5V', to: 'pot1.2' }
            ]
        }
    }
];
