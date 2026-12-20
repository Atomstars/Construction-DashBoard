const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

let pool;
function database() {
  const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!connectionString) throw new Error('Database connection is not configured');
  if (!pool) {
    const url = new URL(connectionString);
    // The URL's sslmode would override the verified CA configuration.
    url.searchParams.delete('sslmode');
    url.searchParams.delete('sslrootcert');
    pool = new Pool({
      connectionString: url.toString(),
      ssl: { ca: fs.readFileSync(path.join(__dirname, 'supabase-ca.crt'), 'utf8'), rejectUnauthorized: true },
      max: 1, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000
    });
  }
  return pool;
}
module.exports = { database };
