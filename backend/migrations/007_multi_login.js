// Admin IDs may stay logged in on several laptops at once (client 11 Dec); others keep one device per ID.
exports.up = async (knex) => {
  await knex.schema.alterTable('users', (t) => { t.boolean('multiLogin').notNullable().defaultTo(false); });
  await knex('users').where({ role: 'ADMIN' }).update({ multiLogin: true });
};
exports.down = async (knex) => { await knex.schema.alterTable('users', (t) => { t.dropColumn('multiLogin'); }); };
