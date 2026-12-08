import { scanForOrgAvatars } from './avatarShapes';
export interface User {
  id: string;
  email: string;
  phone: string;
  role: 'provider' | 'client' | 'admin';
  sex?: 'male' | 'female';
  display_alias: string;
  username: string;
  username_change_count: number;
  city: string;
  precise_location: string;
  bio: string;
  avatar_url: string;
  avatar_shape?: 'auto' | 'circle' | 'square';
  banner_url: string;
  show_location_on_posts?: number;
  show_subscriptions_public?: number;
  show_subscribers_public?: number;
  show_subscribing_public?: number;
  subscription_price_ngn?: number;
  dob: string;
  kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  safety_pins_configured?: boolean;
  is_organization?: boolean | number;
  org_verified?: boolean | number;
  org_name?: string;
  org_registration_number?: string;
  org_status?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  affiliated_org?: AffiliatedOrg | null;
  verified_at?: string | null;
  allow_tags?: number;
  message_privacy?: 'everyone' | 'following' | 'verified';
  created_at: string;
}

export interface AffiliatedOrg {
  id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  role_label?: string;
}

export interface AffiliateMember {
  id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  bio: string;
  kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  org_verified?: boolean;
  role?: string;
  role_label?: string;
  is_following?: boolean;
}

const memoryCache = new Map<string, { data: unknown; ts: number }>();

