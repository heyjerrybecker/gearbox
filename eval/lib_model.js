'use strict';
/** Shared model-call + cost helpers for the M3.3 eval (not part of the shipped router). */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE = 'https://api.enmaas.devshift.net/v1';
const CATALOG = path.join(process.env.HOME, '.hermes', 'workforce-budget', 'live-catalog.json');

let _key = null;
function apiKey() {
  if (_key) return _key;
  _key = execSync('/usr/bin/security find-generic-password -s enmaas-api-key -w', { encoding: 'utf8' }).trim();
  return _key;
}

let _catalog = null;
function catalog() {
  if (!_catalog) _catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
  return _catalog;
}

function priceFor(model, provider) {
  const m = catalog().models[model];
  if (m && m.price_usd_per_mtok && m.price_usd_per_mtok.in != null) {
    return { in: m.price_usd_per_mtok.in, out: m.price_usd_per_mtok.out };
  }
  if (provider === 'enmaas-anthropic') return { in: 2.0, out: 10.0 };
  return { in: 0, out: 0 };
}

function costUsd(model, provider, usage) {
  const p = priceFor(model, provider);
  let inTok = 0, outTok = 0;
  if (usage) {
    inTok = usage.input_tokens != null ? usage.input_tokens : (usage.prompt_tokens || 0);
    outTok = usage.output_tokens != null ? usage.output_tokens : (usage.completion_tokens || 0);
    // Anthropic cache reads bill at 10% of input.
    if (usage.cache_read_input_tokens) {
      inTok = Math.max(0, inTok - usage.cache_read_input_tokens);
      const c = usage.cache_read_input_tokens * p.in * 0.1 / 1e6;
      return +(inTok * p.in / 1e6 + outTok * p.out / 1e6 + c).toFixed(8);
    }
  }
  return +(inTok * p.in / 1e6 + outTok * p.out / 1e6).toFixed(8);
}

async function post(url, headers, body, timeoutMs = 240000) {
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await res.text();
  return { status: res.status, text };
}

/** Call a chat-wire model. Returns {text, usage, latency_ms, status, finish_reason}. */
async function callChat({ model, loe, system, user, maxTokens = 8000 }) {
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    max_tokens: maxTokens,
    temperature: 0.2
  };
  if (loe) body.reasoning_effort = loe;
  const t0 = Date.now();
  let r = await post(BASE + '/chat/completions',
    { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' }, body);
  if (r.status === 400 && /reasoning_effort|unknown|unexpected/i.test(r.text) && body.reasoning_effort) {
    delete body.reasoning_effort;
    r = await post(BASE + '/chat/completions',
      { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' }, body);
  }
  const latency = Date.now() - t0;
  if (r.status !== 200) throw new Error(`chat ${r.status}: ${r.text.slice(0, 300)}`);
  const j = JSON.parse(r.text);
  const ch = j.choices && j.choices[0];
  return {
    text: (ch && ch.message && ch.message.content) || '',
    usage: j.usage || null,
    latency_ms: latency,
    status: r.status,
    finish_reason: ch ? ch.finish_reason : null,
    raw_model: j.model
  };
}

/** Call the Anthropic-wire (baseline) model. */
async function callAnthropic({ model, loe, system, user, maxTokens = 8000 }) {
  const make = (withLoe) => {
    const b = {
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }]
    };
    if (withLoe && loe) b.reasoning_effort = loe;
    return b;
  };
  let body = make(true);
  const t0 = Date.now();
  let r = await post(BASE + '/messages',
    { 'x-api-key': apiKey(), 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }, body);
  if (r.status === 400 && body.reasoning_effort) {
    body = make(false);
    r = await post(BASE + '/messages',
      { 'x-api-key': apiKey(), 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }, body);
  }
  const latency = Date.now() - t0;
  if (r.status !== 200) throw new Error(`anthropic ${r.status}: ${r.text.slice(0, 300)}`);
  const j = JSON.parse(r.text);
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  return { text, usage: j.usage || null, latency_ms: latency, status: r.status, stop_reason: j.stop_reason, raw_model: j.model };
}

function extractJson(text) {
  if (!text) return null;
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (e) { return null; }
}

module.exports = { apiKey, catalog, priceFor, costUsd, callChat, callAnthropic, extractJson };
