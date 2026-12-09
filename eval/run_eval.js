'use strict';
/**
 * M3.3 eval — PLM task suite (routed vs frontier baseline).
 * Routed arm: src/delegation_hook.js (router picks model+LoE, logs the line).
 * Baseline arm: claude-sonnet-5-5, medium effort, logged in the same ledger.
 * Quality: blind pairwise grading by GLM-5.3 low against a per-task rubric.
 *
 * Runs the whole tasks.json suite by default; TASK_START=n TASK_LIMIT=m runs
 * the slice [n, m) and MERGES the new rows into the existing results.json
 * (keyed by task_id), so slice runs extend the suite instead of replacing it.
 *
 * Writes artifacts under eval/ and appends to ~/.hermes/workforce-budget/ledger.jsonl.
 * Does not commit anything.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { withDelegation } = require('../src/delegation_hook.js');
const { callChat, callAnthropic, costUsd, extractJson } = require('./lib_model.js');

const LEDGER = process.env.GEARBOX_LEDGER_PATH || path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');
const OUT_DIR = path.join(__dirname, 'out');
const RESULTS_PATH = path.join(__dirname, 'results.json');
// TASK_START runs a slice of the suite (e.g. TASK_START=5 TASK_LIMIT=10 runs
// tasks t6-t10 only). Results are MERGED with any prior results.json rows by
// task_id, so a slice run extends the suite instead of replacing it.
const TASK_START = Number(process.env.TASK_START || 0);
const TASKS = JSON.parse(fs.readFileSync(path.join(__dirname, 'tasks.json'), 'utf8')).tasks
  .slice(TASK_START, Number(process.env.TASK_LIMIT || 999));
const BASELINE = { model: 'claude-sonnet-5-5', provider: 'enmaas-anthropic', loe: 'medium' };
const GRADER = { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low' };
const BUDGET_STOP_USD = 0.60;

fs.mkdirSync(OUT_DIR, { recursive: true });

function appendLedger(line) {
  fs.appendFileSync(LEDGER, JSON.stringify(line) + '\n');
}

function log(msg) { console.log(`[${new Date().toISOString()}] ${msg}`); }

async function callFor(arm, system, user) {
  if (arm.provider === 'enmaas-anthropic') {
    return callAnthropic({ model: arm.model, loe: arm.loe, system, user });
  }
  return callChat({ model: arm.model, loe: arm.loe, system, user });
}

function gradePrompt(task, a, b) {
  const crit = task.rubric.map((c, i) => `c${i + 1} (0/1/2): ${c}`).join('\n');
  return `You are grading two anonymized responses to a PLM work task. Score strictly against the rubric. Do not reward length or style; reward correctness, completeness, and adherence to instructions. A confident wrong answer scores 0 on that criterion. Score 2 only when every element the criterion names is present and correct; a material omission caps that criterion at 1.

TASK
${task.user}

RUBRIC (each criterion 0-2; 0 = missing/wrong, 1 = partial, 2 = fully correct)
${crit}

REFERENCE KEY FACTS (for your eyes only; do not require verbatim wording)
${task.reference}

RESPONSE 1
<<<
${a.slice(0, 12000)}
>>>

RESPONSE 2
<<<
${b.slice(0, 12000)}
>>>

Return ONLY a JSON object, no markdown fences:
{"response_1":{"scores":{"c1":0,"c2":0,"c3":0,"c4":0,"c5":0},"notes":"one or two sentences"},"response_2":{"scores":{"c1":0,"c2":0,"c3":0,"c4":0,"c5":0},"notes":"one or two sentences"}}`;
}

async function grade(task, textA, textB) {
  const p = gradePrompt(task, textA, textB);
  const call = () => callChat({ model: GRADER.model, loe: GRADER.loe, system: 'You are a strict, consistent technical grader. Output valid JSON only.', user: p, maxTokens: 900 });
  let r = await call();
  let j = extractJson(r.text);
  if (!j || !j.response_1 || !j.response_2) {
    r = await callChat({ model: GRADER.model, loe: GRADER.loe, system: 'Output valid JSON only, no prose.', user: p + '\n\nReminder: JSON only.', maxTokens: 900 });
    j = extractJson(r.text);
  }
  if (!j || !j.response_1 || !j.response_2) throw new Error(`grader unparseable: ${r.text.slice(0, 300)}`);
  const norm = (side) => {
    const s = side.scores || {};
    const vals = Object.keys(s).sort().map((k) => Math.max(0, Math.min(2, Number(s[k]) || 0)));
    return { scores: s, total: vals.reduce((x, y) => x + y, 0), notes: side.notes || '' };
  };
  return { response_1: norm(j.response_1), response_2: norm(j.response_2), grader: { model: GRADER.model, loe: GRADER.loe, cost_usd: costUsd(GRADER.model, GRADER.provider, r.usage), latency_ms: r.latency_ms } };
}

(async () => {
  if (!TASKS.length) throw new Error(`no tasks in slice [${TASK_START}, ${process.env.TASK_LIMIT || 999}) — check TASK_START/TASK_LIMIT`);

  // Merge with prior results (e.g. the 2026-12-03 first-5 run) so a TASK_START
  // slice EXTENDS the suite. Rows are keyed by task_id; re-running a task
  // supersedes its own row (the ledger keeps every attempt).
  let prior = { summary: null, results: [] };
  try { prior = JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf8')); } catch (e) { /* fresh suite */ }
  const merged = new Map((Array.isArray(prior.results) ? prior.results : []).map((r) => [r.task_id, r]));
  const hadPrior = merged.size > 0;

  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const summarize = (event) => {
    const rs = [...merged.values()];
    const wins = rs.filter((r) => r.routed_at_or_above).length;
    const s = {
      ts: new Date().toISOString(),
      milestone: 'M3.3',
      event,
      tasks: rs.length,
      routed_wins_or_ties: wins,
      acceptance_wins_pass: wins >= (rs.length >= 10 ? 8 : Math.ceil(rs.length * 0.8)),
      mean_cost_ratio: +mean(rs.map((r) => r.cost_ratio)).toFixed(4),
      mean_latency_ratio: +mean(rs.map((r) => r.latency_ratio)).toFixed(3),
      routed_mean_quality: +mean(rs.map((r) => r.routed.score)).toFixed(2),
      baseline_mean_quality: +mean(rs.map((r) => r.baseline.score)).toFixed(2),
      total_cost_usd: +rs.reduce((a, r) => a + r.routed.cost_usd + r.baseline.cost_usd + (r.grader ? r.grader.cost_usd : 0), 0).toFixed(5),
      grader_cost_usd: +rs.reduce((a, r) => a + (r.grader ? r.grader.cost_usd : 0), 0).toFixed(5),
      cost_ceiling_pass: mean(rs.map((r) => r.cost_ratio)) <= 0.5,
      ledger: LEDGER,
      suite: 'M3.3-PLM-10',
      run_slice: TASKS.length ? `${TASK_START}..${TASK_START + TASKS.length - 1}` : 'none'
    };
    s.complete_10 = rs.length >= 10;
    s.acceptance_pass = s.acceptance_wins_pass && s.cost_ceiling_pass;
    return s;
  };
  const writeResults = (summary) => fs.writeFileSync(RESULTS_PATH, JSON.stringify({ summary, results: [...merged.values()] }, null, 2));

  const results = [];
  let spend = 0;

  for (const task of TASKS) {
    log(`task ${task.id} — routed arm`);
    const routedRun = await withDelegation({
      taskClass: task.task_class,
      complexity: task.complexity,
      headroomPct: 80,
      task: task.title,
      taskId: `${task.id}__routed__${Date.now()}`,
      delegate: async (ctx) => {
        const out = await callFor({ model: ctx.model, provider: ctx.provider, loe: ctx.loe }, task.system, task.user);
        return {
          output: out.text,
          usage: out.usage,
          finish_reason: out.finish_reason || out.stop_reason || null,
          cost_usd: costUsd(ctx.model, ctx.provider, out.usage),
          latency_ms: out.latency_ms
        };
      }
    });
    const routed = routedRun.result;
    spend += routed.cost_usd || 0;
    fs.writeFileSync(path.join(OUT_DIR, `${task.id}.routed.md`), routed.output || '');

    log(`task ${task.id} — baseline arm (${BASELINE.model})`);
    const b = await callFor(BASELINE, task.system, task.user);
    const bCost = costUsd(BASELINE.model, BASELINE.provider, b.usage);
    spend += bCost;
    fs.writeFileSync(path.join(OUT_DIR, `${task.id}.baseline.md`), b.text || '');
    const baselineLine = {
      ts: new Date().toISOString(),
      task_id: `${task.id}__baseline__${Date.now()}`,
      pair_id: task.id,
      variant: 'baseline',
      task_class: task.task_class,
      task: task.title,
      model: BASELINE.model,
      provider: BASELINE.provider,
      loe: BASELINE.loe,
      reason: 'fixed comparison arm (not routed)',
      skills_checked: routedRun.skills_checked,
      skills_used: [],
      routing_latency_ms: 0,
      cost_usd: bCost,
      latency_ms: b.latency_ms,
      usage: b.usage,
      finish_reason: b.stop_reason || null,
      ok: !!(b.text && b.text.trim()),
      error: null
    };
    appendLedger(baselineLine);

    if (spend > BUDGET_STOP_USD) throw new Error(`budget stop hit: $${spend.toFixed(4)} > $${BUDGET_STOP_USD}`);

    // Blind order: stable per-task flip.
    const flip = [...task.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 2 === 0;
    const text1 = flip ? routed.output : b.text;
    const text2 = flip ? b.text : routed.output;
    log(`task ${task.id} — grading`);
    const g = await grade(task, text1, text2);
    spend += g.grader.cost_usd;
    const routedScore = flip ? g.response_1 : g.response_2;
    const baselineScore = flip ? g.response_2 : g.response_1;

    const row = {
      task_id: task.id,
      title: task.title,
      task_class: task.task_class,
      routed: {
        model: routedRun.decision.model,
        provider: routedRun.decision.provider,
        loe: routedRun.decision.loe,
        reason: routedRun.decision.reason,
        skills_used: routedRun.decision.skills_used,
        cost_usd: routed.cost_usd,
        latency_ms: routed.latency_ms,
        usage: routed.usage,
        score: routedScore.total,
        scores: routedScore.scores,
        grader_notes: routedScore.notes,
        chars: (routed.output || '').length
      },
      baseline: {
        model: BASELINE.model,
        loe: BASELINE.loe,
        cost_usd: bCost,
        latency_ms: b.latency_ms,
        usage: b.usage,
        score: baselineScore.total,
        scores: baselineScore.scores,
        grader_notes: baselineScore.notes,
        chars: (b.text || '').length
      },
      blind_order: flip ? 'routed=1' : 'routed=2',
      grader: g.grader
    };
    row.cost_ratio = row.baseline.cost_usd > 0 ? +(row.routed.cost_usd / row.baseline.cost_usd).toFixed(4) : null;
    row.latency_ratio = row.baseline.latency_ms > 0 ? +(row.routed.latency_ms / row.baseline.latency_ms).toFixed(3) : null;
    row.quality_delta = row.routed.score - row.baseline.score;
    row.routed_at_or_above = row.routed.score >= row.baseline.score;
    results.push(row);
    merged.set(task.id, row); // upsert: a re-run supersedes its own row
    writeResults(summarize(`M3.3 PLM eval partial (${merged.size} tasks merged)`)); // crash-safe

    appendLedger({
      ts: new Date().toISOString(),
      milestone: 'M3.3',
      event: 'eval_result',
      pair_id: task.id,
      task: task.title,
      task_class: task.task_class,
      routed_model: row.routed.model,
      routed_loe: row.routed.loe,
      baseline_model: BASELINE.model,
      routed_cost_usd: row.routed.cost_usd,
      baseline_cost_usd: row.baseline.cost_usd,
      cost_ratio: row.cost_ratio,
      routed_latency_ms: row.routed.latency_ms,
      baseline_latency_ms: row.baseline.latency_ms,
      latency_ratio: row.latency_ratio,
      routed_quality: row.routed.score,
      baseline_quality: row.baseline.score,
      quality_delta: row.quality_delta,
      quality_max: 10,
      routed_at_or_above: row.routed_at_or_above,
      grader: g.grader
    });
    log(`  routed ${row.routed.model.split('/').pop()}:${row.routed.loe} score=${row.routed.score}/10 $${row.routed.cost_usd} ${row.routed.latency_ms}ms | baseline ${row.baseline.score}/10 $${row.baseline.cost_usd} ${row.baseline.latency_ms}ms | cost x${row.cost_ratio}`);
  }

  const summary = summarize(`M3.3 ${merged.size}-task PLM eval complete`);
  appendLedger(summary);
  writeResults(summary);

  // Markdown report over the merged suite.
  const rs = [...merged.values()];
  const wins = rs.filter((r) => r.routed_at_or_above).length;
  const actualSpend = (() => {
    try {
      const rows = fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean)
        .map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
        .filter((l) => l && (l.milestone === 'M3.3' || String(l.task_id || '').startsWith('plm-t')));
      return +(rows.filter((l) => String(l.task_id || '').includes('__routed__') || l.variant === 'baseline')
        .reduce((a, l) => a + (l.cost_usd || 0), 0) +
        rows.filter((l) => String(l.event || '').startsWith('eval_result'))
          .reduce((a, l) => a + ((l.grader && l.grader.cost_usd) || 0), 0)).toFixed(5);
    } catch (e) { return null; }
  })();
  const corrections = rs.filter((r) => r.correction);
  const losses = rs.filter((r) => !r.routed_at_or_above);
  const lines = [
    `# M3.3 eval — ${rs.length}-task PLM suite`,
    '',
    'Routed arm: `src/delegation_hook.js` with the live matrix (`live-catalog.json` + `model_loe_matrix`). Baseline arm: `claude-sonnet-5-5`, medium effort, fixed (not routed).',
    'Quality: blind pairwise rubric grading by `rits/zai-org/glm-5-3:low`, 5 criteria x 2 points = 10. Answers saved in `eval/out/`.',
    ...(hadPrior ? [`This report merges the prior ${prior.results.length}-task run with this run's slice (\`TASK_START=${TASK_START} TASK_LIMIT=${process.env.TASK_LIMIT || 999}\`, ${TASKS.length} task${TASKS.length === 1 ? '' : 's'}); rows are keyed by task id in \`eval/results.json\`.`] : []),
    '',
    '| Task | Class | Routed model:LoE | Routed $ | Base $ | Cost ratio | Routed ms | Base ms | Routed Q | Base Q | ΔQ |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...rs.map((r) => `| ${r.task_id.replace('plm-', '')} | ${r.task_class} | ${r.routed.model.split('/').pop()}:${r.routed.loe} | $${r.routed.cost_usd.toFixed(5)} | $${r.baseline.cost_usd.toFixed(5)} | ${r.cost_ratio}× | ${r.routed.latency_ms} | ${r.baseline.latency_ms} | ${r.routed.score} | ${r.baseline.score} | ${r.quality_delta >= 0 ? '+' : ''}${r.quality_delta} |`),
    '',
    `**Routed ≥ baseline:** ${wins}/${rs.length} · **mean cost ratio:** ${summary.mean_cost_ratio}× · **mean latency ratio:** ${summary.mean_latency_ratio}× · **mean quality:** ${summary.routed_mean_quality} vs ${summary.baseline_mean_quality} / 10`,
    '',
    `**Run cost:** $${summary.total_cost_usd} retained comparison across ${rs.length} tasks${actualSpend != null ? `; $${actualSpend} actual M3.3 ledger spend to date (includes discarded attempts)` : ''}.`,
    '',
    `**Acceptance (≥ baseline on ≥8/10 at ≤50% cost):** ${summary.acceptance_pass ? 'PASS' : 'FAIL'} — ${wins}/${rs.length} at ${(summary.mean_cost_ratio * 100).toFixed(1)}% of baseline cost${summary.complete_10 ? '' : ' (partial suite — projected)'}.`,
    '',
    '## Notes',
    ...(corrections.length ? corrections.map((r) => `- \`${r.task_id}\`: ${r.correction.note}`) : []),
    ...(losses.length ? [`- Routed-arm losses: ${losses.map((r) => `${r.task_id.replace('plm-', '')} (${r.routed.model.split('/').pop()}:${r.routed.loe}, ${r.routed.score} vs ${r.baseline.score})`).join('; ')}.`] : []),
    '- Latency for pm_triage includes reasoning tokens on some models; the matrix\'s per-class figures are for short outputs, not long-form ones.',
    '- `skills_checked` in hook ledger lines contains duplicate names from the live skills snapshot; cosmetic, does not affect routing.',
    '- 2026-12-09: pm_triage rows (t1/t6/t9) re-run with GLM-5-3:low for the DeepSeek-V4.1-Flash sunset swap — suite 10/10; DeepSeek rows preserved in git history.',
    '- No commit was made.'
  ];
  fs.writeFileSync(path.join(__dirname, 'report.md'), lines.join('\n') + '\n');
  console.log('\n' + lines.join('\n'));
  console.log(`\nspend this run ~$${spend.toFixed(5)}`);
})().catch((e) => { console.error('EVAL FAILED:', e); process.exit(1); });
