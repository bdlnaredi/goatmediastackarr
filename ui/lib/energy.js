'use strict';
// Electricity: what the server costs a month. Each minute the server is counted as busy (playing, downloading,
// making files smaller) or idle; time it was not running in its sleep hours counts as asleep. Watts for each state
// and the price of a unit (kWh) come from the settings.

const DEF = { on: false, busyW: 90, idleW: 45, sleepW: 3, rate: 8, currency: '₹' };
function clean(b = {}) {
  const n = (v, d, max) => { const x = +v; return Number.isFinite(x) && x >= 0 ? Math.min(max, x) : d; };
  return { on: !!b.on, busyW: n(b.busyW, DEF.busyW, 2000), idleW: n(b.idleW, DEF.idleW, 2000), sleepW: n(b.sleepW, DEF.sleepW, 500), rate: n(b.rate, DEF.rate, 1000),
    currency: String(b.currency || DEF.currency).slice(0, 4) };
}
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** Adds [ms] of time in [state] ('busy', 'idle', 'sleep' or 'off') to the month's minutes. */
function add(store, state, ms, d = new Date()) {
  const k = monthKey(d), m = store[k] || (store[k] = { busy: 0, idle: 0, sleep: 0, off: 0 });
  m[state] = (m[state] || 0) + ms / 60000;
  return m;
}
const r2 = v => Math.round(v * 100) / 100;
/** The month's units (kWh) and cost; and what the sleep hours saved (asleep instead of idle). */
function estimate(m, c) {
  const x = clean(c), h = k => (m && m[k] || 0) / 60;
  const kwh = (h('busy') * x.busyW + h('idle') * x.idleW + h('sleep') * x.sleepW) / 1000, saved = h('sleep') * Math.max(0, x.idleW - x.sleepW) / 1000;
  return { hours: { busy: Math.round(h('busy')), idle: Math.round(h('idle')), sleep: Math.round(h('sleep')), off: Math.round(h('off')) },
    kwh: r2(kwh), cost: r2(kwh * x.rate), savedKwh: r2(saved), savedCost: r2(saved * x.rate), currency: x.currency };
}
/** The same for a whole month from what was counted so far (by the share of the month gone). */
function project(m, c, d = new Date()) {
  const e = estimate(m, c), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), part = Math.max(1 / 24, (d.getDate() - 1 + d.getHours() / 24) / days);
  return { ...e, monthKwh: r2(e.kwh / part), monthCost: r2(e.cost / part) };
}

module.exports = { DEF, clean, add, estimate, project, monthKey };
