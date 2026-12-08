// PO number / date and Bill-to / Ship-to per report, printed on its billing sheet (client, 8 Dec)
exports.up = async (knex) => {
  await knex.schema.alterTable('reports', (t) => { t.string('poNo').nullable(); t.date('poDate').nullable(); t.text('billTo').nullable(); t.text('shipTo').nullable(); });
};
exports.down = async (knex) => {
  await knex.schema.alterTable('reports', (t) => { t.dropColumn('poNo'); t.dropColumn('poDate'); t.dropColumn('billTo'); t.dropColumn('shipTo'); });
};
