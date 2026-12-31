import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { St7565Logic } from './logic';

const delegate = St7565Logic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
          St7565Logic.prototype.validate!.call(undefined, component, graph)
    : () => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [{
        id: 'openhw-st7565-connectivity',
        name: 'ST7565 128x64 SPI LCD connectivity',
        severity: 'warn',
        priority: 10,
        description: 'Warn when power or SPI display pins are floating.',
        check: (component: any, graph: Map<string, string[]>) => {
            const raw = delegate(component, graph);
            if (!raw) return null;
            const items = Array.isArray(raw) ? raw : [raw];
            return items.map((r: any) => createValidationIssue({
                ruleId: String(r.ruleId || 'openhw-st7565-connectivity'),
                severity: r.severity || 'warn',
                message: String(r.message || ''),
                compIds: r.compIds || [component.id],
                remediation: r.remediation,
                autoFix: r.autoFix,
            }));
        },
    }],
};

