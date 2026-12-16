import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { CanTransceiverLogic } from './logic';

const delegate = CanTransceiverLogic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
          CanTransceiverLogic.prototype.validate!.call(undefined, component, graph)
    : () => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [{
        id: 'openhw-can-transceiver-connectivity',
        name: 'CAN / TWAI Transceiver connectivity',
        severity: 'warn',
        priority: 10,
        description: 'Validate CAN / TWAI Transceiver wiring.',
        check: (component: any, graph: Map<string, string[]>) => {
            const raw = delegate(component, graph);
            if (!raw) return null;
            const items = Array.isArray(raw) ? raw : [raw];
            return items.map((r: any) => createValidationIssue({
                ruleId: String(r.ruleId || 'openhw-can-transceiver-connectivity'),
                severity: r.severity || 'warn',
                message: String(r.message || ''),
                compIds: r.compIds || [component.id],
                remediation: r.remediation,
                autoFix: r.autoFix,
            }));
        },
    }],
};