export function getCached<T>(key: string, maxAgeMs = 15 * 60_000): T | null {
  const entry = memoryCache.get(key);
  if (entry) {
    if (Date.now() - entry.ts <= maxAgeMs) return entry.data as T;
    memoryCache.delete(key);
  }
  try {
    const raw = localStorage.getItem(`boo_cache:${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; ts: number };
    if (!parsed || Date.now() - parsed.ts > maxAgeMs) {
      localStorage.removeItem(`boo_cache:${key}`);
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCached(key: string, data: unknown): void {
  const entry = { data, ts: Date.now() };
  memoryCache.set(key, entry);
  try {
    const json = JSON.stringify(entry);
    if (json.length <= 260_000) {
      localStorage.setItem(`boo_cache:${key}`, json);
    }
  } catch {
    // ignore quota errors
  }
}

export interface KycSubmission {
  id: string;
  document_type: string;
  document_last4: string;
  provider_ref: string;
  status: string;
  submitted_at: string;
  reviewed_at: string | null;
}

export interface HealthPass {
  pass_token: string;
  status: 'VALID' | 'EXPIRED' | 'REVOKED';
  screened_at: string;
  expires_at: string;
  lab_name: string;
  lab_city?: string;
}

export interface ProfileSummary {
  id: string;
  role: 'provider' | 'client';
  display_alias: string;
  username: string;
  username_change_count: number;
  city: string;
  precise_location: string;
  bio: string;
  avatar_url: string;
  avatar_shape?: 'auto' | 'circle' | 'square';
  kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  health_pass_status?: string | null;
  health_pass_expires_at?: string | null;
  health_lab_name?: string | null;
  subscribers_count?: number;
  subscription_price_ngn?: number;
  is_subscribed?: number | boolean;
  org_verified?: boolean;
  affiliated_org?: AffiliatedOrg | null;
  followers_count?: number;
  is_following?: boolean;
  follows_me?: boolean;
  created_at?: string;
}

export interface PostMediaItem {
  type: 'image' | 'video';
  url: string;
  isGif?: boolean;
  poster?: string;
}

export interface PollOption {
  id: string;
  label: string;
  image_url?: string;
  votes: number;
  pct: number;
}

export interface PostPoll {
  options: PollOption[];
  total_votes: number;
  my_vote: string | null;
  ends_at: string;
  is_ended: boolean;
}

export interface FeedPost {
  id: string;
  author_id: string;
  author_alias: string;
  author_username: string;
  author_avatar: string;
  author_kyc: string;
  author_location: string;
  content: string;
  media_url: string;
  media_items?: PostMediaItem[];
  media_layout?: 'grid' | 'carousel';
  poll?: PostPoll | null;
  post_type: 'POST' | 'REPOST' | 'COLLAB';
  original_post_id: string | null;
  quoted_post_id?: string | null;
  collab_user_id: string | null;
  collab_alias: string | null;
  collab_username: string | null;
  collab_avatar: string | null;
  collab_kyc: string | null;
  location_tag: string;
  views_count: number;
  edited_at?: string | null;
  created_at: string;
  likes_count: number;
  reposts_count: number;
  quotes_count?: number;
  comments_count: number;
  bookmarks_count?: number;
  liked_by_me: boolean;
  reposted_by_me: boolean;
  bookmarked_by_me?: boolean;
  tagged_users?: { id: string; display_alias: string; username: string }[];
  hashtags?: string[];
  thread_preview?: {
    id: string;
    post_id: string;
    author_id: string;
    author_alias: string;
    author_username: string;
    author_avatar: string;
    author_avatar_shape?: 'auto' | 'circle' | 'square';
    author_kyc: string;
    author_org_verified?: boolean;
    author_affiliated_org?: AffiliatedOrg | null;
    content: string;
    created_at: string;
    is_self_thread?: boolean;
    likes_count: number;
  } | null;
  thread_more_count?: number;
  subscribers_only?: boolean;
  is_locked?: boolean;
  unlock_price_ngn?: number;
  locked_media_summary?: { photos: number; videos: number } | null;
  author_org_verified?: boolean;
  author_is_following?: boolean;
  author_follows_me?: boolean;
  author_affiliated_org?: AffiliatedOrg | null;
  community?: { id: string; slug: string; name: string; avatar_url: string } | null;
  is_community_pinned?: boolean;
  is_pinned_to_profile?: boolean;
  link_preview?: PostLinkPreview | null;
  is_ai_generated?: boolean;
  paid_partnership?: boolean;
  reply_policy?: 'everyone' | 'verified' | 'following' | 'mentioned' | 'following_of_following' | string;
  media_sensitivity?: string[];
  quoted_post?: Omit<FeedPost, 'original_post' | 'quoted_post' | 'likes_count' | 'reposts_count' | 'quotes_count' | 'comments_count' | 'bookmarks_count' | 'liked_by_me' | 'reposted_by_me' | 'bookmarked_by_me'> | null;
  original_post: Omit<FeedPost, 'original_post' | 'likes_count' | 'reposts_count' | 'quotes_count' | 'comments_count' | 'bookmarks_count' | 'liked_by_me' | 'reposted_by_me' | 'bookmarked_by_me'> | null;
}

export type RepeatRule = 'once' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface PostDraft {
  id: string;
  user_id: string;
  status: 'DRAFT' | 'SCHEDULED' | 'PAUSED' | 'PUBLISHED' | 'FAILED';
  content: string;
  thread_items: Array<{ content?: string } | string>;
  media_items: PostMediaItem[];
  media_layout: 'grid' | 'carousel';
  poll?: { question?: string; options?: string[]; durationHours?: number } | null;
  location_tag?: string;
  subscribers_only?: boolean;
  community_id?: string | null;
  reply_to_post_id?: string | null;
  reply_to_username?: string | null;
  quoted_post_id?: string | null;
  scheduled_for?: string | null;
  repeat_rule: RepeatRule;
  published_post_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExternalLinkPreview {
  kind: 'link';
  url: string;
  domain: string;
  title: string;
  description?: string | null;
  image?: string | null;
}

export type PostLinkPreview =
  | {
      kind: 'group' | 'community';
      id: string;
      code: string;
      title: string;
      description: string;
      avatarUrl: string;
      memberCount: number;
    }
  | ExternalLinkPreview
  | {
      kind: 'market_chart';
      symbol: string;
      mode: 'chart' | 'compact' | 'suppressed';
    }
  | {
      kind: 'suppressed';
    };

export interface CommunitySummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  avatar_url: string;
  banner_url?: string;
  creator_id: string;
  join_mode: 'open' | 'restricted';
  rules: string[];
  member_count: number;
  is_disabled?: boolean;
  only_mods_post?: boolean;
  my_role?: 'admin' | 'moderator' | 'member' | null;
  my_status?: 'active' | 'pending' | 'banned' | null;
  created_at: string;
}

export interface GroupChatSummary {
  id: string;
  name: string;
  description: string;
  avatar_url: string;
  creator_id: string;
  invite_code: string;
  invite_enabled: boolean;
  disappearing_seconds: number;
  block_screenshots: boolean;
  rules?: string[];
  only_admins_send?: boolean;
  only_admins_pin?: boolean;
  allow_member_invites?: boolean;
  is_disabled?: boolean;
  my_role: 'admin' | 'moderator' | 'member';
  my_muted: boolean;
  member_count: number;
  member_avatars?: Array<{ id: string; display_alias: string; avatar_url: string }>;
  typing_users?: Array<{ user_id: string; display_alias: string; avatar_url?: string }>;
  last_message?: { text: string; sender_alias: string; created_at: string } | null;
  created_at: string;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
}

export interface MessageReactionDetail {
  user_id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  kyc_status?: string;
  org_verified?: boolean;
  emoji: string;
  created_at: string;
  is_me: boolean;
}

export interface GroupMessageSeenUser {
  user_id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  seen_at: string;
}

export interface GroupChatPoll {
  question: string;
  options: Array<{ label: string; count: number; pct: number }>;
  totalVotes: number;
  myVoteIndex: number | null;
}

export interface GroupChatMessage {
  id: string;
  group_id: string;
  sender_id: string;
  sender_alias: string;
  sender_username: string;
  sender_avatar: string;
  sender_avatar_shape?: 'auto' | 'circle' | 'square';
  sender_kyc?: string;
  sender_org_verified?: boolean;
  content: string;
  media_url: string;
  media_type: 'text' | 'image' | 'video' | 'gif' | 'voice' | 'poll';
  reply_to_id?: string | null;
  reply_to?: { id: string; sender_alias: string; content: string; media_type: string } | null;
  is_pinned: boolean;
  pinned_at?: string | null;
  expires_at?: string | null;
  edited_at?: string | null;
  deleted_for_everyone?: boolean;
  reactions?: MessageReaction[];
  seen_count?: number;
  seen_by?: GroupMessageSeenUser[];
  poll?: GroupChatPoll | null;
  created_at: string;
}

export interface CustomEmoji {
  id: string;
  shortcode: string;
  image_url: string;
  is_animated: boolean;
  creator_id: string;
  community_id?: string | null;
  created_at: string;
}

export interface ProfileReplyItem {
  id: string;
  post_id: string;
  parent_comment_id: string | null;
  content: string;
  views_count?: number;
  replies_count?: number;
  created_at: string;
  post_content: string;
  post_author_alias: string;
  post_author_username: string;
  likes_count: number;
  liked_by_me?: boolean;
  bookmarked_by_me?: boolean;
}

export interface PostComment {
  id: string;
  post_id: string;
  parent_comment_id: string | null;
  author_id: string;
  author_alias: string;
  author_username: string;
  author_avatar: string;
  author_kyc: string;
  author_org_verified?: boolean;
  author_affiliated_org?: AffiliatedOrg | null;
  content: string;
  media_items?: PostMediaItem[];
  views_count?: number;
  created_at: string;
  likes_count: number;
  bookmarks_count?: number;
  liked_by_me: boolean;
  bookmarked_by_me?: boolean;
  post_author_alias?: string;
  post_author_username?: string;
  post_content?: string;
}

export interface FullProfileResponse {
  profile: {
    id: string;
    role: string;
    display_alias: string;
    username: string;
    username_change_count: number;
    city: string;
    precise_location: string;
    bio: string;
    avatar_url: string;
    banner_url: string;
    show_subscriptions_public?: number;
    show_subscribers_public?: number;
    show_subscribing_public?: number;
    subscription_price_ngn?: number;
    kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
    is_organization?: boolean;
    org_verified?: boolean;
    org_name?: string;
    org_registration_number?: string;
    org_status?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
    verified_at?: string | null;
    created_at: string;
    subscribers_count: number;
    subscribing_count: number;
    is_subscribed: boolean;
    followers_count?: number;
    following_count?: number;
    is_following?: boolean;
    follows_me?: boolean;
    is_organization_account?: boolean;
    website_url?: string;
    profile_links?: Array<{ label?: string; url: string }>;
    avatar_shape?: 'auto' | 'circle' | 'square';
    pinned_post_id?: string | null;
    featured_community?: { id: string; slug: string; name: string; description: string; avatar_url: string; member_count: number } | null;
    known_followers_count?: number;
    known_followers?: Array<{ id: string; display_alias: string; username: string; avatar_url: string }>;
    post_notification_mode?: 'off' | 'all_posts' | 'posts_and_replies';
    affiliated_org?: AffiliatedOrg | null;
    affiliates?: AffiliateMember[];
    health_pass: HealthPass | null;
    username_history: { old_username: string; new_username: string; changed_at: string }[];
  };
  posts: FeedPost[];
  replies: ProfileReplyItem[];
  reposts: FeedPost[];
  collabs: FeedPost[];
  likes: FeedPost[];
}

export interface NotificationItem {
  id: string;
  user_id?: string;
  type:
    | 'FOLLOW'
    | 'SUBSCRIBE'
    | 'LIKE'
    | 'REPOST'
    | 'COLLAB'
    | 'TAG'
    | 'COMMENT'
    | 'REPLY'
    | 'MESSAGE'
    | 'APPOINTMENT'
    | 'SAFETY'
    | 'POST'
    | 'DRAFT_REMINDER'
    | 'DM_DRAFT_REMINDER'
    | 'SCHEDULED_POST_UPCOMING'
    | 'SCHEDULED_POST_PUBLISHED';
  title: string;
  body: string;
  target_id: string | null;
  is_read: number;
  created_at: string;
  actor_id: string | null;
  actor_alias: string | null;
  actor_username: string | null;
  actor_avatar: string | null;
  actor_kyc: string | null;
  actor_org_verified?: boolean | number;
  actor_affiliated_org?: AffiliatedOrg | null;
}

export interface GroupedNotification {
  group_id: string;
  kind: 'POST_BELL_GROUP' | 'TARGET_GROUP' | 'ACTOR_MULTI_LIKE' | 'SINGLE';
  type: NotificationItem['type'];
  ids: string[];
  actors: Array<{
    id: string | null;
    display_alias: string;
    username: string;
    avatar_url: string;
    kyc_status: string;
    org_verified: boolean;
    affiliated_org?: AffiliatedOrg | null;
  }>;
  actor_count: number;
  total_count: number;
  target_id: string | null;
  target_ids: string[];
  title?: string;
  snippet: string;
  is_read: number;
  created_at: string;
}

export interface MessageThread {
  peer: {
    id: string;
    role?: string;
    display_alias: string;
    username: string;
    avatar_url: string;
    kyc_status: string;
    org_verified?: boolean | number;
    affiliated_org?: AffiliatedOrg | null;
    precise_location: string;
    last_active_at?: string | null;
  };
  lastMessage: string;
  lastAt: string;
  unreadCount: number;
  peer_typing?: boolean;
}

export interface EscrowPayment {
  id: string;
  reference: string;
  payer_id: string;
  recipient_id: string;
  amount_ngn: number;
  note: string;
  message_id: string | null;
  status: 'HELD' | 'DELIVERED' | 'RELEASED' | 'DISPUTED' | 'REFUNDED';
  dispute_reason: string;
  created_at: string;
  delivered_at: string | null;
  released_at: string | null;
  disputed_at: string | null;
  resolved_at: string | null;
}

export interface DirectMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  media_type?: 'text' | 'image' | 'video' | 'voice' | 'payment' | 'shared_post';
  media_data?: string;
  duration_sec?: number | null;
  reply_to_id?: string | null;
  reply_to?: {
    id: string;
    sender_id: string;
    body: string;
    media_type: string;
  } | null;
  edited_at?: string | null;
  deleted_for_everyone?: boolean;
  is_read: number;
  is_pinned?: boolean;
  expires_at?: string | null;
  reactions?: MessageReaction[];
  created_at: string;
  escrow?: EscrowPayment | null;
}

export interface TrustedContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  channel_sms: number;
  channel_whatsapp: number;
  is_primary: number;
}

export interface Appointment {
  id: string;
  provider_id: string;
  client_id: string;
  provider_alias: string;
  provider_kyc: string;
  client_alias: string;
  client_kyc: string;
  scheduled_start: string;
  duration_minutes: number;
  area: string;
  venue_note: string;
  checkin_interval_minutes: number;
  status: 'REQUESTED' | 'CONFIRMED' | 'CHECKED_IN' | 'OVERDUE' | 'COMPLETED' | 'CANCELLED' | 'SOS_ACTIVE';
  share_token: string;
  checked_in_at: string | null;
  last_safe_ping_at: string | null;
  next_checkin_due_at: string | null;
  checked_out_at: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_ping_at: string | null;
}

export interface SosAlert {
  id: string;
  appointment_id: string | null;
  trigger_type: 'MANUAL_PANIC' | 'SILENT_DURESS' | 'MISSED_CHECKIN';
  status: 'ACTIVE' | 'RESOLVED' | 'FALSE_ALARM';
  lat: number | null;
  lng: number | null;
  message: string;
  triggered_at: string;
  resolved_at: string | null;
}

export interface NotificationLog {
  id: string;
  contact_name: string;
  contact_phone: string;
  channel: 'SMS' | 'WHATSAPP';
  provider: string;
  payload: string;
  delivery_status: string;
  sent_at: string;
}

export interface LocationPing {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  battery_pct: number | null;
  source: string;
  recorded_at: string;
}

const LEGACY_TOKEN_KEY = 'aegis_ng_token';
const ACCOUNTS_KEY = 'boo_saved_accounts';
export const MAX_SAVED_ACCOUNTS = 10;

// Short-lived access token lives strictly in JS memory (never persisted to localStorage or plaintext Preferences)
let memoryAccessToken: string | null = null;
// In-memory maps of accountId -> tokens for active session switching & Reply-As (never written to localStorage)
const memoryAccountRefreshTokens = new Map<string, string>();
const memoryAccountAccessTokens = new Map<string, string>();
const inflightAccountRefreshes = new Map<string, Promise<string | null>>();
let pendingStorageWrite: Promise<void> = Promise.resolve();
let inflightHydration: Promise<void> | null = null;

interface BooSecureStoragePluginInterface {
  get(opts: { key: string }): Promise<{ value: string | null }>;
  set(opts: { key: string; value: string }): Promise<void>;
  remove(opts: { key: string }): Promise<void>;
  clear(): Promise<void>;
}

let cachedSecureStoragePromise: Promise<BooSecureStoragePluginInterface | null> | null = null;

function getNativeSecureStorage(): Promise<BooSecureStoragePluginInterface | null> {
  if (!cachedSecureStoragePromise) {
    cachedSecureStoragePromise = (async () => {
      try {
        const { Capacitor, registerPlugin } = await import('@capacitor/core');
        if (!Capacitor.isNativePlatform()) return null;
        const raw = registerPlugin<BooSecureStoragePluginInterface>('BooSecureStorage');
        // Wrap the Capacitor Proxy in a plain object so Promise resolution never invokes raw.then()
        return {
          get: (opts) => raw.get(opts),
          set: (opts) => raw.set(opts),
          remove: (opts) => raw.remove(opts),
          clear: () => raw.clear(),
        };
      } catch {
        return null;
      }
    })();
  }
  return cachedSecureStoragePromise;
}

async function getLegacyNativePrefs() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const { Preferences } = await import('@capacitor/preferences');
    return {
      get: (opts: { key: string }) => Preferences.get(opts),
      remove: (opts: { key: string }) => Preferences.remove(opts),
    };
  } catch {
    return null;
  }
}

export function getStoredToken(): string | null {
  return memoryAccessToken;
}

export interface SavedAccount {
  id: string;
  username: string;
  display_alias: string;
  avatar_url: string;
  kyc_status?: string;
  org_verified?: boolean;
  affiliated_org?: AffiliatedOrg | null;
  /** Kept optional for type compatibility; NEVER persisted to localStorage or plaintext storage. */
  token?: string;
}

export function getSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Strip any legacy plaintext `token` field if present on read
    return parsed
      .filter((a) => a && a.id && a.username)
      .map((a) => ({
        id: String(a.id),
        username: String(a.username),
        display_alias: String(a.display_alias || a.username),
        avatar_url: String(a.avatar_url || ''),
        kyc_status: a.kyc_status,
        org_verified: Boolean(a.org_verified),
        affiliated_org: a.affiliated_org || null,
      }))
      .slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
}

function persistSavedAccountsMetadata(accounts: SavedAccount[]) {
  try {
    // Only persist non-sensitive display metadata — NEVER persist tokens!
    const safeMeta = accounts.map(({ id, username, display_alias, avatar_url, kyc_status, org_verified, affiliated_org }) => ({
      id,
      username,
      display_alias,
      avatar_url,
      kyc_status,
      org_verified: Boolean(org_verified),
      affiliated_org: affiliated_org || null,
    }));
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(safeMeta));
  } catch {
    // Ignore storage quota errors
  }
}

let activeUserId: string | null = null;

export function setSessionCredentials(accessToken: string | null, refreshToken?: string | null, userId?: string | null) {
  memoryAccessToken = accessToken || null;
  if (accessToken === null && (!userId || userId === activeUserId)) {
    activeUserId = null;
  } else if (accessToken && userId) {
    activeUserId = userId;
  }
  if (userId) {
    if (accessToken) {
      memoryAccountAccessTokens.set(userId, accessToken);
    } else {
      memoryAccountAccessTokens.delete(userId);
    }
    if (refreshToken) {
      memoryAccountRefreshTokens.set(userId, refreshToken);
    } else if (accessToken === null) {
      memoryAccountRefreshTokens.delete(userId);
    }
  }
  pendingStorageWrite = pendingStorageWrite
    .then(async () => {
      const store = await getNativeSecureStorage();
      if (!store) return;
      if (refreshToken) {
        await store.set({ key: 'active_refresh_token', value: refreshToken }).catch(() => {});
        if (userId) {
          await store.set({ key: `account_rt_${userId}`, value: refreshToken }).catch(() => {});
        }
      } else if (accessToken === null) {
        await store.remove({ key: 'active_refresh_token' }).catch(() => {});
      }
    })
    .catch(() => {});
}

export function setStoredToken(token: string | null) {
  memoryAccessToken = token || null;
  if (!token) {
    try {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
    void getNativeSecureStorage().then((store) => store?.remove({ key: 'active_refresh_token' }).catch(() => {}));
  }
}

export function upsertSavedAccount(user: User, _token?: string | null, refreshToken?: string | null): SavedAccount[] {
  const existing = getSavedAccounts().filter((a) => a.id !== user.id);
  const entry: SavedAccount = {
    id: user.id,
    username: user.username,
    display_alias: user.display_alias,
    avatar_url: user.avatar_url || '',
    kyc_status: user.kyc_status,
    org_verified: Boolean(user.org_verified),
    affiliated_org: user.affiliated_org || null,
  };
  const next = [entry, ...existing].slice(0, MAX_SAVED_ACCOUNTS);
  persistSavedAccountsMetadata(next);
  if (refreshToken) {
    memoryAccountRefreshTokens.set(user.id, refreshToken);
    void getNativeSecureStorage().then((store) =>
      store?.set({ key: `account_rt_${user.id}`, value: refreshToken }).catch(() => {})
    );
  }
  return next;
}

export function removeSavedAccount(userId: string): SavedAccount[] {
  const next = getSavedAccounts().filter((a) => a.id !== userId);
  persistSavedAccountsMetadata(next);
  memoryAccountRefreshTokens.delete(userId);
  void getNativeSecureStorage().then((store) =>
    store?.remove({ key: `account_rt_${userId}` }).catch(() => {})
  );
  return next;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function buildUrl(path: string) {
  return path.startsWith('/') && API_BASE ? `${API_BASE}${path}` : path;
}

export async function refreshAccessToken(
  explicitRefreshToken?: string | null,
  accountUserId?: string | null,
  setActive = true
): Promise<string | null> {
  const inflightKey = accountUserId || activeUserId || '__active__';
  if (!explicitRefreshToken) {
    const existing = inflightAccountRefreshes.get(inflightKey);
    if (existing) {
      const token = await existing.catch(() => null);
      if (token && setActive && accountUserId) {
        setSessionCredentials(token, memoryAccountRefreshTokens.get(accountUserId) || null, accountUserId);
      }
      return token;
    }
  }

  let task: Promise<string | null> | null = null;
  task = (async () => {
    try {
      await pendingStorageWrite.catch(() => {});
      const targetId = accountUserId || activeUserId || null;
      let rt = explicitRefreshToken || (targetId ? memoryAccountRefreshTokens.get(targetId) || null : null);
      const store = await getNativeSecureStorage();
      if (!rt && store) {
        const key = accountUserId ? `account_rt_${accountUserId}` : 'active_refresh_token';
        const res = await store.get({ key }).catch(() => ({ value: null }));
        rt = res?.value || null;
        if (!rt && !accountUserId && activeUserId) {
          const acctRes = await store.get({ key: `account_rt_${activeUserId}` }).catch(() => ({ value: null }));
          rt = acctRes?.value || null;
        }
      }

      const res = await fetch(buildUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Boo-Platform': store ? 'android' : 'web',
        },
        body: JSON.stringify({
          ...(rt ? { refreshToken: rt } : {}),
          ...(targetId ? { accountUserId: targetId } : {}),
          setActive,
        }),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      if (data?.token) {
        if (accountUserId && data?.user?.id && String(data.user.id) !== accountUserId) {
          return null;
        }
        const resolvedUserId = accountUserId || data?.user?.id || activeUserId || null;
        if (setActive) {
          setSessionCredentials(data.token, data.refreshToken || null, resolvedUserId);
        } else if (resolvedUserId) {
          memoryAccountAccessTokens.set(resolvedUserId, String(data.token));
          if (data.refreshToken) {
            memoryAccountRefreshTokens.set(resolvedUserId, String(data.refreshToken));
            if (store) {
              pendingStorageWrite = pendingStorageWrite
                .then(() => store.set({ key: `account_rt_${resolvedUserId}`, value: String(data.refreshToken) }).catch(() => {}))
                .catch(() => {});
            }
          }
        }
        return String(data.token);
      }
      return null;
    } catch {
      return null;
    } finally {
      if (!explicitRefreshToken && inflightAccountRefreshes.get(inflightKey) === task) {
        inflightAccountRefreshes.delete(inflightKey);
      }
    }
  })();

  if (!explicitRefreshToken) inflightAccountRefreshes.set(inflightKey, task);
  return task;
}

export async function getAccountAccessToken(accountId: string): Promise<string | null> {
  const cached = memoryAccountAccessTokens.get(accountId);
  if (cached) return cached;
  return refreshAccessToken(null, accountId, false);
}

export async function refreshAccountAccessToken(accountId: string): Promise<string | null> {
  memoryAccountAccessTokens.delete(accountId);
  return refreshAccessToken(null, accountId, false);
}

export async function switchToSavedAccount(accountId: string): Promise<boolean> {
  const fresh = await refreshAccessToken(null, accountId, true);
  if (fresh) return true;
  const cached = memoryAccountAccessTokens.get(accountId);
  if (cached) {
    const knownRt = memoryAccountRefreshTokens.get(accountId) || null;
    setSessionCredentials(cached, knownRt, accountId);
    if (!knownRt) {
      void getNativeSecureStorage().then((store) => store?.remove({ key: 'active_refresh_token' }).catch(() => {}));
    }
    return true;
  }
  return false;
}

export async function logoutSession(userId?: string | null): Promise<void> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const store = await getNativeSecureStorage();
    const rt = store
      ? (await store.get({ key: userId ? `account_rt_${userId}` : 'active_refresh_token' }).catch(() => ({ value: null })))?.value
      : (userId ? memoryAccountRefreshTokens.get(userId) : null);
    await fetch(buildUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(memoryAccessToken ? { Authorization: `Bearer ${memoryAccessToken}` } : {}),
      },
      body: JSON.stringify({
        ...(rt ? { refreshToken: rt } : {}),
        ...(userId ? { accountUserId: userId } : {}),
      }),
    }).catch(() => {});
  } finally {
    window.clearTimeout(timer);
    setSessionCredentials(null, null, userId || null);
  }
}

/**
 * Startup session hydration & one-time legacy plaintext credential migration:
 * 1. Detects any legacy `aegis_ng_token` or `boo_saved_accounts[].token` in localStorage / Preferences.
 * 2. Exchanges valid legacy token via POST /api/auth/migrate-session into Keystore / HttpOnly cookie.
 * 3. Permanently scrubs all plaintext tokens from localStorage and Capacitor Preferences.
 * 4. Otherwise restores session via POST /api/auth/refresh (Keystore on Android / HttpOnly cookie on Web).
 */
export function hydrateStoredToken(): Promise<void> {
  if (inflightHydration) return inflightHydration;
  inflightHydration = (async () => {
  try {
    const store = await getNativeSecureStorage();
    const legacyPrefs = await getLegacyNativePrefs();

    // 1. Check for legacy plaintext token
    let legacyToken: string | null = null;
    try {
      legacyToken = localStorage.getItem(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
    if (!legacyToken && legacyPrefs) {
      const { value } = await legacyPrefs.get({ key: LEGACY_TOKEN_KEY }).catch(() => ({ value: null }));
      legacyToken = value || null;
    }

    // Also scrub any plaintext `.token` fields from legacy boo_saved_accounts
    try {
      const rawAccts = localStorage.getItem(ACCOUNTS_KEY);
      if (rawAccts && rawAccts.includes('"token"')) {
        const parsed = JSON.parse(rawAccts);
        if (Array.isArray(parsed)) {
          if (store) {
            for (const a of parsed) {
              if (a?.id && a?.token) {
                try {
                  const mig = await fetch(buildUrl('/api/auth/migrate-session'), {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json', 'X-Boo-Platform': 'android' },
                    body: JSON.stringify({ legacyToken: a.token }),
                  });
                  if (mig.ok) {
                    const mData = await mig.json().catch(() => ({}));
                    if (mData?.refreshToken) {
                      await store.set({ key: `account_rt_${a.id}`, value: mData.refreshToken }).catch(() => {});
                    }
                  }
                } catch {
                  // ignore individual account migration failure
                }
              }
            }
          }
          persistSavedAccountsMetadata(getSavedAccounts());
        }
      }
      if (legacyPrefs) {
        void legacyPrefs.remove({ key: ACCOUNTS_KEY }).catch(() => {});
      }
    } catch {
      // ignore
    }

    if (legacyToken) {
      try {
        const res = await fetch(buildUrl('/api/auth/migrate-session'), {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Boo-Platform': store ? 'android' : 'web',
          },
          body: JSON.stringify({ legacyToken }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.token) {
            setSessionCredentials(data.token, data.refreshToken || null, data.user?.id || null);
          }
        }
      } catch {
        // If offline or migration fails, fail securely without keeping plaintext
      } finally {
        try {
          localStorage.removeItem(LEGACY_TOKEN_KEY);
        } catch {
          // ignore
        }
        if (legacyPrefs) {
          void legacyPrefs.remove({ key: LEGACY_TOKEN_KEY }).catch(() => {});
        }
      }
      if (memoryAccessToken) return;
    }

    // 2. Normal startup: obtain short-lived in-memory access token via rotating refresh
    await refreshAccessToken();
  } catch {
    // Never trap startup in an endless loading screen
  } finally {
    inflightHydration = null;
  }
  })();
  return inflightHydration;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; idempotencyKey?: string; _retried?: boolean } = {}
): Promise<T> {
  const { method = 'GET', body, auth = true, idempotencyKey, _retried = false } = options;
  if (auth && !getStoredToken() && inflightHydration) {
    await inflightHydration.catch(() => {});
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  if (auth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const url = buildUrl(path);
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  // Automatic silent refresh & single retry when a short-lived 15-min access token expires
  if (res.status === 401 && auth && !_retried && !path.startsWith('/api/auth/')) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  scanForOrgAvatars(data);
  return data as T;
}

export class GeoPositionError extends Error {
  code: 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED';
  constructor(code: 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED', message: string) {
    super(message);
    this.code = code;
  }
}

export function getRealDevicePosition(): Promise<{ lat: number; lng: number; accuracy: number; source: 'GPS' }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new GeoPositionError('UNSUPPORTED', 'Device GPS geolocation is not supported by this browser.'));
      return;
    }

    const onSuccess = (pos: GeolocationPosition) => {
      resolve({
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
        accuracy: Math.round(pos.coords.accuracy || 15),
        source: 'GPS',
      });
    };

    const handleFinalError = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        reject(
          new GeoPositionError(
            'DENIED',
            'Location permission is blocked in your browser. Tap the lock/site icon in the address bar and allow Location.'
          )
        );
      } else if (err.code === err.TIMEOUT) {
        reject(
          new GeoPositionError(
            'TIMEOUT',
            'GPS fix timed out. Make sure Location Services is turned on and tap Allow GPS again.'
          )
        );
      } else {
        reject(
          new GeoPositionError(
            'UNAVAILABLE',
            'Device location is currently unavailable. Turn on GPS / Location Services on your device and retry.'
          )
        );
      }
    };

    // Stage 1: Real high-accuracy satellite/device GPS
    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          handleFinalError(err);
          return;
        }
        // Stage 2: Real device Wi-Fi / cell-tower geolocation (works indoors without fake/mock coordinates)
        navigator.geolocation.getCurrentPosition(onSuccess, handleFinalError, {
          enableHighAccuracy: false,
          timeout: 12000,
          maximumAge: 300000,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

export interface WalletInfo {
  user_id: string;
  available_balance_ngn: number;
  pending_balance_ngn: number;
  bank_name: string;
  account_last4: string;
  account_name: string;
  updated_at: string;
}

export interface WalletTransaction {
  id: string;
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'ESCROW_HOLD' | 'ESCROW_RELEASE' | 'ESCROW_REFUND' | 'TRANSFER_IN' | 'TRANSFER_OUT';
  amount_ngn: number;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  reference: string;
  description: string;
  channel: string;
  created_at: string;
}

export function formatNgn(amount: number): string {
  return `₦${Number(amount || 0).toLocaleString('en-NG')}`;
}

export function formatCompactNumber(n: number): string {
  const num = Number(n || 0);
  const trim = (v: number) => v.toFixed(1).replace(/\.0$/, '');
  if (num >= 999_950) return `${trim(num / 1_000_000)}M`;
  if (num >= 1_000) {
    const k = Math.floor(num / 100) / 10; // truncate (X-style): 1,999 -> 1.9K
    return k >= 1000 ? '1M' : `${trim(k)}K`;
  }
  return String(num);
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d`;
  return new Date(iso).toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getPublicOrigin(): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (
    !origin ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    origin.startsWith('capacitor://')
  ) {
    return (import.meta.env.VITE_PUBLIC_ORIGIN || 'https://booapp-gamma.vercel.app').replace(/\/+$/, '');
  }
  return origin;
}
