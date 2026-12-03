/*
 * PTSPL measurement engine — one engine for app, web and server.
 * An activity is described by its config in the Activity & Formula Master;
 * this file turns an engineer's entry into computed values, quantity,
 * compliance checks and validation issues.
 * Shared byte-for-byte with web and mobile (see scripts/sync-engine.js).
 */
'use strict';
const { evaluate } = require('./expr');

const STATUSES = ['NOT_STARTED', 'WIP', 'COMPLETED', 'EXISTING', 'NOT_FEASIBLE', 'NOT_APPLICABLE'];
const STATUS_LABEL = {
  NOT_STARTED: 'Not Started', WIP: 'WIP', COMPLETED: 'Completed',
  EXISTING: 'Existing', NOT_FEASIBLE: 'Not Feasible', NOT_APPLICABLE: 'Not Applicable',
};
const NON_EXEC = ['EXISTING', 'NOT_FEASIBLE', 'NOT_APPLICABLE'];

const DEFAULT_LIMITS = {
  gradient: 12, hr_dia: 50, hr_h_min: 750, hr_h_max: 900,
  lux_min: 350, lux_max: 400, wc_width: 1500, wc_length: 1500, gps_distance: 100,
};

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
const yn = (v) => (v === true || v === 'yes' || v === 'Yes' || v === 1 ? 1 : 0);

function effectiveStatus(entry) {
  if (entry && entry.applicable === false) return 'NOT_APPLICABLE';
  return (entry && entry.status) || 'NOT_STARTED';
}

function allFields(config) {
  const out = [];
  (config.sections || []).forEach((s) => (s.fields || []).forEach((f) => out.push(f)));
  (config.fields || []).forEach((f) => out.push(f));
  return out;
}

/** Build variables and run all formulas. */
function compute(config, entry, limits) {
  entry = entry || {};
  const values = entry.values || {};
  const lim = Object.assign({}, DEFAULT_LIMITS, limits || {}, config.limits || {});
  const vars = {};
  Object.keys(lim).forEach((k) => { vars['lim_' + k] = Number(lim[k]); });
  vars.planned = Number(entry.plannedQty) || 0;
  vars.is_atm = (entry.workArea || entry.area) === 'ATM' ? 1 : 0;

  const computed = {};
  const rowResults = {};
  for (const f of allFields(config)) {
    const v = values[f.key];
    switch (f.type) {
      case 'number': vars[f.key] = Number(v) || 0; break;
      case 'yesno': vars[f.key] = yn(v); break;
      case 'select':
        (f.options || []).forEach((o) => { vars[f.key + '__' + slug(o)] = v === o ? 1 : 0; });
        break;
      case 'multiselect': {
        let sel = (Array.isArray(v) ? v : v ? [v] : []).filter((o) => (f.options || []).includes(o));
        // value saved before the options changed (e.g. old "Entrance") → treat as the fallback option so earlier entries stay visible
        if (!sel.length && f.fallback && (Array.isArray(v) ? v.length : v)) sel = [f.fallback];
        (f.options || []).forEach((o) => { vars[f.key + '__' + slug(o)] = sel.includes(o) ? 1 : 0; });
        break;
      }
      case 'rows': {
        const rows = Array.isArray(v) ? v : [];
        let total = 0; const counts = {};
        const res = rows.map((row) => {
          const rv = Object.assign({}, vars);
          (f.rowFields || []).forEach((rf) => {
            if (rf.type === 'number') rv[rf.key] = Number(row[rf.key]) || 0;
            else if (rf.type === 'yesno') rv[rf.key] = yn(row[rf.key]);
          });
          const r = f.rowExpr ? evaluate(f.rowExpr, rv) : 0;
          total += r; counts[r] = (counts[r] || 0) + 1;
          (f.rowFields || []).forEach((rf) => {
            if (rf.type === 'number') vars[f.key + '_sum_' + rf.key] = (vars[f.key + '_sum_' + rf.key] || 0) + (Number(row[rf.key]) || 0);
          });
          return r;
        });
        rowResults[f.key] = res;
        vars[f.key + '_total'] = total;
        vars[f.key + '_count'] = rows.length;
        [0, 1, 2, 3].forEach((n) => { vars[f.key + '_n' + n] = counts[n] || 0; });
        computed[f.key + '_total'] = round(total, 2);
        break;
      }
      case 'checklist': {
        const items = Array.isArray(v) ? v : [];
        // every item of the set is part of the set — count what is marked Installed
        const req = (f.items || []).length;
        const inst = items.filter((i) => i && yn(i.installed)).length;
        vars[f.key + '_required'] = req;
        vars[f.key + '_installed'] = inst;
        vars[f.key + '_items'] = (f.items || []).length;
        computed[f.key + '_installed'] = inst;
        computed[f.key + '_missing'] = req - inst;
        break;
      }
      default: break;
    }
  }
  // formulas in declared order (later formulas may use earlier ones)
  for (const f of allFields(config)) {
    if (f.type === 'formula') {
      vars[f.key] = evaluate(f.expr, vars);
      computed[f.key] = round(vars[f.key], f.decimals === undefined ? 2 : f.decimals);
    }
  }

  const status = effectiveStatus(entry);
  let qty;
  if (NON_EXEC.includes(status) || status === 'NOT_STARTED') qty = 0;
  else if (config.qtyExpr) qty = round(evaluate(config.qtyExpr, vars), 2);
  else qty = Number(entry.actualQty) || 0;
  if (config.billable === false) qty = 0;
  vars.qty = qty;

  const checks = (config.checks || []).map((c) => {
    const relevant = c.when ? evaluate(c.when, vars) : 1;
    const pass = relevant ? !!evaluate(c.expr, vars) : true;
    return { key: c.key, label: c.label, level: c.level || 'flag', pass, relevant: !!relevant, message: c.message || c.label };
  });

  return { vars, computed, rowResults, qty, checks, status };
}

