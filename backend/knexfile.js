require('dotenv').config();
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false;
module.exports = {
  client: 'pg',
  connection: { connectionString: process.env.DATABASE_URL, ssl },
  pool: { min: 0, max: 10 },
  migrations: { directory: __dirname + '/migrations' },
};
