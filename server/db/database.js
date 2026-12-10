import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashSecret, hashDocumentNumber, generateId } from '../utils/crypto.js';
import { createPostgresAdapter, wrapSqlite } from './adapter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

const DEFAULT_DB_PATH =
  process.env.DATABASE_PATH ||
  (process.env.VERCEL ? '/tmp/aegis.sqlite' : path.join(__dirname, 'aegis.sqlite'));

export function createDatabase(dbPath = DEFAULT_DB_PATH) {
  if (process.env.DATABASE_URL && dbPath === DEFAULT_DB_PATH) {
    return createPostgresAdapter(process.env.DATABASE_URL);
  }
  const db = new DatabaseSync(dbPath);
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schema);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('show_subscribers_public')) {
    db.exec('ALTER TABLE users ADD COLUMN show_subscribers_public INTEGER NOT NULL DEFAULT 1');
    db.exec('UPDATE users SET show_subscribers_public = show_subscriptions_public');
  }
  if (!cols.includes('show_subscribing_public')) {
    db.exec('ALTER TABLE users ADD COLUMN show_subscribing_public INTEGER NOT NULL DEFAULT 1');
    db.exec('UPDATE users SET show_subscribing_public = show_subscriptions_public');
  }
  if (!cols.includes('subscription_price_ngn')) {
    db.exec('ALTER TABLE users ADD COLUMN subscription_price_ngn INTEGER NOT NULL DEFAULT 5000');
  }
  if (!cols.includes('sex')) {
    db.exec("ALTER TABLE users ADD COLUMN sex TEXT NOT NULL DEFAULT 'female'");
  }
  if (!cols.includes('last_active_at')) {
    db.exec('ALTER TABLE users ADD COLUMN last_active_at TEXT');
  }
  if (!cols.includes('website_url')) {
    db.exec("ALTER TABLE users ADD COLUMN website_url TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('profile_links')) {
    db.exec("ALTER TABLE users ADD COLUMN profile_links TEXT NOT NULL DEFAULT '[]'");
  }
  if (!cols.includes('avatar_shape')) {
    db.exec("ALTER TABLE users ADD COLUMN avatar_shape TEXT NOT NULL DEFAULT 'auto'");
  }
  if (!cols.includes('safety_pins_configured')) {
    db.exec('ALTER TABLE users ADD COLUMN safety_pins_configured INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('is_organization')) {
    db.exec('ALTER TABLE users ADD COLUMN is_organization INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('org_verified')) {
    db.exec('ALTER TABLE users ADD COLUMN org_verified INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('org_name')) {
    db.exec("ALTER TABLE users ADD COLUMN org_name TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('org_registration_number')) {
    db.exec("ALTER TABLE users ADD COLUMN org_registration_number TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('org_status')) {
    db.exec("ALTER TABLE users ADD COLUMN org_status TEXT NOT NULL DEFAULT 'NONE'");
  }
  if (!cols.includes('verified_at')) {
    db.exec('ALTER TABLE users ADD COLUMN verified_at TEXT');
    db.exec("UPDATE users SET verified_at = created_at WHERE kyc_status = 'VERIFIED' AND verified_at IS NULL");
  }
  if (!cols.includes('allow_tags')) {
    db.exec('ALTER TABLE users ADD COLUMN allow_tags INTEGER NOT NULL DEFAULT 1');
  }
  if (!cols.includes('message_privacy')) {
    db.exec("ALTER TABLE users ADD COLUMN message_privacy TEXT NOT NULL DEFAULT 'everyone'");
  }
  if (!cols.includes('interests')) {
    db.exec("ALTER TABLE users ADD COLUMN interests TEXT NOT NULL DEFAULT '[]'");
  }
  if (!cols.includes('is_ai_agent')) {
    db.exec('ALTER TABLE users ADD COLUMN is_ai_agent INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('subscriptions_enabled')) {
    db.exec('ALTER TABLE users ADD COLUMN subscriptions_enabled INTEGER NOT NULL DEFAULT 0');
  }
  const subCols = db.prepare('PRAGMA table_info(subscriptions)').all().map((c) => c.name);
  if (!subCols.includes('amount_paid_ngn')) {
    db.exec('ALTER TABLE subscriptions ADD COLUMN amount_paid_ngn INTEGER NOT NULL DEFAULT 0');
  }
  if (!subCols.includes('expires_at')) {
    db.exec('ALTER TABLE subscriptions ADD COLUMN expires_at TEXT');
  }
  const msgCols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!msgCols.includes('reply_to_id')) {
    db.exec('ALTER TABLE messages ADD COLUMN reply_to_id TEXT');
  }
  const postCols = db.prepare('PRAGMA table_info(posts)').all().map((c) => c.name);
  if (!postCols.includes('subscribers_only')) {
    db.exec('ALTER TABLE posts ADD COLUMN subscribers_only INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('edited_at')) {
    db.exec('ALTER TABLE posts ADD COLUMN edited_at TEXT');
  }
  if (!postCols.includes('quoted_post_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN quoted_post_id TEXT REFERENCES posts(id) ON DELETE SET NULL');
  }
  if (!postCols.includes('original_comment_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN original_comment_id TEXT');
  }
  if (!postCols.includes('quoted_comment_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN quoted_comment_id TEXT');
  }
  if (!postCols.includes('media_layout')) {
    db.exec("ALTER TABLE posts ADD COLUMN media_layout TEXT NOT NULL DEFAULT 'grid'");
  }
  if (!postCols.includes('community_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN community_id TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_posts_community_created ON posts(community_id, created_at)');
  if (!postCols.includes('is_community_pinned')) {
    db.exec('ALTER TABLE posts ADD COLUMN is_community_pinned INTEGER NOT NULL DEFAULT 0');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_posts_community_active ON posts(community_id, is_deleted, is_community_pinned DESC, created_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_posts_quoted_post ON posts(quoted_post_id)');
  if (!postCols.includes('link_preview_json')) {
    db.exec('ALTER TABLE posts ADD COLUMN link_preview_json TEXT');
  }
  if (!postCols.includes('is_ai_generated')) {
    db.exec('ALTER TABLE posts ADD COLUMN is_ai_generated INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('paid_partnership')) {
    db.exec('ALTER TABLE posts ADD COLUMN paid_partnership INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('reply_policy')) {
    db.exec("ALTER TABLE posts ADD COLUMN reply_policy TEXT NOT NULL DEFAULT 'everyone'");
  }
  if (!postCols.includes('media_sensitivity')) {
    db.exec("ALTER TABLE posts ADD COLUMN media_sensitivity TEXT NOT NULL DEFAULT ''");
  }
  if (!postCols.includes('collab_user_ids_json')) {
    db.exec("ALTER TABLE posts ADD COLUMN collab_user_ids_json TEXT NOT NULL DEFAULT '[]'");
  }
  try {
    const draftCols = db.prepare('PRAGMA table_info(post_drafts)').all().map((c) => c.name);
    if (draftCols.length > 0) {
      if (!draftCols.includes('collab_user_ids_json')) {
        db.exec("ALTER TABLE post_drafts ADD COLUMN collab_user_ids_json TEXT NOT NULL DEFAULT '[]'");
      }
      if (!draftCols.includes('collab_hold_notified')) {
        db.exec('ALTER TABLE post_drafts ADD COLUMN collab_hold_notified INTEGER NOT NULL DEFAULT 0');
      }
    }
  } catch {
    // post_drafts may be created after initial block
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS collab_invites (
      id TEXT PRIMARY KEY,
      draft_id TEXT NOT NULL REFERENCES post_drafts(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      collaborator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
      created_at TEXT NOT NULL,
      responded_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_collab_invites_draft ON collab_invites(draft_id);
    CREATE INDEX IF NOT EXISTS idx_collab_invites_collab ON collab_invites(collaborator_id, status);
  `);
  if (!cols.includes('pinned_post_id')) {
    db.exec('ALTER TABLE users ADD COLUMN pinned_post_id TEXT');
  }
  if (!cols.includes('featured_community_id')) {
    db.exec('ALTER TABLE users ADD COLUMN featured_community_id TEXT');
  }
  if (!msgCols.includes('expires_at')) {
    db.exec('ALTER TABLE messages ADD COLUMN expires_at TEXT');
  }
  if (!msgCols.includes('is_pinned')) {
    db.exec('ALTER TABLE messages ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
  }
  if (!msgCols.includes('pinned_at')) {
    db.exec('ALTER TABLE messages ADD COLUMN pinned_at TEXT');
  }
  if (!msgCols.includes('pinned_by')) {
    db.exec('ALTER TABLE messages ADD COLUMN pinned_by TEXT');
  }
  const commentCols = db.prepare('PRAGMA table_info(post_comments)').all().map((c) => c.name);
  if (!commentCols.includes('media_items')) {
    db.exec("ALTER TABLE post_comments ADD COLUMN media_items TEXT NOT NULL DEFAULT '[]'");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_polls (
      comment_id TEXT PRIMARY KEY REFERENCES post_comments(id) ON DELETE CASCADE,
      options_json TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS comment_poll_votes (
      comment_id TEXT NOT NULL REFERENCES post_comments(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (comment_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS post_views (
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );
  `);
  const groupCols = db.prepare('PRAGMA table_info(group_chats)').all().map((c) => c.name);
  if (!groupCols.includes('rules_json')) {
    db.exec("ALTER TABLE group_chats ADD COLUMN rules_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!groupCols.includes('only_admins_send')) {
    db.exec('ALTER TABLE group_chats ADD COLUMN only_admins_send INTEGER NOT NULL DEFAULT 0');
  }
  if (!groupCols.includes('only_admins_pin')) {
    db.exec('ALTER TABLE group_chats ADD COLUMN only_admins_pin INTEGER NOT NULL DEFAULT 0');
  }
  if (!groupCols.includes('allow_member_invites')) {
    db.exec('ALTER TABLE group_chats ADD COLUMN allow_member_invites INTEGER NOT NULL DEFAULT 1');
  }
  if (!groupCols.includes('is_disabled')) {
    db.exec('ALTER TABLE group_chats ADD COLUMN is_disabled INTEGER NOT NULL DEFAULT 0');
  }
  const commCols = db.prepare('PRAGMA table_info(communities)').all().map((c) => c.name);
  if (!commCols.includes('is_disabled')) {
    db.exec('ALTER TABLE communities ADD COLUMN is_disabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!commCols.includes('only_mods_post')) {
    db.exec('ALTER TABLE communities ADD COLUMN only_mods_post INTEGER NOT NULL DEFAULT 0');
  }
  const gMsgCols = db.prepare('PRAGMA table_info(group_chat_messages)').all().map((c) => c.name);
  if (!gMsgCols.includes('edited_at')) {
    db.exec('ALTER TABLE group_chat_messages ADD COLUMN edited_at TEXT');
  }
  if (!gMsgCols.includes('poll_json')) {
    db.exec('ALTER TABLE group_chat_messages ADD COLUMN poll_json TEXT');
  }
  if (!gMsgCols.includes('deleted_for_everyone')) {
    db.exec('ALTER TABLE group_chat_messages ADD COLUMN deleted_for_everyone INTEGER NOT NULL DEFAULT 0');
  }
  if (!gMsgCols.includes('hidden_for_users')) {
    db.exec("ALTER TABLE group_chat_messages ADD COLUMN hidden_for_users TEXT NOT NULL DEFAULT '[]'");
  }
  if (!msgCols.includes('deleted_for_everyone')) {
    db.exec('ALTER TABLE messages ADD COLUMN deleted_for_everyone INTEGER NOT NULL DEFAULT 0');
  }
  if (!msgCols.includes('hidden_for_users')) {
    db.exec("ALTER TABLE messages ADD COLUMN hidden_for_users TEXT NOT NULL DEFAULT '[]'");
  }
  const aiCols = db.prepare('PRAGMA table_info(ai_agents)').all().map((c) => c.name);
  if (!aiCols.includes('reply_in_collabs')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN reply_in_collabs INTEGER NOT NULL DEFAULT 1');
  }
  if (!aiCols.includes('reply_in_quotes')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN reply_in_quotes INTEGER NOT NULL DEFAULT 1');
  }
  if (!aiCols.includes('allow_web_search')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN allow_web_search INTEGER NOT NULL DEFAULT 1');
  }
  if (!aiCols.includes('only_verified_users')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN only_verified_users INTEGER NOT NULL DEFAULT 0');
  }
  if (!aiCols.includes('allow_user_location')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN allow_user_location INTEGER NOT NULL DEFAULT 0');
  }
  if (!aiCols.includes('allow_post_media')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN allow_post_media INTEGER NOT NULL DEFAULT 0');
  }
  if (!aiCols.includes('allow_account_profiles')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN allow_account_profiles INTEGER NOT NULL DEFAULT 0');
  }
  if (!aiCols.includes('allow_bio_websites')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN allow_bio_websites INTEGER NOT NULL DEFAULT 0');
  }
  if (!aiCols.includes('allow_account_mentions')) {
    db.exec('ALTER TABLE ai_agents ADD COLUMN allow_account_mentions INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('detail_expands')) {
    db.exec('ALTER TABLE posts ADD COLUMN detail_expands INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('profile_visits')) {
    db.exec('ALTER TABLE posts ADD COLUMN profile_visits INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('is_deleted')) {
    db.exec('ALTER TABLE posts ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0');
  }
  if (!postCols.includes('deleted_at')) {
    db.exec("ALTER TABLE posts ADD COLUMN deleted_at TEXT DEFAULT ''");
  }
  return wrapSqlite(db);
}

export async function seedReferenceData(db) {
  const labs = [
    { id: 'lab-lagos-1', name: 'Synlab Nigeria — Victoria Island', city: 'Lagos', code: 'MLSCN-LAG-001' },
    { id: 'lab-abuja-1', name: 'Clina-Lancet Laboratories — Wuse II', city: 'Abuja', code: 'MLSCN-ABJ-014' },
    { id: 'lab-ph-1', name: 'Afriglobal Medicare — GRA Phase 2', city: 'Port Harcourt', code: 'MLSCN-PHC-008' },
  ];
  for (const lab of labs) {
    await db.run(
      'INSERT INTO accredited_labs (id, name, city, accreditation_code, is_active) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO NOTHING',
      lab.id,
      lab.name,
      lab.city,
      lab.code
    );
  }
}

export async function purgeDemoData(db) {
  const demoUsers = await db.all(
    "SELECT id FROM users WHERE email LIKE '%@aegisng.demo' OR id IN ('user-amara-001', 'user-tunde-002', 'user-zuri-003', 'user-tola-004')"
  );
  if (!demoUsers || demoUsers.length === 0) return;

  const ids = demoUsers.map((u) => u.id);
  const ph = ids.map(() => '?').join(', ');

  // Collect demo post IDs & comment IDs for clean relational cleanup
  const demoPosts = await db.all(`SELECT id FROM posts WHERE author_id IN (${ph})`, ...ids);
  const postIds = demoPosts.map((p) => p.id);

  if (postIds.length > 0) {
    const pph = postIds.map(() => '?').join(', ');
    const demoComments = await db.all(
      `SELECT id FROM post_comments WHERE post_id IN (${pph}) OR author_id IN (${ph})`,
      ...postIds,
      ...ids
    );
    const commentIds = demoComments.map((c) => c.id);
    if (commentIds.length > 0) {
      const cph = commentIds.map(() => '?').join(', ');
      await db.run(`DELETE FROM comment_likes WHERE comment_id IN (${cph})`, ...commentIds);
      await db.run(`DELETE FROM comment_bookmarks WHERE comment_id IN (${cph})`, ...commentIds);
    }
    await db.run(`DELETE FROM post_comments WHERE post_id IN (${pph})`, ...postIds);
    await db.run(`DELETE FROM post_likes WHERE post_id IN (${pph})`, ...postIds);
    await db.run(`DELETE FROM post_bookmarks WHERE post_id IN (${pph})`, ...postIds);
    await db.run(`DELETE FROM post_hashtags WHERE post_id IN (${pph})`, ...postIds);
    await db.run(`DELETE FROM post_tags WHERE post_id IN (${pph})`, ...postIds);
    await db.run(`DELETE FROM posts WHERE id IN (${pph})`, ...postIds);
  }

  await db.run(`DELETE FROM comment_likes WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM comment_bookmarks WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM post_comments WHERE author_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM post_likes WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM post_bookmarks WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM post_tags WHERE tagged_user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM subscriptions WHERE subscriber_id IN (${ph}) OR target_user_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM notifications WHERE user_id IN (${ph}) OR actor_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM escrow_payments WHERE payer_id IN (${ph}) OR recipient_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM messages WHERE sender_id IN (${ph}) OR recipient_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM health_passes WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM kyc_submissions WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM username_history WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM trusted_contacts WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM sos_alerts WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM location_pings WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM appointments WHERE provider_id IN (${ph}) OR client_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM wallet_transactions WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM wallets WHERE user_id IN (${ph})`, ...ids);
  await db.run(`DELETE FROM user_blocks WHERE blocker_id IN (${ph}) OR blocked_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM user_reports WHERE reporter_id IN (${ph}) OR reported_id IN (${ph})`, ...ids, ...ids);
  await db.run(`DELETE FROM users WHERE id IN (${ph})`, ...ids);
}

export async function seedDemoData(db) {
  const existing = await db.get('SELECT COUNT(*) as count FROM users');
  if (existing.count > 0) return;

  const now = new Date().toISOString();
  const daysAgo = (d) => new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString();
  const minsAgo = (m) => new Date(Date.now() - m * 60 * 1000).toISOString();

  await seedReferenceData(db);

  // Seed demo users
  const amaraId = 'user-amara-001';
  const tundeId = 'user-tunde-002';
  const zuriId = 'user-zuri-003';
  const tolaId = 'user-tola-004';

  const insertUser = { run: (...args) => db.run(`
    INSERT INTO users (
      id, email, phone, password_hash, role, sex, display_alias, username, username_change_count,
      city, precise_location, bio, avatar_url, banner_url, dob,
      kyc_status, safe_pin_hash, duress_pin_hash, safety_pins_configured, last_active_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `, ...args) };

  await await insertUser.run(
    amaraId,
    'amara@aegisng.demo',
    '+2348031112233',
    hashSecret('SafetyFirst2026!'),
    'provider',
    'female',
    'Amara V.',
    'amara_vi',
    1,
    'Lagos',
    'Victoria Island, Eti-Osa, Lagos',
    'Verified creator in VI & Lekki Phase 1. Safety check-ins & verified profiles only. Monthly Synlab health pass active.',
    'preset:emerald',
    'banner:lagos-dusk',
    '1997-04-12',
    'VERIFIED',
    hashSecret('2468'),
    hashSecret('9110'),
    minsAgo(5),
    daysAgo(142)
  );

  await await insertUser.run(
    tundeId,
    'tunde@aegisng.demo',
    '+2348094445566',
    hashSecret('SafetyFirst2026!'),
    'client',
    'male',
    'Tunde K.',
    'tunde_ikoyi',
    0,
    'Lagos',
    'Old Ikoyi, Eti-Osa, Lagos',
    'Verified member based in Ikoyi. Respects boundaries, consent, and live safety check-in protocols.',
    'preset:slate',
    'banner:ikoyi-bridge',
    '1992-09-21',
    'VERIFIED',
    hashSecret('1357'),
    hashSecret('9110'),
    minsAgo(12),
    daysAgo(88)
  );

  await await insertUser.run(
    zuriId,
    'zuri@aegisng.demo',
    '+2348057778899',
    hashSecret('SafetyFirst2026!'),
    'provider',
    'female',
    'Zuri A.',
    'zuri_wuse2',
    2,
    'Abuja',
    'Wuse II, Municipal Area Council, Abuja FCT',
    'Verified creator in Wuse II & Maitama. Strictly vetted meetups with live trusted-contact safety sharing.',
    'preset:terracotta',
    'banner:abuja-hills',
    '1998-11-03',
    'VERIFIED',
    hashSecret('4321'),
    hashSecret('9110'),
    minsAgo(25),
    daysAgo(215)
  );

  await await insertUser.run(
    tolaId,
    'tola@aegisng.demo',
    '+2348071239876',
    hashSecret('SafetyFirst2026!'),
    'provider',
    'female',
    'Tola B.',
    'tola_gra',
    0,
    'Port Harcourt',
    'New GRA Phase 2, Port Harcourt, Rivers',
    'Safety-first independent host in Port Harcourt GRA. Zero-tolerance for unverified requests.',
    'preset:ochre',
    'banner:rivers-warm',
    '1995-07-19',
    'PENDING',
    hashSecret('2468'),
    hashSecret('9110'),
    minsAgo(120),
    daysAgo(19)
  );

  // Username history records
  await db.run(`
    INSERT INTO username_history (id, user_id, old_username, new_username, changed_at)
    VALUES (?, ?, ?, ?, ?)
  `, generateId(), amaraId, 'amara_lagos', 'amara_vi', daysAgo(60));
  await db.run(`
    INSERT INTO username_history (id, user_id, old_username, new_username, changed_at)
    VALUES (?, ?, ?, ?, ?)
  `, generateId(), zuriId, 'zuri_abj', 'zuri_maitama', daysAgo(120));
  await db.run(`
    INSERT INTO username_history (id, user_id, old_username, new_username, changed_at)
    VALUES (?, ?, ?, ?, ?)
  `, generateId(), zuriId, 'zuri_maitama', 'zuri_wuse2', daysAgo(35));

  // Subscriptions (Followers)
  const insertSub = { run: (...args) => db.run('INSERT INTO subscriptions (subscriber_id, target_user_id, created_at) VALUES (?, ?, ?)', ...args) };
  await await insertSub.run(tundeId, amaraId, daysAgo(40));
  await await insertSub.run(zuriId, amaraId, daysAgo(30));
  await await insertSub.run(tolaId, amaraId, daysAgo(10));
  await await insertSub.run(amaraId, zuriId, daysAgo(28));
  await await insertSub.run(tundeId, zuriId, daysAgo(14));
  await await insertSub.run(amaraId, tolaId, daysAgo(5));

  // Posts, Collabs & Reposts
  const post1 = 'post-amara-001';
  const post2 = 'post-zuri-002';
  const post3 = 'post-collab-003';
  const post4 = 'post-tola-004';
  const post5 = 'post-repost-005';

  const insertPost = { run: (...args) => db.run(`
    INSERT INTO posts (id, author_id, content, media_url, post_type, original_post_id, collab_user_id, location_tag, views_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...args) };

  await await insertPost.run(
    post1,
    amaraId,
    'Weekend availability open in Victoria Island & Lekki Phase 1. Reminder: all bookings must go through AegisNG verified check-in with live safety link active. Stay safe everyone.',
    '',
    'POST',
    null,
    null,
    'Victoria Island, Eti-Osa, Lagos',
    0,
    minsAgo(180)
  );

  await await insertPost.run(
    post2,
    zuriId,
    'Just completed my quarterly screening at Clina-Lancet Wuse II. Love that we can verify health pass validity without exposing private medical files.',
    '',
    'POST',
    null,
    null,
    'Wuse II, Abuja FCT',
    0,
    minsAgo(110)
  );

  await await insertPost.run(
    post3,
    amaraId,
    'Hosting a private safety & consent workshop + Lagos-to-Abuja verified community mixer next Friday with @zuri_wuse2. Verified 18+ members only.',
    '',
    'COLLAB',
    null,
    zuriId,
    'Lekki Phase 1, Lagos',
    0,
    minsAgo(65)
  );

  await await insertPost.run(
    post4,
    tolaId,
    'New on AegisNG from Port Harcourt GRA! Waiting on my NIN verification badge to clear. Already set up my 2 trusted emergency contacts and Silent Duress PIN.',
    '',
    'POST',
    null,
    null,
    'New GRA Phase 2, Port Harcourt, Rivers',
    0,
    minsAgo(35)
  );

  await await insertPost.run(
    post5,
    amaraId,
    '',
    '',
    'REPOST',
    post2,
    null,
    '',
    0,
    minsAgo(20)
  );

  // Likes
  const insertLike = { run: (...args) => db.run('INSERT INTO post_likes (user_id, post_id, created_at) VALUES (?, ?, ?)', ...args) };
  await await insertLike.run(tundeId, post1, minsAgo(140));
  await await insertLike.run(zuriId, post1, minsAgo(120));
  await await insertLike.run(amaraId, post2, minsAgo(90));
  await await insertLike.run(tundeId, post3, minsAgo(50));

  // Nested Comments & Infinite-Depth Replies demo thread
  const insertComment = { run: (...args) => db.run(`
    INSERT INTO post_comments (id, post_id, parent_comment_id, author_id, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertComment.run('cmt-1', post1, null, zuriId, 'Love that you insist on live check-ins for every single booking. Sets the right standard for Lagos.', minsAgo(150));
  await await insertComment.run('cmt-2', post1, 'cmt-1', amaraId, '100%! Once people see how fast the live safety link works, verified clients actually prefer it.', minsAgo(135));
  await await insertComment.run('cmt-3', post1, 'cmt-2', tundeId, 'Can confirm from the client side — clear expectations and verified profiles make everyone feel respected.', minsAgo(125));
  await await insertComment.run('cmt-4', post3, null, tolaId, 'Count me in if you stream a Q&A for Port Harcourt members too!', minsAgo(45));
  await db.run('INSERT INTO comment_likes (user_id, comment_id, created_at) VALUES (?, ?, ?)', amaraId, 'cmt-1', minsAgo(140));
  await db.run('INSERT INTO comment_likes (user_id, comment_id, created_at) VALUES (?, ?, ?)', zuriId, 'cmt-2', minsAgo(130));

  // Direct Messages
  const insertMsg = { run: (...args) => db.run(`
    INSERT INTO messages (id, sender_id, recipient_id, body, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertMsg.run(generateId(), tundeId, amaraId, 'Hi Amara, saw your verified availability for VI this evening. I already completed my passport KYC.', 1, minsAgo(95));
  await await insertMsg.run(generateId(), amaraId, tundeId, 'Hi Tunde! Thanks for being verified. I confirmed our Eko Hotel lounge booking — I will activate my live safety check-in on arrival.', 1, minsAgo(80));
  await await insertMsg.run(generateId(), zuriId, amaraId, 'Loved collaborating on the Lagos-Abuja safety post! Let us sync on the guest list.', 0, minsAgo(25));

  // Notifications for Amara
  const insertNotif = { run: (...args) => db.run(`
    INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertNotif.run(generateId(), amaraId, tolaId, 'SUBSCRIBE', 'New Subscriber', 'Tola B. (@tola_gra) subscribed to your profile.', tolaId, 0, minsAgo(120));
  await await insertNotif.run(generateId(), amaraId, tundeId, 'LIKE', 'Post Liked', 'Tunde K. (@tunde_ikoyi) liked your collab post.', post3, 0, minsAgo(50));
  await await insertNotif.run(generateId(), amaraId, zuriId, 'MESSAGE', 'New Message', 'Zuri A. (@zuri_wuse2) sent you a direct message.', zuriId, 0, minsAgo(25));
  await await insertNotif.run(generateId(), amaraId, tundeId, 'APPOINTMENT', 'Appointment Confirmed', 'Verified booking in Victoria Island, Lagos is ready for Check-In.', 'appt-demo-001', 1, minsAgo(15));

  // KYC records
  const insertKyc = { run: (...args) => db.run(`
    INSERT INTO kyc_submissions (
      id, user_id, document_type, document_hash, document_last4,
      selfie_liveness_token, consent_ndpa_at, provider_ref, status, submitted_at, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertKyc.run(generateId(), amaraId, 'NIN', hashDocumentNumber('NIN', '12345678901'), '8901', 'liveness_pass_001', now, 'prembly_sandbox_amara', 'VERIFIED', now, now);
  await await insertKyc.run(generateId(), tundeId, 'INTL_PASSPORT', hashDocumentNumber('INTL_PASSPORT', 'A09876543'), '6543', 'liveness_pass_002', now, 'prembly_sandbox_tunde', 'VERIFIED', now, now);
  await await insertKyc.run(generateId(), zuriId, 'NIN', hashDocumentNumber('NIN', '99887766554'), '6554', 'liveness_pass_003', now, 'prembly_sandbox_zuri', 'VERIFIED', now, now);

  // Trusted Contacts
  const insertContact = { run: (...args) => db.run(`
    INSERT INTO trusted_contacts (
      id, user_id, name, relationship, phone, channel_sms, channel_whatsapp, is_primary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertContact.run(generateId(), amaraId, 'Chidinma Okafor', 'Sister', '+2348023334455', 1, 1, 1, now);
  await await insertContact.run(generateId(), amaraId, 'Kemi Adeyemi', 'Trusted Friend', '+2348189990011', 1, 1, 0, now);
  await await insertContact.run(generateId(), tundeId, 'Femi Balogun', 'Brother', '+2348062223344', 1, 1, 1, now);

  // Phase 2 Ready Health Passes
  const screenedAt = daysAgo(10);
  const expiresAt = new Date(Date.now() + 80 * 24 * 60 * 60 * 1000).toISOString();
  await db.run(`
    INSERT INTO health_passes (id, user_id, lab_id, pass_token, status, screened_at, expires_at)
    VALUES (?, ?, ?, ?, 'VALID', ?, ?)
  `, generateId(), amaraId, 'lab-lagos-1', 'HP-NG-84920A', screenedAt, expiresAt);
  await db.run(`
    INSERT INTO health_passes (id, user_id, lab_id, pass_token, status, screened_at, expires_at)
    VALUES (?, ?, ?, ?, 'VALID', ?, ?)
  `, generateId(), zuriId, 'lab-abuja-1', 'HP-NG-55210Z', daysAgo(4), expiresAt);

  // Upcoming confirmed appointment
  const start = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  await db.run(`
    INSERT INTO appointments (
      id, provider_id, client_id, scheduled_start, duration_minutes, area, venue_note,
      checkin_interval_minutes, status, share_token, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?)
  `, 
    'appt-demo-001',
    amaraId,
    tundeId,
    start,
    90,
    'Victoria Island, Lagos',
    'Eko Hotel Lobby — Lounge Wing',
    30,
    'safe-demo-vi-001',
    now
  );

  // Seed NGN Wallets & Transactions
  const insertWallet = { run: (...args) => db.run(`
    INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, bank_name, account_last4, account_name, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertWallet.run(amaraId, 245000, 65000, 'GTBank', '4821', 'Amara V.', now);
  await await insertWallet.run(tundeId, 180000, 0, 'Zenith Bank', '9014', 'Tunde K.', now);
  await await insertWallet.run(zuriId, 310000, 40000, 'Kuda Bank', '3302', 'Zuri A.', now);

  const insertTx = { run: (...args) => db.run(`
    INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...args) };
  await await insertTx.run(generateId(), amaraId, 'ESCROW_HOLD', 65000, 'PENDING', 'AEG-ESC-9012', 'Collab & meetup escrow — Victoria Island', 'Safety Escrow', minsAgo(40));
  await await insertTx.run(generateId(), amaraId, 'ESCROW_RELEASE', 120000, 'COMPLETED', 'AEG-REL-8841', 'Completed creator collab — Lekki Phase 1', 'Safety Escrow', daysAgo(2));
  await await insertTx.run(generateId(), amaraId, 'WITHDRAWAL', 80000, 'COMPLETED', 'AEG-WDR-8720', 'Payout to GTBank •••• 4821', 'NIP Bank Transfer', daysAgo(5));
  await await insertTx.run(generateId(), amaraId, 'DEPOSIT', 50000, 'COMPLETED', 'AEG-DEP-8615', 'Wallet top-up via Virtual Account', 'Bank Transfer', daysAgo(9));
  await await insertTx.run(generateId(), tundeId, 'DEPOSIT', 200000, 'COMPLETED', 'AEG-DEP-9001', 'Wallet top-up via Zenith NIP', 'Bank Transfer', daysAgo(3));
}
