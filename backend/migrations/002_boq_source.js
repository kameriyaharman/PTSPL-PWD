// BOQ planned qty can come from admin import (ADMIN) or be entered by the engineer in the app (ENGINEER).
exports.up = async (knex) => {
  await knex.schema.alterTable('boq_plans', (t) => { t.string('source').notNullable().defaultTo('ADMIN'); });
};
exports.down = async (knex) => {
  await knex.schema.alterTable('boq_plans', (t) => { t.dropColumn('source'); });
};
