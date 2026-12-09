export function validateShortCircuits(validator) {
    console.log("🔍 Checking for VCC-GND Short Circuits...");
    const powerNodes = [];

    validator.components.forEach(component => {
        // Every MCU rail pin (5V/VBUS/VSYS/3V3 labels) is a BFS source; a
        // 0-ohm path from any of them to GND is a genuine short. Previously
        // only the Uno 5V pin started the search, so e.g. a Pico VBUS-GND
        // or STM32 3V3-GND bridge was invisible.
        if (validator.isMcuComponent(component)) {
            validator.getComponentPins(component).forEach(pinId => {
                const label = validator.getPinNumericVoltageLabel(pinId);
                if (label !== null && label > 0) powerNodes.push(`${component.id}.${pinId}`);
            });
        }

        if (validator.isPowerSupplyComponent(component)) {
            validator.getComponentPins(component).forEach(pinId => {
                const node = `${component.id}.${pinId}`;
                const v = validator.getNodeDirectVoltage(node);
                if (Number.isFinite(v) && v > 0) powerNodes.push(node);
            });
        }
    });

    powerNodes.forEach(startNode => {
        const queue = [[startNode, new Set([startNode]), 0]];

        while (queue.length > 0) {
            const [currentNode, visited, resistance] = queue.shift();

            if (validator.isGroundNode(currentNode) && resistance === 0) {
                validator.addError('🔥 FATAL SHORT CIRCUIT: Direct path from VCC to GND detected with 0 ohm resistance!');
                return;
            }

            const neighbors = validator.graph.get(currentNode) || [];
            for (const neighbor of neighbors) {
                if (!visited.has(neighbor)) {
                    const newVisited = new Set(visited);
                    newVisited.add(neighbor);

                    const comp = validator.getComponent(neighbor);
                    if (!comp) {
                        queue.push([neighbor, newVisited, resistance]);
                        continue;
                    }

                    let addedResistance = 0;
                    if (validator.isType(comp, 'resistor', 'openhw-resistor')) {
                        // Same default as every other traversal (220Ω): a
                        // missing/wrapped attrs.value must not read as a 0Ω
                        // wire and turn a pull-up/pull-down resistor into a
                        // false FATAL SHORT.
                        addedResistance = validator.getTraversalResistance(comp);
                        const nextNode = validator.getOtherTerminalNode(comp, neighbor);
                        if (nextNode) {
                            queue.push([nextNode, newVisited, resistance + addedResistance]);
                            continue;
                        }
                    } else if (validator.isType(comp, 'potentiometer', 'openhw-potentiometer', 'openhw-slide-potentiometer')) {
                        const nextNode = validator.getOtherTerminalNode(comp, neighbor);
                        if (nextNode) {
                            // Potentiometers have a resistive track (typically 10kΩ) between VCC and GND
                            queue.push([nextNode, newVisited, resistance + 10000]);
                            continue;
                        }
                    } else if (validator.isType(comp, 'switch', 'openhw-pushbutton')) {
                        const nextNode = validator.getOtherTerminalNode(comp, neighbor);
                        if (nextNode) {
                            queue.push([nextNode, newVisited, resistance]);
                            continue;
                        }
                    }

                    if (validator.isType(comp, 'openhw-led', 'openhw-motor', 'openhw-servo', 'openhw-buzzer')) continue;

                    queue.push([neighbor, newVisited, resistance + addedResistance]);
                }
            }
        }
    });
}
