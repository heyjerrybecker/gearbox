'use strict';

/**
 * Gaia Pattern Relevance Service — P(pattern | task).
 *
 * Estimates the probability that each Gaia library pattern is relevant to a
 * given task, using a simple heuristic: keyword overlap + task complexity,
 * then maps the scoring work to the Router Spec v1.1 matrix
 * (GLM:low throughout; pm_triage/ops_summary via the live ../router.js) via
 * the live ../router.js.
 *
 * A calibrated d1-2B path is stubbed for later (see scorePatternsCalibrated).
 */

const { routeTask } = require('./router');

// Heuristic weights: keyword overlap dominates, complexity is a small prior.
const W_KEYWORD = 0.75;
const W_COMPLEXITY = 0.25;

/** Lowercase token stream for matching. */
function tokenize(text) {
  return String(text || '').toLowerCase().match(/[a-z0-9_.-]+/g) || [];
}

/** Rough task complexity 1-5 from token volume (feeds router escalation). */
function taskComplexity(taskText) {
  return Math.min(5, Math.max(1, Math.ceil(tokenize(taskText).length / 40)));
}

/**
 * Score every pattern in `patternLibrary` against `taskText`.
 *
 * @param {string} taskText - free-form task description
 * @param {Array<object>} patternLibrary - Gaia patterns, each with at least
 *   `id` (or `patternId`), and optionally `name`, `description`, `keywords`
 * @returns {Array<{patternId: string, pRelevant: number, reason: string}>}
 *   sorted by pRelevant descending; one entry per library pattern
 */
function scorePatterns(taskText, patternLibrary) {
  const taskTokens = new Set(tokenize(taskText));
  const complexity = taskComplexity(taskText);

  return (patternLibrary || []).map((pattern) => {
    const id = pattern.id || pattern.patternId || 'unknown';
    const patternText = [
      id,
      pattern.name,
      pattern.description,
      (pattern.keywords || []).join(' '),
    ].join(' ');

    const patternTokens = tokenize(patternText);
    const hits = patternTokens.filter((token) => taskTokens.has(token)).length;
    // Length-normalized overlap (sqrt dampens long descriptions).
    const overlap = patternTokens.length ? hits / Math.sqrt(patternTokens.length) : 0;

    const pRelevant = Math.min(
      1,
      Math.max(0, W_KEYWORD * Math.min(1, overlap) + W_COMPLEXITY * (complexity / 5))
    );

    // Route via Router Spec v1.1: clear keyword hits -> high-volume triage
    // class; diffuse/low overlap -> nuance class. Both resolve to GLM:low
    // (DeepSeek removed 2026-12-09).
    const taskClass = hits > 0 ? 'pm_triage' : 'ops_summary';
    const route = routeTask(taskClass, complexity, 100); // headroom assumed open
    const routeLabel = `${route.model.split('/').pop()}:${route.loe}`;

    return {
      patternId: id,
      pRelevant: Number(pRelevant.toFixed(3)),
      reason: `${hits} keyword hit(s), complexity ${complexity} -> ${routeLabel} (${route.reason})`,
    };
  }).sort((a, b) => b.pRelevant - a.pRelevant);
}

/**
 * d1-2B calibrated path — STUB.
 *
 * Will replace the heuristic with probabilities calibrated on the d1-2B
 * bench once calibration data lands. Do not wire into callers yet.
 * @throws {Error} code 'NOT_IMPLEMENTED'
 */
function scorePatternsCalibrated() {
  const err = new Error('d1-2B calibrated path not implemented yet');
  err.code = 'NOT_IMPLEMENTED';
  throw err;
}

module.exports = { scorePatterns, scorePatternsCalibrated };
