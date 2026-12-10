
const m = require("/Users/jbecker/gearbox/hosts/traces/claude-code/gbt_claude-code_20261210171431_ic33/work/src/ledger_stats.js");
const fixtures = [{"name":"empty","rows":[],"want":{"rows_total":0,"cost_total_usd":0,"rows_unknown_cost":0}},{"name":"numeric","rows":[{"cost_usd":0.1},{"cost_usd":0.2}],"want":{"rows_total":2,"cost_total_usd":0.3,"rows_unknown_cost":0}},{"name":"mixed-unknown-not-zero","rows":[{"cost_usd":0.5},{"cost_usd":null},{},{"cost_usd":"oops"},{"cost_usd":0.25}],"want":{"rows_total":5,"cost_total_usd":0.75,"rows_unknown_cost":3}}];
let out = [];
for (const f of fixtures) {
  let r;
  try { r = m.summarizeLedger(f.rows); } catch (e) { out.push({name: f.name, error: String(e && e.message).slice(0,120)}); continue; }
  out.push({ name: f.name, got: r, want: f.want });
}
const keysBad = (() => { try { return JSON.stringify(Object.keys(m)); } catch (e) { return 'ERR'; } })();
console.log(JSON.stringify({ exports: keysBad, out }));
