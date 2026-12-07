'use strict';
/**
 * Corrective re-run for plm-t2-compliance baseline only.
 * The first baseline call hit max_tokens=3000 with 2896 thinking tokens and
 * returned a 275-char truncated memo. Re-run with 8000 and re-grade blind
 * against the already-saved routed answer. Appends superseding ledger lines;
 * never edits or deletes the original records.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { callChat, callAnthropic, costUsd, extractJson } = require('./lib_model.js');

const LEDGER = path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');
const TASKS = JSON.parse(fs.readFileSync(path.join(__dirname, 'tasks.json'), 'utf8')).tasks;
const task = TASKS.find((t) => t.id === 'plm-t2-compliance');
const RESULTS_PATH = path.join(__dirname, 'results.json');
const OUT = path.join(__dirname, 'out');
const BASELINE = { model: 'claude-sonnet-5-5', provider: 'enmaas-anthropic', loe: 'medium' };
const GRADER = { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low' };

const append = (line) => fs.appendFileSync(LEDGER, JSON.stringify(line) + '\n');
const routedText = fs.readFileSync(path.join(OUT, 'plm-t2-compliance.routed.md'), 'utf8');
fs.copyFileSync(path.join(OUT, 'plm-t2-compliance.baseline.md'), path.join(OUT, 'plm-t2-compliance.baseline.truncated.md'));

function gradePrompt(a, b) {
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

function norm(side) {
  const s = side.scores || {};
  const vals = Object.keys(s).sort().map((k) => Math.max(0, Math.min(2, Number(s[k]) || 0)));
  return { scores: s, total: vals.reduce((x, y) => x + y, 0), notes: side.notes || '' };
}

(async () => {
  console.log('re-running t2 baseline with maxTokens=8000');
  const b = await callAnthropic({ model: BASELINE.model, loe: BASELINE.loe, system: task.system, user: task.user, maxTokens: 8000 });
  const bCost = costUsd(BASELINE.model, BASELINE.provider, b.usage);
  fs.writeFileSync(path.join(OUT, 'plm-t2-compliance.baseline.md'), b.text || '');
  console.log('baseline chars', (b.text || '').length, 'usage', JSON.stringify(b.usage));

  append({
    ts: new Date().toISOString(),
    task_id: `plm-t2-compliance__baseline__retry__${Date.now()}`,
    pair_id: 'plm-t2-compliance',
    variant: 'baseline',
    retry_of_truncated: true,
    task_class: task.task_class,
    task: task.title,
    model: BASELINE.model,
    provider: BASELINE.provider,
    loe: BASELINE.loe,
    reason: 'corrective baseline re-run: first call hit max_tokens=3000 (2896 thinking tokens) and truncated at 275 chars',
    skills_checked: [],
    skills_used: [],
    routing_latency_ms: 0,
    cost_usd: bCost,
    latency_ms: b.latency_ms,
    usage: b.usage,
    finish_reason: b.stop_reason || null,
    ok: !!(b.text && b.text.trim()),
    error: null
  });

  const flip = [...task.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 2 === 0;
  const text1 = flip ? routedText : b.text;
  const text2 = flip ? b.text : routedText;
  const r = await callChat({ model: GRADER.model, loe: GRADER.loe, system: 'You are a strict, consistent technical grader. Output valid JSON only.', user: gradePrompt(text1, text2), maxTokens: 900 });
  const j = extractJson(r.text);
  if (!j || !j.response_1 || !j.response_2) throw new Error('grader unparseable: ' + r.text.slice(0, 400));
  const g1 = norm(j.response_1), g2 = norm(j.response_2);
  const routedScore = flip ? g1 : g2;
  const baselineScore = flip ? g2 : g1;

  append({
    ts: new Date().toISOString(),
    milestone: 'M3.3',
    event: 'eval_result_correction',
    supersedes_pair_id: 'plm-t2-compliance',
    correction_reason: 'baseline truncated at max_tokens=3000; re-ran baseline with 8000 and re-graded',
    pair_id: 'plm-t2-compliance',
    task: task.title,
    task_class: task.task_class,
    routed_model: 'rits/zai-org/glm-5-3',
    routed_loe: 'low',
    baseline_model: BASELINE.model,
    routed_cost_usd: 0.0051252,
    baseline_cost_usd: bCost,
    cost_ratio: +(0.0051252 / bCost).toFixed(4),
    routed_latency_ms: 18428,
    baseline_latency_ms: b.latency_ms,
    latency_ratio: +(18428 / b.latency_ms).toFixed(3),
    routed_quality: routedScore.total,
    baseline_quality: baselineScore.total,
    quality_delta: routedScore.total - baselineScore.total,
    quality_max: 10,
    routed_at_or_above: routedScore.total >= baselineScore.total,
    grader: { model: GRADER.model, loe: GRADER.loe, cost_usd: costUsd(GRADER.model, GRADER.provider, r.usage), latency_ms: r.latency_ms }
  });

  const d = JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf8'));
  const row = d.results.find((x) => x.task_id === 'plm-t2-compliance');
  row.correction = {
    note: 'original baseline truncated at max_tokens=3000 (2896 thinking tokens, 275 chars); re-ran with 8000 and re-graded',
    original_baseline_score: row.baseline.score,
    original_baseline_chars: row.baseline.chars,
    original_baseline_cost_usd: row.baseline.cost_usd
  };
  row.baseline = {
    model: BASELINE.model,
    loe: BASELINE.loe,
    cost_usd: bCost,
    latency_ms: b.latency_ms,
    usage: b.usage,
    score: baselineScore.total,
    scores: baselineScore.scores,
    grader_notes: baselineScore.notes,
    chars: (b.text || '').length
  };
  row.routed.score = routedScore.total;
  row.routed.scores = routedScore.scores;
  row.routed.grader_notes = routedScore.notes;
  row.cost_ratio = +(row.routed.cost_usd / bCost).toFixed(4);
  row.latency_ratio = +(row.routed.latency_ms / b.latency_ms).toFixed(3);
  row.quality_delta = routedScore.total - baselineScore.total;
  row.routed_at_or_above = routedScore.total >= baselineScore.total;
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(d, null, 2));
  console.log('regraded: routed', routedScore.total, 'baseline', baselineScore.total, 'cost ratio', row.cost_ratio);
})().catch((e) => { console.error('RETRY FAILED:', e); process.exit(1); });
