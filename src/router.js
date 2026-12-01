'use strict';
/**
 * Gearbox Router — Harness-level model+LoE selection
 * Reads ROUTER_SPEC.md v1 matrix + $450 headroom ($360/405/427.5)
 */
const MATRIX = {
  pm_triage: { model: 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017', provider: 'enmaas-chat', loe: 'low', reason: 'DeepSeek:low — 0.78 conf, $0.0001' },
  ops_summary: { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low', reason: 'GLM-5-3:low — 0.81 conf' },
  sec_check: { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low', reason: 'GLM:low most reliable for secrets' }
};
const ESCALATION = { model: 'gpt-6.1-sol', provider: 'enmaas-responses', loe: 'medium', reason: 'complexity>=4 escalated' };

function routeTask(taskClass, complexity, headroomPct) {
  const base = MATRIX[taskClass] || MATRIX.pm_triage;
  if (complexity >= 4 && headroomPct > 10) {
    return { ...ESCALATION, reason: `${base.reason} -> escalated (complexity ${complexity}, headroom ${headroomPct}%)` };
  }
  return { ...base };
}
module.exports = { routeTask };
