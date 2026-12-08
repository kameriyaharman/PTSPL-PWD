// One login per ID at a time (client, 8 Dec): the latest login on the app (and, separately, on the web panel) wins;
// the older device is logged out automatically.
exports.up = async (knex) => {
  await knex.schema.alterTable('users', (t) => { t.string('appSessionId').nullable(); t.string('webSessionId').nullable(); });
};
exports.down = async (knex) => {
  await knex.schema.alterTable('users', (t) => { t.dropColumn('appSessionId'); t.dropColumn('webSessionId'); });
};
