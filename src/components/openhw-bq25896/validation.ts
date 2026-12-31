import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { Bq25896Logic } from './logic';

const delegate = Bq25896Logic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
          Bq25896Logic.prototype.validate!.call(undefined, component, graph)
    : () => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [{
        id: 'openhw-bq25896-connectivity',
        name: 'Bq25896 (I2C) connectivity',
        severity: 'warn',
        priority: 10,
        description: 'Validate Bq25896 (I2C) wiring.',
        check: (component: any, graph: Map<string, string[]>) => {
            const raw = delegate(component, graph);
            if (!raw) return null;
            const items = Array.isArray(raw) ? raw : [raw];
            return items.map((r: any) => createValidationIssue({
                ruleId: String(r.ruleId || 'openhw-bq25896-connectivity'),
                severity: r.severity || 'warn',
                message: String(r.message || ''),
                compIds: r.compIds || [component.id],
                remediation: r.remediation,
                autoFix: r.autoFix,
            }));
        },
    }],
};
