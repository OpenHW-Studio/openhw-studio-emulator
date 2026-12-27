// Export everything from the emulator components package so the frontend can import it
// Schematic View symbols live with each component in <component>/schematic.ts.
export { SCHEMATICS, getSchematic } from './schematics';
export type { SchematicSymbol, SchematicPin, SchematicPinSide } from './schematic-types';
export { BaseComponent } from './BaseComponent';
export { WasmComponent } from './WasmComponent';
export { DisplayRenderContext, useDisplayRenderWorker } from '../display/DisplayRenderContext';
export * from '../protocol-handlers/index';
export { default as openhwLed } from './openhw-led';
export { default as openhwArduinoUno } from './openhw-arduino-uno';
// Board shells (UI-only while execution is AVR-only): the svg/manifest/ui
// artwork stays on canvas; CPU/runner logic returns from scratch later.
export { default as openhwPico } from './openhw-pico/index';
export { default as openhwPico2 } from './openhw-pico-2/index';
export { default as openhwPicoW } from './openhw-pico-w/index';
export { default as openhwPico2W } from './openhw-pico-2-w/index';
export { default as openhwPicoEth } from './openhw-pico-eth/index';
export { default as openhwPico2Eth } from './openhw-pico-2-eth/index';
export { default as openhwPicoW6300 } from './openhw-pico-w6300/index';
export { default as openhwPico2W6300 } from './openhw-pico-2-w6300/index';
// RP2354B (Clintech Pico class) — bare board, no radio/ethernet sub-components;
// frontend pico-runner selects RP2354B silicon via pico-emu chip=4. UI-only shell.
export { default as openhwPico2354b } from './openhw-pico-2354b/index';
export { default as openhwEsp32 } from './ESP32/index';
export { default as openhwEsp32Sc } from './ESP32SC/index';
// ESP32-S3 / C3 / C6 board shells — same esp32sim host-bridge engine as the
// classic A/B board, with chip-specific boot arg, ROM and pin maps. UI-only.
export { default as openhwEsp32S3 } from './ESP32S3/index';
export { default as openhwEsp32C3 } from './ESP32C3/index';
export { default as openhwEsp32C6 } from './ESP32C6/index';
// ESP32-C61 / H2 / S31 / P4 / ESP-Mosaico board shells — same esp32sim
// host-bridge engine as the C6 shell, with chip-specific boot arg, ROM and
// pin maps. UI-only like the other board shells above.
export { default as openhwEsp32C61 } from './ESP32C61/index';
export { default as openhwEsp32H2 } from './ESP32H2/index';
export { default as openhwEsp32S31 } from './ESP32S31/index';
export { default as openhwEsp32P4 } from './ESP32P4/index';
export { default as openhwEsp32Mosaico } from './ESP32Mosaico/index';
// Uno R4 board shells — dual-worker RA4M1 (+ESP32-S3 modem on WiFi) engine
// lives in the frontend uno-r4-runner; UI-only shells like ESP32C3 above.
export { default as openhwUnoR4Minima } from './openhw-uno-r4-minima/index';
export { default as openhwUnoR4Wifi } from './openhw-uno-r4-wifi/index';
// Raspberry Pi 3 B+ / 4 B / 5 board shells — CPython/Pyodide peripheral
// simulation (see the rpi-pyodide-runner in the frontend). UI-only logic.
export { default as openhwPi3 } from './PI3/index';
export { default as openhwPi4 } from './PI4/index';
export { default as openhwPi5 } from './PI5/index';
// rp4a (Pyodide; openhw-pi4 alias kept) and rp4b (Linux on sbc-emu) are two
// different Pi 4 B boards with two different engines.
export { default as openhwRp4a } from './RP4A/index';
export { default as openhwRp4b } from './RP4B/index';
// Host camera frame source for the Pi picamera2 driver.
export { default as openhwCameraModule } from './openhw-camera-module/index';
export { default as openhwEsp32Cam } from './openhw-esp32-cam/index';
export { default as openhwMicrobitV2 } from './openhw-microbit-v2/index';
export { default as openhwLtdcDisplay } from './openhw-ltdc-display/index';
export { default as openhwUsbDevice } from './openhw-usb-device/index';
export { default as openhwStm32BluePill } from './openhw-stm32-bluepill/index';
export { default as openhwStm32f103cb } from './openhw-stm32f103cb/index';
export { default as openhwStm32MapleMini } from './openhw-stm32-maple-mini/index';
export { default as openhwStm32NucleoF103rb } from './openhw-stm32-nucleo-f103rb/index';
export { default as openhwStm32f103rc } from './openhw-stm32f103rc/index';
export { default as openhwStm32Gd32f103c8 } from './openhw-stm32-gd32f103c8/index';
export { default as openhwStm32Gd32f103cb } from './openhw-stm32-gd32f103cb/index';
export { default as openhwStm32Gd32f103rb } from './openhw-stm32-gd32f103rb/index';
export { default as openhwStm32f4 } from './openhw-stm32f4/index';
export { default as openhwStm32f401 } from './openhw-stm32f401/index';
export { default as openhwStm32f411 } from './openhw-stm32f411/index';
export { default as openhwStm32f407ve } from './openhw-stm32f407ve/index';
export { default as openhwStm32f429 } from './openhw-stm32f429/index';
export { default as openhw8086 } from './openhw-8086/index';
export { default as openhw8088 } from './openhw-8088/index';
export { default as openhw8085 } from './openhw-8085/index';
export { default as openhw8051 } from './openhw-8051/index';
export { default as openhw6502 } from './openhw-6502/index';
export { default as openhwZ80 } from './openhw-z80/index';
export { default as openhwRv32 } from './openhw-rv32/index';
export { default as openhwResistor } from './openhw-resistor';
export { default as openhwPushbutton } from './openhw-pushbutton';
export { default as openhw6mmPushbutton } from './openhw-6mm-pushbutton';
export { default as openhwPowerSupply } from './openhw-power-supply';
export { default as openhwNeopixelMatrix } from './openhw-neopixel-matrix';
export { default as openhwBuzzer } from './openhw-buzzer';
export { default as openhwMotor } from './openhw-motor';
export { default as openhwServo } from './openhw-servo';
export { default as openhwMotorDriver } from './openhw-motor-driver';
export { default as openhwSlidePotentiometer } from './openhw-slide-potentiometer';
export { default as openhwSlideSwitch } from './openhw-slide-switch';
export { default as openhwPotentiometer } from './openhw-potentiometer';
export { default as openhw74hc595 } from './openhw-74hc595';
export { default as openhw74hc165 } from './openhw-74hc165';

