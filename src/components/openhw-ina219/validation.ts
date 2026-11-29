// Backward-compat shim — validation lives in logic.ts::validate().
import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { INA219Logic } from './logic';

const delegate = INA219Logic.prototype.validate
  ? (component: any, graph: Map<string, string[]>) =>
      INA219Logic.prototype.validate!.call(undefined, component, graph)
  : (_component: any, _graph: Map<string, string[]>) => null;

export const validation: { rules: ComponentValidationRule[] } = {
  rules: [{
    id: 'openhw-ina219-connectivity',
    name: 'INA219 Current Monitor connectivity',
    severity: 'warn',
    priority: 10,
    description: 'Warn when power or communication pins are floating.',
    check: (component: any, graph: Map<string, string[]>) => {
      const raw = delegate(component, graph);
      if (!raw) return null;
      const items = Array.isArray(raw) ? raw : [raw];
      return items.map((r: any) => createValidationIssue({
        ruleId: String(r.ruleId || 'openhw-ina219-connectivity'),
        severity: r.severity || 'warn',
        message: String(r.message || ''),
        compIds: r.compIds || [component.id],
        remediation: r.remediation,
        autoFix: r.autoFix,
      }));
    },
  }],
};