/** Validate one activity. final=true applies submission rules (Module 21). */
function validate(config, entry, opts) {
  opts = opts || {};
  entry = entry || {};
  const res = compute(config, entry, opts.limits);
  const issues = [];
  const status = res.status;
  const values = entry.values || {};
  const photos = entry.photos || [];
  const hasPhoto = (key) => photos.some((p) => p.key === key && (p.id || p.uri || p.url));

  if (status === 'NOT_STARTED') {
    if (opts.final) issues.push({ level: 'error', code: 'not_started', msg: 'Not Started — set status or reason' });
    return { ...res, issues };
  }
  if (NON_EXEC.includes(status)) {
    if (isEmpty(entry.reason)) issues.push({ level: 'error', code: 'reason', msg: STATUS_LABEL[status] + ' needs a reason' });
    // Not Applicable (e.g. no ramp/rail at this branch) needs no photo; Existing / Not Feasible still need proof
    if (status !== 'NOT_APPLICABLE' && !photos.some((p) => p.id || p.uri || p.url)) issues.push({ level: 'error', code: 'support_photo', msg: 'Supporting GPS photo required' });
    return { ...res, issues };
  }

  if (status === 'COMPLETED') {
    for (const f of allFields(config)) {
      if (!f.required || f.type === 'formula') continue;
      if (f.showIf && !evaluate(f.showIf, res.vars)) continue;
      const v = values[f.key];
      if (f.type === 'rows' || f.type === 'checklist') { if (f.required && isEmpty(v)) issues.push({ level: 'error', code: 'field', msg: f.label + ' — required' }); continue; }
      if (isEmpty(v)) issues.push({ level: 'error', code: 'field', msg: f.label + ' — required' });
    }
    (config.photos || []).forEach((p, i) => {
      if (p.required !== false && !hasPhoto(p.key)) issues.push({ level: 'error', code: 'photo', msg: 'Photo ' + (i + 1) + ' missing — ' + p.label });
    });
    if (config.billable !== false && !config.qtyExpr && isEmpty(entry.actualQty)) issues.push({ level: 'error', code: 'qty', msg: 'Actual installed quantity required' });
  }

  let flagged = false;
  res.checks.forEach((c) => {
    if (!c.relevant || c.pass) return;
    if (c.level === 'error' && status === 'COMPLETED') issues.push({ level: 'error', code: 'check_' + c.key, msg: c.message });
    else { flagged = true; issues.push({ level: 'flag', code: 'check_' + c.key, msg: c.message }); }
  });

  const planned = Number(entry.plannedQty) || 0;
  // client: engineers only record what is installed — a difference from the admin's BOQ is for the office to see, not a reason to block
  const deviates = false && planned > 0 && Math.abs(res.qty - planned) > 0.0001;
  if ((deviates || flagged) && isEmpty(entry.remarks)) {
    issues.push({ level: status === 'COMPLETED' ? 'error' : 'warn', code: 'remarks', msg: deviates ? 'Remarks mandatory when actual ≠ planned' : 'Remark required for flagged reading' });
  }
  return { ...res, issues };
}

/** Human-readable measurement summary for the Material Utilisation sheet. */
function measureSummary(config, entry, res) {
  res = res || compute(config, entry);
  if (!config.measure) return '—';
  return config.measure.replace(/\{(\w+)\}/g, (_, k) => {
    if (k in res.computed) return fmt(res.computed[k]);
    const v = (entry.values || {})[k];
    if (Array.isArray(v)) return String(v.length);
    return isEmpty(v) ? '—' : fmt(v);
  });
}

function executionStatus(status, qty) {
  if (status === 'COMPLETED') return 'Executed';
  if (status === 'WIP') return qty > 0 ? 'Partially Executed' : 'Not Executed';
  if (status === 'EXISTING') return 'Existing';
  if (status === 'NOT_APPLICABLE') return 'N/A';
  if (status === 'NOT_FEASIBLE') return 'Not Feasible';
  return 'Not Executed';
}

const round = (x, d) => { const m = Math.pow(10, d); return Math.round((Number(x) + Number.EPSILON) * m) / m; };
const fmt = (v) => (typeof v === 'number' ? String(round(v, 2)) : String(v));
const gradientLabel = (g) => (g > 0 ? '1:' + round(g, 1) : '—');

module.exports = {
  STATUSES, STATUS_LABEL, NON_EXEC, DEFAULT_LIMITS,
  compute, validate, measureSummary, executionStatus, effectiveStatus, allFields, gradientLabel, round, slug,
};
