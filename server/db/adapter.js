import pg from 'pg';

const { Pool } = pg;

const BOO_TABLES = [
  'accredited_labs',
  'appointments',
  'comment_bookmarks',
  'comment_likes',
  'communities',
  'community_members',
  'control_audit_logs',
  'control_config_revisions',
  'control_configs',
  'control_experiments',
  'control_scheduled_releases',
  'custom_emojis',
  'dm_thread_settings',
  'escrow_payments',
  'feature_flags',
  'follows',
  'group_chat_members',
  'group_chat_message_reads',
  'group_chat_messages',
  'group_chats',
  'health_passes',
  'kyc_submissions',
  'location_pings',
  'message_reactions',
  'messages',
  'notification_logs',
  'notifications',
  'organization_affiliations',
  'poll_votes',
  'polls',
  'post_bookmarks',
  'post_comments',
  'post_drafts',
  'post_hashtags',
  'post_likes',
  'post_notification_prefs',
  'post_tags',
  'posts',
  'sos_alerts',
  'subscriptions',
  'trusted_contacts',
  'ui_screen_revisions',
  'ui_screens',
  'user_blocks',
  'user_reports',
  'user_segments',
  'username_history',
  'users',
  'wallet_transactions',
  'wallets',
];

const BOO_TABLE_REGEX = new RegExp(
  `\\b(FROM|JOIN|INTO|UPDATE|TABLE)\\s+(?!boo\\.)(${BOO_TABLES.join('|')})\\b`,
  'gi'
);

/**
 * Explicitly qualify all Boo tables with `boo.` so queries work reliably
 * even on PgBouncer transaction pooling (port 6543) where `SET search_path`
 * is not persisted across pooled server connections.
 */
export function qualifyBooSchema(sql) {
  return sql.replace(BOO_TABLE_REGEX, '$1 boo.$2');
}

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
    max: 15,
    min: 1,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 5000,
  });

  const ready = pool
    .query("ALTER TABLE boo.users ADD COLUMN IF NOT EXISTS interests TEXT NOT NULL DEFAULT '[]'")
    .catch(() => {});

  async function runQuery(sql, params = []) {
    await ready;
    const pgSql = toPgPlaceholders(qualifyBooSchema(sql));
    return await pool.query(pgSql, params);
  }

  return {
    dialect: 'postgres',
    pool,
    async get(sql, ...params) {
      const res = await runQuery(sql, params);
      return res.rows[0];
    },
    async all(sql, ...params) {
      const res = await runQuery(sql, params);
      return res.rows;
    },
    async run(sql, ...params) {
      const res = await runQuery(sql, params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql) {
      await pool.query(qualifyBooSchema(sql));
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
