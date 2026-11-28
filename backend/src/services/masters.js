const db = require('../db');
const { DEFAULT_LIMITS } = require('../engine/activity');

let cache = null;

async function latestActivities() {
  if (cache) return cache;
  const rows = await db.raw(`
    SELECT DISTINCT ON (code) code, version, name, config, active
    FROM activity_master ORDER BY code, version DESC`);
  cache = rows.rows.map((r) => ({ ...r.config, code: r.code, version: r.version, name: r.name, active: r.active }));
  return cache;
}

async function activityVersion(code, version) {
  const r = await db('activity_master').where({ code, version }).first();
  return r ? { ...r.config, code: r.code, version: r.version, name: r.name } : null;
}

async function getLimits() {
  const r = await db('settings').where({ key: 'limits' }).first();
  return Object.assign({}, DEFAULT_LIMITS, r ? r.value : {});
}

function invalidate() { cache = null; }

module.exports = { latestActivities, activityVersion, getLimits, invalidate };
