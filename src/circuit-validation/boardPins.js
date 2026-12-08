// boardPins.js — per-board protocol pin designations for the validators.
//
// Every board family in the catalogs (src/components/*/manifest.json,
// group: Boards / Board Variants) gets its designated I2C / SPI / UART pins,
// strapping pins, input-only pins and PWM/ADC/interrupt capability here.
// Designations are derived in two layers:
//   1. Family defaults below (Arduino-core defaults per board family).
//   2. Augmentation from manifest pin descriptions ("GPIO2 / I2C1 SDA",
//      "SPI0 MOSI", "UART0 TXD", ...), which is how the Pi boards annotate
//      every protocol pin.
//
// Pin ids are stored NORMALIZED (the form the sync analyzer's normPin
// produces): GP15 -> "15", P13 -> "13", D13 -> "13", GPIO13 -> "13";
// STM32 port pins stay "PA5"/"PB6"; AVR analog stays "A0".."A15";
// named pins (Mega "SDA"/"SCL") stay as-is.

export function normalizeBoardPin(pinId) {
    const pin = String(pinId || '').trim().toUpperCase();
    if (/^GPIO\d+$/.test(pin)) return pin.slice(4);
    if (/^GP\d+$/.test(pin)) return pin.slice(2);
    if (/^D\d+$/.test(pin)) return pin.slice(1);
    if (/^P\d+$/.test(pin)) return pin.slice(1);
    return pin;
}

