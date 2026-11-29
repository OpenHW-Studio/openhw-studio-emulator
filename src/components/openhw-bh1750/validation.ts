// Backward-compat shim — validation lives in logic.ts::validate().
import { createValidationIssue } from '../component-schema.js';
import type { ComponentValidationRule } from '../component-schema.js';
import { BH1750Logic } from './logic';

const delegate = BH1750Logic.prototype.validate
  ? (component: any, graph: Map<string, string[]>) =>
      BH1750Logic.prototype.validate!.call(undefined, component, graph)
  : (_component: any, _graph: Map<string, string[]>) => null;

export const validation: { rules: ComponentValidationRule[] } = {
  rules: [{
    id: 'openhw-bh1750-connectivity',
    name: 'BH1750 Light Sensor connectivity',
    severity: 'warn',
    priority: 10,
    description: 'Warn when power or communication pins are floating.',
    check: (component: any, graph: Map<string, string[]>) => {
      const raw = delegate(component, graph);
      if (!raw) return null;
      const items = Array.isArray(raw) ? raw : [raw];
      return items.map((r: any) => createValidationIssue({
        ruleId: String(r.ruleId || 'openhw-bh1750-connectivity'),
        severity: r.severity || 'warn',
        message: String(r.message || ''),
        compIds: r.compIds || [component.id],
        remediation: r.remediation,
        autoFix: r.autoFix,
      }));
    },
  }],
};
