// Backward-compat shim — validation lives in logic.ts::validate().
import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { GPSLogic } from './logic';

const delegate = GPSLogic.prototype.validate
  ? (component: any, graph: Map<string, string[]>) =>
      GPSLogic.prototype.validate!.call(undefined, component, graph)
  : (_component: any, _graph: Map<string, string[]>) => null;

export const validation: { rules: ComponentValidationRule[] } = {
  rules: [{
    id: 'openhw-gps-connectivity',
    name: 'GPS connectivity',
    severity: 'warn',
    priority: 10,
    description: 'Warn when power or TX pins are floating.',
    check: (component: any, graph: Map<string, string[]>) => {
      const raw = delegate(component, graph);
      if (!raw) return null;
      const items = Array.isArray(raw) ? raw : [raw];
      return items.map((r: any) => createValidationIssue({
        ruleId: String(r.ruleId || 'openhw-gps-connectivity'),
        severity: r.severity || 'warn',
        message: String(r.message || ''),
        compIds: r.compIds || [component.id],
        remediation: r.remediation,
        autoFix: r.autoFix,
      }));
    },
  }],
};