export { default as openhwMax7219 } from './openhw-max7219';
export { default as openhwSSD1306Oled } from './openhw-ssd1306-oled';
export { default as openhw7Segment } from './openhw-7segment';
export { default as openhwIli9341 } from './openhw-ili9341';
export { default as openhwLcd2004I2C } from './openhw-lcd2004-i2c';
export { default as openhwLcd2004 } from './openhw-lcd2004';
export { default as openhwLcd1602I2C } from './openhw-lcd1602-i2c';
export { default as openhwLcd1602 } from './openhw-lcd1602';
export { default as openhwLdrModule } from './openhw-ldr-module';
export { default as max30102 } from './max30102';
export { default as openhwSdCard } from './openhw-sd-card';
export { default as openhwMembraneKeypad } from './openhw-membrane-keypad';
export { default as openhwAnalogJoystick } from './openhw-analog-joystick';
export { default as openhwTm16377Segment } from './openhw-tm1637-7segment';
export { default as openhwNeopixelRing } from './openhw-neopixel-ring';
export { default as openhwBreadboard } from './openhw-breadboard';
export { default as openhwBreadboardHalf } from './openhw-breadboard-half';
export { default as openhwBreadboardMini } from './openhw-breadboard-mini';
export { default as openhwA4988 } from './openhw-a4988';
export { default as openhwStepperMotor } from './openhw-stepper-motor';
export { default as openhwBiaxialStepper } from './openhw-biaxial-stepper';
export { default as openhwL293D } from './openhw-l293d';
export { default as openhwRGBLED } from './openhw-rgb-led';
export { default as openhwRotaryEncoder } from './openhw-rotary-encoder';
export { default as openhwLogicAnalyzer } from './openhw-logic-analyzer';
export { default as openhwNokia5110 } from './openhw-nokia-5110';
export { default as openhwSoilMoistureSensor } from './openhw-soil-moisture-sensor';
export { default as openhwNpnTransistor } from './openhw-npn-transistor';
export { default as openhwDiode } from './openhw-diode';
export { default as openhwPhotodiode } from './openhw-photodiode';
export { default as openhwPCA9685 } from './openhw-pca9685';
export { default as openhwPCA9865 } from './openhw-pca9865';
export { default as openhwArduinoSensorShield } from './openhw-arduino-sensor-shield';
export { default as openhwArduinoNano } from './openhw-arduino-nano';
export { default as openhwBattery } from './openhw-battery';
export { default as openhwCharger } from './openhw-charger';
export { default as openhwPhotoresistor } from './openhw-photoresistor';
export { default as openhwNtcTemperatureSensor } from './openhw-ntc-temperature-sensor';
export { default as openhwBmp180 } from './openhw-bmp180';
export { default as openhwDs1307Rtc } from './openhw-ds1307-rtc';
export { default as openhwMpu6050 } from './openhw-mpu6050';
export { default as openhwNtcThermistor } from './openhw-ntc-thermistor';
export { default as openhwRelayModule } from './openhw-relay-module';
export { default as openhwKs2eMDc5 } from './openhw-ks2e-m-dc5';
export { default as openhwHx711_5 } from './openhw-hx711_5';
export { default as openhwHx711_50 } from './openhw-hx711_50';
export { default as openhwIrRemote } from './openhw-ir-remote';
export { default as openhwEPaperDisplay } from './openhw-ePaperDisplay';
export { default as openhwIli9341Touch } from './openhw-ili9341-touch';
export { default as openhwPcm5102 } from './openhw-pcm5102';
export { default as openhwMax98357 } from './openhw-max98357';
export { default as openhwInmp441 } from './openhw-inmp441';
export { default as openhwSph0645 } from './openhw-sph0645';
export { default as openhw5wSpeaker } from './openhw-5w-speaker';

