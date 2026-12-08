// When the engineer actually made the change on the phone — lets the server keep the newest edit when the same
// login is used on more than one phone (an older phone coming online must not overwrite newer work).
exports.up = async (knex) => {
  await knex.schema.alterTable('report_activities', (t) => { t.timestamp('editedAt', { useTz: true }).nullable(); });
};
exports.down = async (knex) => {
  await knex.schema.alterTable('report_activities', (t) => { t.dropColumn('editedAt'); });
};
