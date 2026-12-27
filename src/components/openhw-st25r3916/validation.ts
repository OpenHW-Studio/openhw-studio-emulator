import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { St25r3916Logic } from './logic';

const delegate = St25r3916Logic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
          St25r3916Logic.prototype.validate!.call(undefined, component, graph)
    : () => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [{
        id: 'openhw-st25r3916-connectivity',
        name: 'St25r3916 (SPI) connectivity',
        severity: 'warn',
        priority: 10,
        description: 'Validate St25r3916 (SPI) wiring.',
        check: (component: any, graph: Map<string, string[]>) => {
            const raw = delegate(component, graph);
            if (!raw) return null;
            const items = Array.isArray(raw) ? raw : [raw];
            return items.map((r: any) => createValidationIssue({
                ruleId: String(r.ruleId || 'openhw-st25r3916-connectivity'),
                severity: r.severity || 'warn',
                message: String(r.message || ''),
                compIds: r.compIds || [component.id],
                remediation: r.remediation,
                autoFix: r.autoFix,
            }));
        },
    }],
};