export { default as logicMux2to1 } from './logic-mux-2to1';
export { default as logicDFlipFlop } from './logic-d-flipflop';
export { default as logicDFlipFlopR } from './logic-d-flipflop-r';
export { default as logicDFlipFlopDsr } from './logic-d-flipflop-dsr';
export { default as logicNotGate } from './logic-not-gate';
export { default as logicBufferGate } from './logic-buffer-gate';
export { default as logicAndGate } from './logic-and-gate';
export { default as logicOrGate } from './logic-or-gate';
export { default as logicNorGate } from './logic-nor-gate';
export { default as logicNandGate } from './logic-nand-gate';
export { default as logicXorGate } from './logic-xor-gate';
export { default as logicXnorGate } from './logic-xnor-gate';
export { default as logicClockGenerator } from './logic-clock-generator';
export { default as logicIc74xx } from './logic-ic-74xx';
export { default as openhwArduinoMega } from './openhw-arduino-mega';
export { default as openhwAttiny85 } from './openhw-attiny85';
export { default as openhwHcSr04 } from './openhw-hc-sr04';
export { default as openhwSimulationMonitor } from './openhw-simulation-monitor';
export { default as openhwDs18b20 } from './openhw-ds18b20';
export { default as openhwIrReceiver } from './openhw-ir-receiver';
export { default as openhwMfrc522 } from './openhw-mfrc522';
export { nrf24l01 as openhwNrf24l01 } from './openhw-nrf24l01';
export { bleNetwork as openhwBleNetwork } from './openhw-ble-network';
export { cc1101 as openhwCc1101 } from './openhw-cc1101';
export { default as openhwMq2GasSensor } from './MQ2-gas-sensor';
export { default as openhwPirMotionSensor } from './PIR-Motion-Sensor';
export { default as openhwRaindropModule } from './Raindrop-module';
export { default as openhwRaindropPad } from './Raindrop-pad';
export { default as openhwDht22 } from './DHT-22';
export { default as openhwText } from './openhw-text';
export { default as openhwImage } from './openhw-image';

// Deterministic peripheral models added with host-bridge I/O (I2C/SPI/PWM/digital).
export { default as openhwADS1115 } from './openhw-ads1115';
export { default as openhwSHT31 } from './openhw-sht31';
export { default as openhwBH1750 } from './openhw-bh1750';
export { default as openhwINA219 } from './openhw-ina219';
export { default as openhwDS3231 } from './openhw-ds3231';
export { default as openhwMCP3008 } from './openhw-mcp3008';
export { default as openhwMCP23017 } from './openhw-mcp23017';
export { default as openhwPCF8574 } from './openhw-pcf8574';
export { default as openhwULN2003 } from './openhw-uln2003';
export { default as openhwTB6612FNG } from './openhw-tb6612fng';
export { default as openhwTTP223 } from './openhw-ttp223';
export { default as openhw74HC138 } from './openhw-74hc138';
export { default as openhwST7735 } from './openhw-st7735';
export { default as openhwST7565 } from './openhw-st7565/index';
export { default as openhwSTM32WB55 } from './openhw-stm32wb55/index';
export { default as openhwFlipperZero } from './openhw-flipper-zero/index';
// ESP-Mosaico example parts (esp-emulator parity: co5300/cst9220/bq27220/es8311/bmi270/sc101iot/mosaico_interact).
export { default as openhwCO5300 } from './openhw-co5300/index';
export { default as openhwCST9220 } from './openhw-cst9220/index';
export { default as openhwBQ27220 } from './openhw-bq27220/index';
export { default as openhwES8311 } from './openhw-es8311/index';
export { default as openhwBMI270 } from './openhw-bmi270/index';
export { default as openhwSC101IOT } from './openhw-sc101iot/index';
export { default as openhwMosaicoInteract } from './openhw-mosaico-interact/index';
export { default as openhwBQ25896 } from './openhw-bq25896/index';
export { default as openhwST25R3916 } from './openhw-st25r3916/index';
export { default as openhwIButton } from './openhw-ibutton/index';
export { driveLogicPin, cyclesToUs, numericAttr, disconnectedPins, issue } from './bridge-drive';
    // Removed duplicate export
export { FullCircuitValidator, analyzeCodeHardwareSync, ProtocolAnalyzer, runUnifiedValidation } from '../circuit-validation/index.js';


