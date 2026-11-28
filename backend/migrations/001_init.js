/* PTSPL PWD ERP — initial schema */
exports.up = async (knex) => {
  const ts = (t) => { t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now()); t.timestamp('updatedAt', { useTz: true }).defaultTo(knex.fn.now()); };

  await knex.schema.createTable('users', (t) => {
    t.increments('id');
    t.string('empId').notNullable().unique();
    t.string('name').notNullable();
    t.string('email').notNullable().unique();
    t.string('mobile');
    t.string('passwordHash').notNullable();
    t.string('role').notNullable().defaultTo('ENGINEER'); // ADMIN SUPERVISOR CENTRAL FINANCE ENGINEER
    t.string('state');
    t.specificType('districts', 'text[]').defaultTo('{}');
    t.boolean('active').defaultTo(true);
    t.timestamp('lastLoginAt', { useTz: true });
    ts(t);
  });

  await knex.schema.createTable('branches', (t) => {
    t.increments('id');
    t.string('solId').notNullable().unique();
    t.string('name').notNullable();
    t.string('client').defaultTo('Equitas SFB');
    t.text('address'); t.string('city'); t.string('district'); t.string('state'); t.string('pin');
    t.string('vertical');
    t.integer('atmCount').defaultTo(0);
    t.specificType('atmIds', 'text[]').defaultTo('{}');
    t.float('lat'); t.float('lng');
    t.string('contacts');
    t.integer('engineerId').references('users.id').onDelete('SET NULL');
    t.date('targetDate');
    ts(t);
    t.index(['state', 'district']);
  });

  await knex.schema.createTable('boq_plans', (t) => {
    t.increments('id');
    t.integer('branchId').notNullable().references('branches.id').onDelete('CASCADE');
    t.string('activityCode').notNullable();
    t.string('workArea').notNullable();
    t.float('plannedQty').notNullable();
    t.unique(['branchId', 'activityCode', 'workArea']);
  });

  await knex.schema.createTable('activity_master', (t) => {
    t.increments('id');
    t.string('code').notNullable();
    t.integer('version').notNullable();
    t.string('name').notNullable();
    t.jsonb('config').notNullable();
    t.boolean('active').defaultTo(true);
    t.integer('createdBy');
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
    t.unique(['code', 'version']);
  });

  await knex.schema.createTable('settings', (t) => { t.string('key').primary(); t.jsonb('value'); });

  await knex.schema.createTable('schedules', (t) => {
    t.increments('id');
    t.integer('branchId').notNullable().references('branches.id').onDelete('CASCADE');
    t.date('date').notNullable();
    t.integer('engineerId').references('users.id').onDelete('SET NULL');
    t.string('priority').defaultTo('Medium');
    t.text('objective');
    t.string('status').defaultTo('Planned');
    t.boolean('auto').defaultTo(false);
    ts(t);
  });

  await knex.schema.createTable('attendance', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.integer('userId').notNullable().references('users.id');
    t.integer('branchId').references('branches.id');
    t.date('date').notNullable();
    t.timestamp('checkinAt', { useTz: true });
    t.timestamp('checkoutAt', { useTz: true });
    t.float('lat'); t.float('lng'); t.float('accuracy'); t.float('distanceM');
    t.float('outLat'); t.float('outLng');
    t.string('visitStatus').defaultTo('On site');
    t.integer('photoId');
    ts(t);
    t.index(['userId', 'date']);
  });

  await knex.schema.createTable('reports', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.string('reportNo').notNullable().unique();
    t.integer('branchId').notNullable().references('branches.id');
    t.integer('engineerId').notNullable().references('users.id');
    t.integer('revision').defaultTo(0);
    t.integer('parentReportId');
    t.text('revisionReason');
    t.string('workArea').defaultTo('BOTH');
    t.string('status').notNullable().defaultTo('DRAFT'); // DRAFT SUBMITTED RETURNED APPROVED VERIFIED_LOCKED BILLED SUPERSEDED
    t.timestamp('inspectionDate', { useTz: true }).defaultTo(knex.fn.now());
    t.jsonb('bm');
    t.timestamp('bmSignedAt', { useTz: true });
    t.integer('bmSignPhotoId');
    t.string('siteStatus');
    t.text('remarks');
    t.jsonb('validation');
    t.timestamp('submittedAt', { useTz: true });
    t.integer('approvedById'); t.timestamp('approvedAt', { useTz: true }); t.text('supervisorRemark');
    t.integer('verifiedById'); t.timestamp('verifiedAt', { useTz: true }); t.text('verifierRemark'); t.jsonb('verifyChecks');
    t.timestamp('lockedAt', { useTz: true });
    ts(t);
    t.index(['status']); t.index(['branchId']);
  });

  await knex.schema.createTable('report_activities', (t) => {
    t.increments('id');
    t.integer('reportId').notNullable().references('reports.id').onDelete('CASCADE');
    t.string('activityCode').notNullable();
    t.integer('activityVersion').notNullable();
    t.string('workArea').notNullable();
    t.boolean('applicable').defaultTo(true);
    t.string('status').defaultTo('NOT_STARTED');
    t.jsonb('values').defaultTo('{}');
    t.jsonb('computed');
    t.float('plannedQty');
    t.float('actualQty').defaultTo(0);
    t.string('uom');
    t.text('reason'); t.text('remarks');
    t.jsonb('flags');
    t.timestamp('completedAt', { useTz: true });
    t.timestamp('updatedAt', { useTz: true }).defaultTo(knex.fn.now());
    t.unique(['reportId', 'activityCode', 'workArea']);
  });

  await knex.schema.createTable('photos', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.string('kind').defaultTo('ACTIVITY'); // ACTIVITY SIGNED_SHEET BM_SIGN TICKET EXPENSE CHECKIN
    t.integer('reportId').references('reports.id').onDelete('CASCADE');
    t.string('activityCode'); t.string('workArea'); t.string('photoKey'); t.string('stage'); t.string('label');
    t.string('filePath').notNullable();
    t.string('mime').defaultTo('image/jpeg');
    t.integer('size').defaultTo(0);
    t.float('lat'); t.float('lng'); t.float('accuracy'); t.text('address');
    t.timestamp('takenAt', { useTz: true }).defaultTo(knex.fn.now());
    t.integer('uploadedById');
    t.string('refType'); t.integer('refId');
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
    t.index(['reportId', 'activityCode']);
  });

  await knex.schema.createTable('exception_requests', (t) => {
    t.increments('id');
    t.integer('reportId').notNullable().references('reports.id').onDelete('CASCADE');
    t.string('activityCode').notNullable(); t.string('workArea').notNullable();
    t.text('reason').notNullable();
    t.date('installBy');
    t.integer('requestedById').notNullable();
    t.string('decision').defaultTo('PENDING');
    t.text('remark'); t.integer('decidedById'); t.timestamp('decidedAt', { useTz: true }); t.date('followUpDate');
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('tickets', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.string('ticketNo').notNullable().unique();
    t.integer('branchId').notNullable().references('branches.id');
    t.string('category').notNullable();
    t.string('priority').defaultTo('Medium');
    t.text('title').notNullable();
    t.integer('assigneeId');
    t.date('due');
    t.string('status').defaultTo('Open');
    t.integer('raisedById');
    t.timestamp('closedAt', { useTz: true });
    ts(t);
  });

  await knex.schema.createTable('materials', (t) => {
    t.increments('id'); t.string('name').notNullable().unique(); t.string('code'); t.string('uom').notNullable(); t.string('group');
  });

  await knex.schema.createTable('stock_txns', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.string('sourceKey').unique(); // auto site-usage from activity: reportNo-code-area
    t.date('date').defaultTo(knex.fn.now());
    t.integer('materialId').notNullable().references('materials.id');
    t.string('type').notNullable(); // INWARD ISSUE USAGE RETURN
    t.float('qty').notNullable();
    t.string('store'); t.integer('branchId'); t.integer('issuedToId'); t.string('ref'); t.text('remark');
    t.integer('createdById');
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('expenses', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.date('date').defaultTo(knex.fn.now());
    t.integer('branchId'); t.string('place'); t.string('type').notNullable();
    t.float('amount').notNullable();
    t.string('billNo'); t.string('paymentStatus').defaultTo('Pending'); t.text('remark');
    t.integer('userId'); t.integer('vendorId'); t.integer('photoId');
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('vendors', (t) => {
    t.increments('id'); t.string('name').notNullable(); t.string('service'); t.string('mobile'); t.string('email');
    t.string('gstin'); t.text('address'); t.string('status').defaultTo('Active');
  });

  await knex.schema.createTable('daily_progress', (t) => {
    t.increments('id');
    t.string('clientId').unique();
    t.date('date').defaultTo(knex.fn.now());
    t.integer('userId').notNullable(); t.integer('branchId');
    t.text('workDone').notNullable(); t.float('progressPct').defaultTo(0); t.text('tomorrow');
    t.string('status').defaultTo('On track');
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('rate_master', (t) => {
    t.increments('id');
    t.string('boqCode').notNullable(); t.string('item').notNullable(); t.string('activityCode').notNullable();
    t.string('uom').notNullable(); t.string('poNo').notNullable(); t.float('rate').notNullable();
    t.date('effectiveFrom').notNullable(); t.boolean('active').defaultTo(true);
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
    t.unique(['boqCode', 'poNo', 'effectiveFrom']);
  });

  await knex.schema.createTable('billing_runs', (t) => {
    t.increments('id'); t.string('name').notNullable(); t.string('state');
    t.date('periodFrom'); t.date('periodTo');
    t.jsonb('rateSnapshot').notNullable(); t.float('total').defaultTo(0);
    t.integer('createdById').notNullable();
    t.timestamp('createdAt', { useTz: true }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('billing_lines', (t) => {
    t.increments('id');
    t.integer('runId').notNullable().references('billing_runs.id').onDelete('CASCADE');
    t.integer('reportId').notNullable(); t.integer('branchId').notNullable();
    t.string('activityCode').notNullable(); t.string('workArea').notNullable();
    t.string('item'); t.string('uom');
    t.float('qty').notNullable(); t.float('rate').notNullable(); t.float('amount').notNullable();
    t.string('boqCode'); t.string('poNo');
    t.string('sourceKey').notNullable().unique(); // each source line billed once per revision
  });

  await knex.schema.createTable('audit_log', (t) => {
    t.bigIncrements('id');
    t.timestamp('at', { useTz: true }).defaultTo(knex.fn.now());
    t.integer('userId'); t.string('userName');
    t.string('action').notNullable(); t.string('entity').notNullable(); t.string('recordId');
    t.jsonb('before'); t.jsonb('after');
    t.index(['entity', 'recordId']); t.index(['at']);
  });
};

exports.down = async (knex) => {
  for (const t of ['audit_log', 'billing_lines', 'billing_runs', 'rate_master', 'daily_progress', 'vendors', 'expenses', 'stock_txns', 'materials', 'tickets', 'exception_requests', 'photos', 'report_activities', 'reports', 'attendance', 'schedules', 'settings', 'activity_master', 'boq_plans', 'branches', 'users']) {
    await knex.schema.dropTableIfExists(t);
  }
};
