// Purchase Order per branch — attached by Admin when sites are assigned (client 11 Dec: PO arrives before the work)
exports.up = async (knex) => {
  await knex.schema.alterTable('branches', (t) => {
    t.string('poNo').nullable(); t.date('poDate').nullable(); t.text('billTo').nullable(); t.text('shipTo').nullable();
    t.string('poFile').nullable(); t.string('poMime').nullable(); t.string('poName').nullable(); t.timestamp('poAt').nullable();
  });
};
exports.down = async (knex) => {
  await knex.schema.alterTable('branches', (t) => { ['poNo', 'poDate', 'billTo', 'shipTo', 'poFile', 'poMime', 'poName', 'poAt'].forEach((c) => t.dropColumn(c)); });
};
