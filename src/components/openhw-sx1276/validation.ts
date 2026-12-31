// Backward-compat shim — validation lives in logic.ts::validate().
import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { SX1276Logic } from './logic';

const delegate = SX1276Logic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
        SX1276Logic.prototype.validate!.call(undefined, component, graph)
    : (_component: any, _graph: Map<string, string[]>) => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [
        {
            id: 'sx1276-disconnected',
            name: 'OpenhwSx1276 connection check',
            severity: 'warn',
            priority: 10,
            description: 'Warn when the component is completely disconnected.',
            check: (component: any, graph: Map<string, string[]>) => {
                const raw = delegate(component, graph);
                if (!raw) return null;
                return createValidationIssue({
                    ruleId: String(raw.ruleId || 'sx1276-disconnected'),
                    severity: raw.severity || 'warn',
                    message: String(raw.message || ''),
                    compIds: raw.compIds || [component.id],
                    remediation: raw.remediation,
                });
            }
        }
    ]
};
