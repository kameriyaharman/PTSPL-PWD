const knex = require('knex')(require('../knexfile'));
// pg returns DATE as JS Date at local midnight; keep plain 'YYYY-MM-DD' strings instead
const types = require('pg').types;
types.setTypeParser(1082, (v) => v);
types.setTypeParser(701, (v) => (v === null ? null : parseFloat(v)));
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
module.exports = knex;
