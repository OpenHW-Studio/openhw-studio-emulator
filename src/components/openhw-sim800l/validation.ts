// Backward-compat shim — validation lives in logic.ts::validate().
import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { SIM800LLogic } from './logic';

const delegate = SIM800LLogic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
        SIM800LLogic.prototype.validate!.call(undefined, component, graph)
    : (_component: any, _graph: Map<string, string[]>) => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [
        {
            id: 'sim800l-disconnected',
            name: 'OpenhwSim800l connection check',
            severity: 'warn',
            priority: 10,
            description: 'Warn when the component is completely disconnected.',
            check: (component: any, graph: Map<string, string[]>) => {
                const raw = delegate(component, graph);
                if (!raw) return null;
                return createValidationIssue({
                    ruleId: String(raw.ruleId || 'sim800l-disconnected'),
                    severity: raw.severity || 'warn',
                    message: String(raw.message || ''),
                    compIds: raw.compIds || [component.id],
                    remediation: raw.remediation,
                });
            }
        }
    ]
};