const UNO_PWM = new Set(['3', '5', '6', '9', '10', '11']);
const MEGA_PWM = new Set(['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '44', '45', '46']);
const ESP32_ADC = new Set(['0', '2', '4', '12', '13', '14', '15', '25', '26', '27', '32', '33', '34', '35', '36', '39']);
const NUMERIC = (pin) => /^\d+$/.test(pin);

const FAMILIES = [
    {
        match: /arduino-mega/,
        i2cSda: ['SDA'], i2cScl: ['SCL'],
        spiSck: ['52'], spiMiso: ['50'], spiMosi: ['51'], spiCs: ['53'],
        uart: [{ tx: ['1'], rx: ['0'] }, { tx: ['19'], rx: ['18'] }, { tx: ['17'], rx: ['16'] }, { tx: ['15'], rx: ['14'] }],
        pwm: (pin) => MEGA_PWM.has(pin),
        adc: (pin) => /^A\d+$/.test(pin),
        interrupt: (pin) => ['2', '3', '18', '19', '20', '21'].includes(pin),
    },
    {
        match: /arduino-uno|arduino-nano/,
        i2cSda: ['A4'], i2cScl: ['A5'],
        spiSck: ['13'], spiMiso: ['12'], spiMosi: ['11'], spiCs: ['10'],
        uart: [{ tx: ['1'], rx: ['0'] }],
        pwm: (pin) => UNO_PWM.has(pin),
        adc: (pin) => /^A\d+$/.test(pin),
        interrupt: (pin) => ['2', '3'].includes(pin),
    },
    {
        match: /attiny/,
        // ATtiny85 USI: SDA=PB0, SCL=PB2 (shared with MOSI/SCK).
        i2cSda: ['0'], i2cScl: ['2'],
        spiSck: ['2'], spiMiso: ['1'], spiMosi: ['0'], spiCs: [],
        uart: [],
        pwm: (pin) => ['0', '1', '4'].includes(pin),
        adc: (pin) => ['2', '3', '4'].includes(pin),
        interrupt: (pin) => pin === '2',
    },
    {
        match: /esp32c6/,
        i2cSda: ['8'], i2cScl: ['9'],
        spiSck: [], spiMiso: [], spiMosi: [], spiCs: [],
        uart: [{ tx: ['16'], rx: ['17'] }],
        strapping: ['4', '5', '15'],
        pwm: NUMERIC,
        adc: (pin) => ['0', '1', '2', '3', '4', '5', '6'].includes(pin),
        interrupt: NUMERIC,
    },
    {
        match: /esp32c3/,
        i2cSda: ['8'], i2cScl: ['9'],
        spiSck: ['4'], spiMiso: ['5'], spiMosi: ['6'], spiCs: ['7'],
        uart: [{ tx: ['21'], rx: ['20'] }],
        strapping: ['2', '8', '9'],
        pwm: NUMERIC,
        adc: (pin) => ['0', '1', '2', '3', '4'].includes(pin),
        interrupt: NUMERIC,
    },
    {
        match: /esp32s3/,
        i2cSda: ['8'], i2cScl: ['9'],
        spiSck: ['12'], spiMiso: ['13'], spiMosi: ['11'], spiCs: ['10'],
        uart: [{ tx: ['43'], rx: ['44'] }],
        strapping: ['0', '45', '46'],
        inputOnly: ['46'],
        pwm: NUMERIC,
        adc: (pin) => NUMERIC(pin) && Number(pin) >= 1 && Number(pin) <= 20,
        interrupt: NUMERIC,
    },
    {
        match: /esp32/,
        // Classic ESP32 (+ SC/CAM clones): VSPI defaults, HSPI alternates.
        i2cSda: ['21'], i2cScl: ['22'],
        spiSck: ['18', '14'], spiMiso: ['19', '12'], spiMosi: ['23', '13'], spiCs: ['5', '15'],
        uart: [{ tx: ['1'], rx: ['3'] }],
        strapping: ['0', '2', '12', '15'],
        inputOnly: ['34', '35', '36', '37', '38', '39'],
        pwm: NUMERIC,
        adc: (pin) => ESP32_ADC.has(pin),
        interrupt: NUMERIC,
    },
    {
        match: /pico/,
        // RP2040/RP2350 pinmux is flexible; these are the Arduino-core
        // defaults (I2C0 GP4/GP5, SPI0 GP16-19, UART0 GP0/GP1, UART1 GP4/GP5).
        i2cSda: ['4'], i2cScl: ['5'],
        spiSck: ['18', '10'], spiMiso: ['16', '8'], spiMosi: ['19', '11'], spiCs: ['17', '9'],
        uart: [{ tx: ['0'], rx: ['1'] }, { tx: ['4'], rx: ['5'] }],
        pwm: NUMERIC,
        adc: (pin) => ['26', '27', '28', '29'].includes(pin),
        interrupt: NUMERIC,
    },
    {
        match: /stm32f4|stm32f401|stm32f407|stm32f411|stm32f429/,
        i2cSda: ['PB7', 'PB10', 'PB8'], i2cScl: ['PB6', 'PB11', 'PB9'],
        spiSck: ['PA5', 'PB13', 'PC10'], spiMiso: ['PA6', 'PB14', 'PC11'], spiMosi: ['PA7', 'PB15', 'PC12'], spiCs: ['PA4', 'PB12'],
        uart: [{ tx: ['PA9'], rx: ['PA10'] }, { tx: ['PA2'], rx: ['PA3'] }, { tx: ['PB10'], rx: ['PB11'] }, { tx: ['PC10'], rx: ['PC11'] }],
        pwm: (pin) => !['PC13', 'PC14', 'PC15'].includes(pin),
        adc: (pin) => /^(PA[0-7]|PB[01]|PC[0-5]|PF([3-9]|10))$/.test(pin),
        interrupt: (pin) => /^P[A-D]\d+$/.test(pin),
    },
    {
        match: /stm32/,
        // F1/GD32/Maple/Nucleo: I2C1 PB6/PB7, I2C2 PB10/PB11; SPI1 PA4-7,
        // SPI2 PB12-15; USART1 PA9/PA10, USART2 PA2/PA3, USART3 PB10/PB11.
        i2cSda: ['PB6', 'PB10'], i2cScl: ['PB7', 'PB11'],
        spiSck: ['PA5', 'PB13'], spiMiso: ['PA6', 'PB14'], spiMosi: ['PA7', 'PB15'], spiCs: ['PA4', 'PB12'],
        uart: [{ tx: ['PA9'], rx: ['PA10'] }, { tx: ['PA2'], rx: ['PA3'] }, { tx: ['PB10'], rx: ['PB11'] }],
        pwm: (pin) => !['PC13', 'PC14', 'PC15'].includes(pin),
        adc: (pin) => /^(PA[0-7]|PB[01]|PC[0-5])$/.test(pin),
        interrupt: (pin) => /^P[A-D]\d+$/.test(pin),
    },
    {
        match: /microbit/,
        // micro:bit edge connector: I2C on P19(SCL)/P20(SDA), SPI on
        // P11(CS)/P13(SCK)/P14(MISO)/P15(MOSI).
        i2cSda: ['20'], i2cScl: ['19'],
        spiSck: ['13'], spiMiso: ['14'], spiMosi: ['15'], spiCs: ['11'],
        uart: [],
        pwm: (pin) => ['0', '1', '2', '10'].includes(pin),
        adc: (pin) => ['0', '1', '2', '3', '4', '10'].includes(pin),
        interrupt: NUMERIC,
    },
    {
        match: /openhw-pi|rp4/,
        i2cSda: ['2'], i2cScl: ['3'],
        spiSck: ['11', '21'], spiMiso: ['9', '19'], spiMosi: ['10', '20'], spiCs: ['8', '7'],
        uart: [{ tx: ['14'], rx: ['15'] }, { tx: ['8'], rx: ['10'] }],
        pwm: (pin) => ['12', '13', '18', '19'].includes(pin),
        adc: () => false,
        interrupt: NUMERIC,
    },
];

const NO_PROTOCOL = {
    i2cSda: new Set(), i2cScl: new Set(),
    spiSck: new Set(), spiMiso: new Set(), spiMosi: new Set(), spiCs: new Set(),
    uart: [], strapping: new Set(), inputOnly: new Set(),
    pwmCapable: () => false, adcCapable: () => false, interruptCapable: () => false,
};

/**
 * protocolPinsFor(boardType, pins) -> designated protocol pins + capability
 * predicates for one board instance. `pins` are manifest-shaped pin objects
 * ({id, type?, description?, features?}); missing pins simply yield the
 * family defaults (callers intersect with actually-wired pins).
 */
export function protocolPinsFor(boardType, pins = []) {
    const type = String(boardType || '').toLowerCase();
    const fam = FAMILIES.find((f) => f.match.test(type));
    if (!fam) return { ...NO_PROTOCOL };

    const i2cSda = new Set(fam.i2cSda || []);
    const i2cScl = new Set(fam.i2cScl || []);
    const spiSck = new Set(fam.spiSck || []);
    const spiMiso = new Set(fam.spiMiso || []);
    const spiMosi = new Set(fam.spiMosi || []);
    const spiCs = new Set(fam.spiCs || []);
    const uart = (fam.uart || []).map((u) => ({ tx: new Set(u.tx || []), rx: new Set(u.rx || []) }));
    if (!uart.length) uart.push({ tx: new Set(), rx: new Set() });

    // Augment from manifest annotations (Pi header documentation, Mega
    // SDA/SCL pin ids, Pico header alternate-function labels, ...).
    for (const pin of pins || []) {
        const id = normalizeBoardPin(pin?.id);
        if (!id) continue;
        const desc = String(pin?.description || '').toUpperCase();
        const hay = `${id} ${desc}`;
        if (/\bSDA\b/.test(hay)) i2cSda.add(id);
        if (/\bSCL\b/.test(hay)) i2cScl.add(id);
        if (/\bSCK\b|\bSCLK\b/.test(hay)) spiSck.add(id);
        if (/\bMOSI\b/.test(hay)) spiMosi.add(id);
        if (/\bMISO\b/.test(hay)) spiMiso.add(id);
        if (/\bTXD?\b/.test(desc)) uart[0].tx.add(id);
        if (/\bRXD?\b/.test(desc)) uart[0].rx.add(id);
        const feats = Array.isArray(pin?.features) ? pin.features.join(' ') : '';
        const fhay = `${id} ${feats}`.toUpperCase();
        if (/\bSDA\b/.test(fhay)) i2cSda.add(id);
        if (/\bSCL\b/.test(fhay)) i2cScl.add(id);
    }

    return {
        i2cSda, i2cScl,
        spiSck, spiMiso, spiMosi, spiCs,
        uart,
        strapping: new Set(fam.strapping || []),
        inputOnly: new Set(fam.inputOnly || []),
        pwmCapable: (pin) => { try { return !!fam.pwm(normalizeBoardPin(pin)); } catch { return false; } },
        adcCapable: (pin) => { try { return !!fam.adc(normalizeBoardPin(pin)); } catch { return false; } },
        interruptCapable: (pin) => { try { return !!fam.interrupt(normalizeBoardPin(pin)); } catch { return false; } },
    };
}
