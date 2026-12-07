'use strict';
/** Recompute the M3.3 report from the corrected results.json and append a superseding summary line. */
const fs = require('fs');
const path = require('path');
const os = require('os');

const RESULTS_PATH = path.join(__dirname, 'results.json');
const LEDGER = path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');
const d = JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf8'));
const rs = d.results;

// Actual spend for this suite = every ledger record we wrote (including the
// discarded truncated baseline attempt), not just the retained comparison.
const ledgerRows = fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
  .filter((l) => l && (l.milestone === 'M3.3' || String(l.task_id || '').startsWith('plm-t')));
const actualSpend = +(
  ledgerRows.filter((l) => String(l.task_id || '').includes('__routed__') || l.variant === 'baseline')
    .reduce((a, l) => a + (l.cost_usd || 0), 0) +
  ledgerRows.filter((l) => String(l.event || '').startsWith('eval_result'))
    .reduce((a, l) => a + ((l.grader && l.grader.cost_usd) || 0), 0)
).toFixed(5);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const wins = rs.filter((r) => r.routed_at_or_above).length;

const summary = {
  ts: new Date().toISOString(),
  milestone: 'M3.3',
  event: `M3.3 ${rs.length}-task PLM eval recomputed (aggregate.js)`,
  supersedes: 'earlier summary line for this suite (t2 baseline was truncated at max_tokens=3000)',
  tasks: rs.length,
  routed_wins_or_ties: wins,
  acceptance_wins_pass: wins >= (rs.length >= 10 ? 8 : Math.ceil(rs.length * 0.8)),
  mean_cost_ratio: +mean(rs.map((r) => r.cost_ratio)).toFixed(4),
  mean_latency_ratio: +mean(rs.map((r) => r.latency_ratio)).toFixed(3),
  routed_mean_quality: +mean(rs.map((r) => r.routed.score)).toFixed(2),
  baseline_mean_quality: +mean(rs.map((r) => r.baseline.score)).toFixed(2),
  total_cost_usd: +rs.reduce((a, r) => a + r.routed.cost_usd + r.baseline.cost_usd + (r.grader ? r.grader.cost_usd : 0), 0).toFixed(5),
  grader_cost_usd: +ledgerRows.filter((l) => String(l.event || '').startsWith('eval_result'))
    .reduce((a, l) => a + ((l.grader && l.grader.cost_usd) || 0), 0).toFixed(5),
  cost_ceiling_pass: mean(rs.map((r) => r.cost_ratio)) <= 0.5,
  ledger: LEDGER,
  actual_spend_usd: actualSpend,
  suite: (d.summary && d.summary.suite) || 'M3.3-PLM-10',
  corrections: rs.filter((r) => r.correction).map((r) => ({ task: r.task_id, ...r.correction }))
};
summary.acceptance_pass = summary.acceptance_wins_pass && summary.cost_ceiling_pass;
d.summary = summary;
fs.writeFileSync(RESULTS_PATH, JSON.stringify(d, null, 2));
if (process.env.APPEND_LEDGER === '1') fs.appendFileSync(LEDGER, JSON.stringify(summary) + '\n');

const lines = [
  `# M3.3 eval — ${rs.length}-task PLM suite (recomputed)`,
  '',
  'Routed arm: `src/delegation_hook.js` with the live matrix (`live-catalog.json` + `model_loe_matrix`). Baseline arm: `claude-sonnet-5-5`, medium effort, fixed (not routed).',
  'Quality: blind pairwise rubric grading by `rits/zai-org/glm-5-3:low`, 5 criteria x 2 points = 10. Answers saved in `eval/out/`.',
  '',
  '| Task | Class | Routed model:LoE | Routed $ | Baseline $ | Cost ratio | Routed ms | Base ms | Routed Q | Base Q | ΔQ |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rs.map((r) => `| ${r.task_id.replace('plm-', '')} | ${r.task_class} | ${r.routed.model.split('/').pop()}:${r.routed.loe} | $${r.routed.cost_usd.toFixed(5)} | $${r.baseline.cost_usd.toFixed(5)} | ${r.cost_ratio}× | ${r.routed.latency_ms} | ${r.baseline.latency_ms} | ${r.routed.score} | ${r.baseline.score} | ${r.quality_delta >= 0 ? '+' : ''}${r.quality_delta} |`),
  '',
  `**Routed ≥ baseline:** ${wins}/${rs.length} · **mean cost ratio:** ${summary.mean_cost_ratio}× · **mean latency ratio:** ${summary.mean_latency_ratio}× · **mean quality:** ${summary.routed_mean_quality} vs ${summary.baseline_mean_quality} / 10`,
  '',
  `**Run cost:** $${summary.total_cost_usd} for the retained ${rs.length}-task comparison; $${actualSpend} actual spend including the discarded truncated baseline attempt.`,
  '',
  `**Acceptance (≥ baseline on ≥8/10 at ≤50% cost):** ${summary.acceptance_pass ? 'PASS' : 'FAIL'} — ${wins}/${rs.length} at ${(summary.mean_cost_ratio * 100).toFixed(1)}% of baseline cost${rs.length >= 10 ? '' : ' (partial suite — projected)'}.`,
  '',
  '## Notes',
  '- `plm-t2-compliance` baseline was initially truncated at a 3000-token cap (2896 thinking tokens); it was re-run with an 8000 cap and re-graded. The corrected row is shown; the original truncated record is preserved in the ledger and in `out/plm-t2-compliance.baseline.truncated.md`.',
  '- Latency for DeepSeek includes reasoning tokens; the matrix\'s 1.5s figure is for short triage outputs, not long-form ones.',
  '- `skills_checked` in hook ledger lines contains duplicate names from the live skills snapshot; cosmetic, does not affect routing.',
  '- No commit was made.'
];
fs.writeFileSync(path.join(__dirname, 'report.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
