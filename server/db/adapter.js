import pg from 'pg';

const { Pool } = pg;

/**
 * Convert SQLite `?` placeholders to Postgres `$1, $2, ...`
 */
function toPgPlaceholders(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

export function createPostgresAdapter(connectionString) {
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
      ? false
      : { rejectUnauthorized: false },
    max: 10,
  });

  pool.on('connect', (client) => {
    client.query('SET search_path TO boo, public').catch(() => {});
  });

  return {
    dialect: 'postgres',
    pool,
    async get(sql, ...params) {
      const res = await pool.query(toPgPlaceholders(sql), params);
      return res.rows[0];
    },
    async all(sql, ...params) {
      const res = await pool.query(toPgPlaceholders(sql), params);
      return res.rows;
    },
    async run(sql, ...params) {
      const res = await pool.query(toPgPlaceholders(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
}

export function wrapSqlite(sqliteDb) {
  return {
    dialect: 'sqlite',
    raw: sqliteDb,
    async get(sql, ...params) {
      return sqliteDb.prepare(sql).get(...params);
    },
    async all(sql, ...params) {
      return sqliteDb.prepare(sql).all(...params);
    },
    async run(sql, ...params) {
      return sqliteDb.prepare(sql).run(...params);
    },
    async exec(sql) {
      sqliteDb.exec(sql);
    },
    async close() {
      sqliteDb.close();
    },
  };
}
