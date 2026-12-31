import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { IbuttonLogic } from './logic';

const delegate = IbuttonLogic.prototype.validate
    ? (component: any, graph: Map<string, string[]>) =>
          IbuttonLogic.prototype.validate!.call(undefined, component, graph)
    : () => null;

export const validation: { rules: ComponentValidationRule[] } = {
    rules: [{
        id: 'openhw-ibutton-connectivity',
        name: 'Ibutton (GPIO) connectivity',
        severity: 'warn',
        priority: 10,
        description: 'Validate Ibutton (GPIO) wiring.',
        check: (component: any, graph: Map<string, string[]>) => {
            const raw = delegate(component, graph);
            if (!raw) return null;
            const items = Array.isArray(raw) ? raw : [raw];
            return items.map((r: any) => createValidationIssue({
                ruleId: String(r.ruleId || 'openhw-ibutton-connectivity'),
                severity: r.severity || 'warn',
                message: String(r.message || ''),
                compIds: r.compIds || [component.id],
                remediation: r.remediation,
                autoFix: r.autoFix,
            }));
        },
    }],
};
