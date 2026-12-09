'use strict';

/**
 * Tribble Bot Factory — auto bot creation per C-Suite domain.
 *
 * Tribbles multiply; this factory doesn't. Reuse before create: an idle bot
 * already in the pool is always handed back before a new one is spawned.
 *
 * Model routing is pinned to Router Spec v1.1 (../ROUTER_SPEC.md, updated
 * 2026-12-09 for the DeepSeek sunset): ephemeral high-volume sub-agents run
 * `rits/zai-org/glm-5-3` via `enmaas-chat` at LoE `low`.
 */

const ROUTER_SPEC_VERSION = 'v1.1';

// Catalog entry: "GLM-5-3 ... — high-volume subs" (DeepSeek-V4.1-Flash
// removed 2026-12-09 ahead of the EnMaaS sunset; GLM verified on the M3.3
// fixtures, 10/10 suite).
const HIGH_VOLUME_MODEL = Object.freeze({
  provider: 'enmaas-chat',
  model: 'rits/zai-org/glm-5-3',
  loe: 'low',
  reason: 'high-volume sub-agent (Router Spec v1.1 catalog)',
});

// C-Suite domains, mapped to their Router Spec task classes
// (workforce-budget/modes.json -> model_loe_matrix).
const SUPPORTED_DOMAINS = Object.freeze(['product', 'security', 'ops']);

const DOMAIN_TASK_CLASS = Object.freeze({
  product: 'pm_triage',
  security: 'sec_check',
  ops: 'ops_summary',
});

// Stub pool — swap for a real registry (Redis/etcd/MLflow-tagged) when
// Gearbox wires up live sub-agents. Bots are per-domain: a pooled bot is
// only reusable for the domain it was created for.
const botPool = [];

let botSequence = 0;

function nowIso() {
  return new Date().toISOString();
}

function createBot(domain, task) {
  botSequence += 1;
  const bot = {
    id: `tribble-${domain}-${String(botSequence).padStart(3, '0')}`,
    domain,
    taskClass: DOMAIN_TASK_CLASS[domain],
    task: task || null,
    model: { ...HIGH_VOLUME_MODEL },
    ephemeral: true,
    busy: Boolean(task),
    routerSpec: ROUTER_SPEC_VERSION,
    createdAt: nowIso(),
    lastUsedAt: nowIso(),
    reusedCount: 0,
  };
  botPool.push(bot);
  return bot;
}

function findReusableBot(domain) {
  return botPool.find((bot) => bot.domain === domain && !bot.busy) || null;
}

/**
 * Get an idle bot for `domain` from the pool, or create an ephemeral one.
 *
 * Reuse-before-create: an idle pooled bot for the same domain is always
 * preferred. Only when no idle bot exists does the factory spawn a new
 * ephemeral sub-agent config on the GLM-5-3 low route.
 *
 * @param {string} domain - one of 'product' | 'security' | 'ops'
 * @param {string|null} [task] - task description to lease the bot for
 * @returns {object} the leased bot config (busy: true)
 * @throws {Error} code 'UNSUPPORTED_DOMAIN' for any other domain
 */
function getOrCreateBot(domain, task) {
  if (!SUPPORTED_DOMAINS.includes(domain)) {
    const err = new Error(
      `Unsupported domain "${domain}". Supported domains: ${SUPPORTED_DOMAINS.join(', ')}.`
    );
    err.code = 'UNSUPPORTED_DOMAIN';
    throw err;
  }

  // 1) Reuse: idle bot for this domain already pooled.
  const reusable = findReusableBot(domain);
  if (reusable) {
    reusable.busy = true;
    reusable.task = task || null;
    reusable.reusedCount += 1;
    reusable.lastUsedAt = nowIso();
    return reusable;
  }

  // 2) Create: nothing idle for this domain — spawn an ephemeral config.
  return createBot(domain, task);
}

/**
 * Return a leased bot to the pool so the next getOrCreateBot reuses it.
 * Ephemeral by design: the previous task never carries over.
 * @param {string} botId
 * @returns {object|null} the released bot, or null if not found
 */
function releaseBot(botId) {
  const bot = botPool.find((b) => b.id === botId);
  if (!bot) return null;
  bot.busy = false;
  bot.task = null;
  bot.releasedAt = nowIso();
  return bot;
}

/** Snapshot of the pool (defensive copies). */
function listBots() {
  return botPool.map((b) => ({ ...b, model: { ...b.model } }));
}

/** Current pool size — the anti-multiplication metric. */
function poolSize() {
  return botPool.length;
}

module.exports = {
  getOrCreateBot,
  releaseBot,
  listBots,
  poolSize,
  SUPPORTED_DOMAINS,
  HIGH_VOLUME_MODEL,
};
