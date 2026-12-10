import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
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
  subscriptions_enabled?: boolean;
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

function scopedCacheKey(key: string): string {
  const uid = getAuthState()?.activeUserId || 'anon';
  return `${uid}:${key}`;
}

export function getCached<T>(key: string, maxAgeMs = 15 * 60_000): T | null {
  const fullKey = scopedCacheKey(key);
  const entry = memoryCache.get(fullKey);
  if (entry) {
    if (Date.now() - entry.ts <= maxAgeMs) return entry.data as T;
    memoryCache.delete(fullKey);
  }
  try {
    const raw = localStorage.getItem(`boo_cache:${fullKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; ts: number };
    if (!parsed || Date.now() - parsed.ts > maxAgeMs) {
      localStorage.removeItem(`boo_cache:${fullKey}`);
      return null;
    }
    memoryCache.set(fullKey, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

let cacheSweepScheduled = false;

function scheduleBooCacheHousekeeping(): void {
  if (cacheSweepScheduled || typeof window === 'undefined') return;
  cacheSweepScheduled = true;
  window.setTimeout(async () => {
    try {
      const entries: Array<{ key: string; timestamp_ms: number; byte_size: number; ttl_ms: number }> = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith('boo_cache:')) continue;
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        let ts = 0;
        try {
          const idx = raw.lastIndexOf('"ts":');
          if (idx !== -1) ts = Number.parseInt(raw.slice(idx + 5), 10) || 0;
        } catch {
          ts = 0;
        }
        entries.push({ key: k, timestamp_ms: ts, byte_size: raw.length * 2, ttl_ms: 15 * 60_000 });
      }
      if (entries.length >= 25) {
        const { booEngine } = await import('./engine');
        const plan = await booEngine.planCacheEviction(entries, 1_800_000, 48, Date.now());
        for (const k of plan.evict_keys) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // ignore housekeeping errors
    } finally {
      cacheSweepScheduled = false;
    }
  }, 400);
}

export function setCached(key: string, data: unknown): void {
  const fullKey = scopedCacheKey(key);
  const entry = { data, ts: Date.now() };
  memoryCache.set(fullKey, entry);
  try {
    const json = JSON.stringify(entry);
    if (json.length <= 260_000) {
      localStorage.setItem(`boo_cache:${fullKey}`, json);
      scheduleBooCacheHousekeeping();
    }
  } catch {
    // On quota exhaustion, schedule Boo Engine cache eviction and ignore cleanly
    scheduleBooCacheHousekeeping();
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
  original_comment_id?: string | null;
  quoted_comment_id?: string | null;
  original_comment?: PostComment | null;
  quoted_comment?: PostComment | null;
  collab_user_id: string | null;
  collab_alias: string | null;
  collab_username: string | null;
  collab_avatar: string | null;
  collab_kyc: string | null;
  author_avatar_shape?: 'circle' | 'square';
  collaborators?: Array<{
    id: string;
    username: string;
    display_alias: string;
    avatar_url: string;
    avatar_shape?: 'circle' | 'square';
    kyc_status?: string;
    org_verified?: boolean;
    affiliated_org?: AffiliatedOrg | null;
    is_following?: boolean;
  }>;
  location_tag: string;
  views_count: number;
  is_deleted?: boolean;
  deleted_at?: string;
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
  post_is_deleted?: boolean;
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
  poll?: PostPoll | null;
  views_count?: number;
  created_at: string;
  likes_count: number;
  bookmarks_count?: number;
  reposts_count?: number;
  liked_by_me: boolean;
  bookmarked_by_me?: boolean;
  reposted_by_me?: boolean;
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
    subscriptions_enabled?: boolean;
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
  collab_invite_status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | null;
  collab_draft_status?: string | null;
  collab_published_post_id?: string | null;
  collab_draft_content?: string | null;
  collab_draft_scheduled_for?: string | null;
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
  collab_invite_status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | null;
  collab_draft_status?: string | null;
  collab_published_post_id?: string | null;
  collab_draft_content?: string | null;
  collab_draft_scheduled_for?: string | null;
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
const KEY_ACTIVE_USER_ID = 'active_user_id';
const KEY_ACTIVE_REFRESH_TOKEN = 'active_refresh_token';
const accountRtKey = (userId: string) => `account_rt_${userId}`;
export const MAX_SAVED_ACCOUNTS = 10;

export type AuthState =
  | 'initializing'
  | 'restoring_session'
  | 'authenticated'
  | 'unauthenticated'
  | 'switching_account'
  | 'refreshing_session'
  | 'recoverable_error'
  | 'storage_error';

export interface AuthLifecycleSnapshot {
  state: AuthState;
  activeUserId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface SwitchAccountResult {
  ok: boolean;
  reason?:
    | 'ALREADY_SWITCHING'
    | 'MISSING_CREDENTIAL'
    | 'INVALID_SESSION'
    | 'ACCOUNT_MISMATCH'
    | 'NETWORK_ERROR'
    | 'STORAGE_ERROR';
  message?: string;
}

// Short-lived access token lives strictly in JS memory (never persisted to localStorage or plaintext Preferences)
let memoryAccessToken: string | null = null;
// In-memory maps of accountId -> tokens for active session switching & Reply-As (never written to localStorage)
const memoryAccountRefreshTokens = new Map<string, string>();
const memoryAccountAccessTokens = new Map<string, string>();
const inflightAccountRefreshes = new Map<string, { promise: Promise<RefreshOutcome>; setActive: boolean }>();
let pendingStorageWrite: Promise<void> = Promise.resolve();
let inflightHydration: Promise<void> | null = null;
let activeUserId: string | null = null;

let authSnapshot: AuthLifecycleSnapshot = {
  state: 'initializing',
  activeUserId: null,
  errorCode: null,
  errorMessage: null,
};
const authListeners = new Set<(snap: AuthLifecycleSnapshot) => void>();

function logAuthEvent(event: string, detail: Record<string, unknown> = {}) {
  try {
    // Privacy-safe structured diagnostics: never log tokens, passwords, or auth headers
    console.info('[BooAuth]', event, {
      ...detail,
      ts: new Date().toISOString(),
    });
  } catch {
    // ignore console errors in restricted environments
  }
}

function updateAuthState(
  state: AuthState,
  opts: { activeUserId?: string | null; errorCode?: string | null; errorMessage?: string | null } = {}
) {
  authSnapshot = {
    state,
    activeUserId: opts.activeUserId !== undefined ? opts.activeUserId : activeUserId,
    errorCode: opts.errorCode !== undefined ? opts.errorCode : null,
    errorMessage: opts.errorMessage !== undefined ? opts.errorMessage : null,
  };
  for (const listener of authListeners) {
    try {
      listener(authSnapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export function getAuthState(): AuthLifecycleSnapshot {
  return authSnapshot;
}

export function subscribeAuthState(listener: (snap: AuthLifecycleSnapshot) => void): () => void {
  authListeners.add(listener);
  try {
    listener(authSnapshot);
  } catch {
    // ignore
  }
  return () => {
    authListeners.delete(listener);
  };
}

export function markAuthAuthenticated(userId: string | null) {
  if (userId) activeUserId = userId;
  updateAuthState('authenticated', { activeUserId: userId || activeUserId });
}

interface BooSecureStoragePluginInterface {
  getStatus?(): Promise<{ available: boolean; status: string; message?: string }>;
  resetCorrupted?(): Promise<{ ok: boolean; status: string }>;
  get(opts: { key: string }): Promise<{ value: string | null; found?: boolean; status?: string }>;
  set(opts: { key: string; value: string }): Promise<{ ok?: boolean; status?: string } | void>;
  remove(opts: { key: string }): Promise<{ ok?: boolean; status?: string } | void>;
  clear(): Promise<{ ok?: boolean; status?: string } | void>;
}

let cachedSecureStoragePromise: Promise<BooSecureStoragePluginInterface | null> | null = null;

function getNativeSecureStorage(): Promise<BooSecureStoragePluginInterface | null> {
  if (!cachedSecureStoragePromise) {
    cachedSecureStoragePromise = (async () => {
      try {
        if (!Capacitor.isNativePlatform()) return null;
        const raw = registerPlugin<BooSecureStoragePluginInterface>('BooSecureStorage');
        // Wrap the Capacitor Proxy in a plain object so Promise resolution never invokes raw.then()
        return {
          getStatus: () => (raw.getStatus ? raw.getStatus() : Promise.resolve({ available: true, status: 'OK' })),
          resetCorrupted: () => (raw.resetCorrupted ? raw.resetCorrupted() : raw.clear().then(() => ({ ok: true, status: 'OK' }))),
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
    if (!Capacitor.isNativePlatform()) return null;
    return {
      get: (opts: { key: string }) => Preferences.get(opts),
      remove: (opts: { key: string }) => Preferences.remove(opts),
    };
  } catch {
    return null;
  }
}

function extractStorageErrorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const rec = err as { code?: string; message?: string };
    if (rec.code) return String(rec.code);
    if (rec.message) {
      const m = rec.message.toUpperCase();
      if (m.includes('PREFS_CORRUPTED') || m.includes('AEAD')) return 'PREFS_CORRUPTED';
      if (m.includes('KEYSTORE_UNAVAILABLE')) return 'KEYSTORE_UNAVAILABLE';
      if (m.includes('WRITE_FAILED')) return 'WRITE_FAILED';
      if (m.includes('READ_FAILED')) return 'READ_FAILED';
      if (m.includes('DELETE_FAILED')) return 'DELETE_FAILED';
    }
  }
  return 'STORAGE_ERROR';
}

async function safeStoreGet(
  store: BooSecureStoragePluginInterface,
  key: string
): Promise<{ ok: true; value: string | null } | { ok: false; code: string; message: string }> {
  try {
    const res = await store.get({ key });
    return { ok: true, value: res?.value || null };
  } catch (err) {
    const code = extractStorageErrorCode(err);
    const message = err instanceof Error ? err.message : 'Secure storage read failed';
    logAuthEvent('storage_read_error', { keyPrefix: key.slice(0, 12), code });
    return { ok: false, code, message };
  }
}

async function safeStoreSet(
  store: BooSecureStoragePluginInterface,
  key: string,
  value: string
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await store.set({ key, value });
      return { ok: true };
    } catch (err) {
      const code = extractStorageErrorCode(err);
      if (attempt === 0 && code !== 'PREFS_CORRUPTED') {
        await new Promise((r) => setTimeout(r, 80));
        continue;
      }
      const message = err instanceof Error ? err.message : 'Secure storage write failed';
      logAuthEvent('storage_write_error', { keyPrefix: key.slice(0, 12), code });
      return { ok: false, code, message };
    }
  }
  return { ok: false, code: 'WRITE_FAILED', message: 'Secure storage write failed' };
}

async function safeStoreRemove(
  store: BooSecureStoragePluginInterface,
  key: string
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  try {
    await store.remove({ key });
    return { ok: true };
  } catch (err) {
    const code = extractStorageErrorCode(err);
    const message = err instanceof Error ? err.message : 'Secure storage delete failed';
    logAuthEvent('storage_delete_error', { keyPrefix: key.slice(0, 12), code });
    return { ok: false, code, message };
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

export function setSessionCredentials(
  accessToken: string | null,
  refreshToken?: string | null,
  userId?: string | null
): Promise<boolean> {
  const prevActive = activeUserId;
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

  let writeOk = true;
  const writeTask = pendingStorageWrite
    .then(async () => {
      const store = await getNativeSecureStorage();
      if (!store) return;
      if (refreshToken) {
        if (userId) {
          const acctWrite = await safeStoreSet(store, accountRtKey(userId), refreshToken);
          if (!acctWrite.ok) writeOk = false;
        }
        const activeRtWrite = await safeStoreSet(store, KEY_ACTIVE_REFRESH_TOKEN, refreshToken);
        if (!activeRtWrite.ok) writeOk = false;
        if (userId) {
          const activeIdWrite = await safeStoreSet(store, KEY_ACTIVE_USER_ID, userId);
          if (!activeIdWrite.ok) writeOk = false;
        }
      } else if (accessToken === null && (!userId || userId === prevActive)) {
        await safeStoreRemove(store, KEY_ACTIVE_REFRESH_TOKEN);
        await safeStoreRemove(store, KEY_ACTIVE_USER_ID);
      }
    })
    .catch(() => {
      writeOk = false;
    });
  pendingStorageWrite = writeTask;
  return writeTask.then(() => writeOk);
}

/**
 * Updates only the in-memory access token (and scrubs legacy plaintext keys).
 * Does NOT delete persisted Android Keystore refresh credentials so transient errors
 * never wipe saved sessions.
 */
export function setStoredToken(token: string | null) {
  memoryAccessToken = token || null;
  if (!token) {
    try {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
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
    pendingStorageWrite = pendingStorageWrite
      .then(async () => {
        const store = await getNativeSecureStorage();
        if (store) {
          await safeStoreSet(store, accountRtKey(user.id), refreshToken);
        }
      })
      .catch(() => {});
  }
  return next;
}

export function removeSavedAccount(userId: string): SavedAccount[] {
  const next = getSavedAccounts().filter((a) => a.id !== userId);
  persistSavedAccountsMetadata(next);
  memoryAccountRefreshTokens.delete(userId);
  memoryAccountAccessTokens.delete(userId);
  pendingStorageWrite = pendingStorageWrite
    .then(async () => {
      const store = await getNativeSecureStorage();
      if (store) {
        await safeStoreRemove(store, accountRtKey(userId));
        const activeIdRes = await safeStoreGet(store, KEY_ACTIVE_USER_ID);
        if (activeIdRes.ok && activeIdRes.value === userId) {
          await safeStoreRemove(store, KEY_ACTIVE_USER_ID);
          await safeStoreRemove(store, KEY_ACTIVE_REFRESH_TOKEN);
        }
      }
    })
    .catch(() => {});
  return next;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function buildUrl(path: string) {
  return path.startsWith('/') && API_BASE ? `${API_BASE}${path}` : path;
}

interface RefreshOutcome {
  ok: boolean;
  token: string | null;
  userId: string | null;
  reason?:
    | 'MISSING_CREDENTIAL'
    | 'INVALID_SESSION'
    | 'ACCOUNT_MISMATCH'
    | 'NETWORK_ERROR'
    | 'STORAGE_ERROR';
  message?: string;
}

async function resolvePersistedActiveUserId(store: BooSecureStoragePluginInterface | null): Promise<string | null> {
  if (activeUserId) return activeUserId;
  if (!store) return null;
  const res = await safeStoreGet(store, KEY_ACTIVE_USER_ID);
  return res.ok ? res.value : null;
}

async function refreshAccessTokenDetailed(
  explicitRefreshToken?: string | null,
  accountUserId?: string | null,
  setActive = true
): Promise<RefreshOutcome> {
  await pendingStorageWrite.catch(() => {});
  const store = await getNativeSecureStorage();
  const resolvedTargetId = accountUserId || (await resolvePersistedActiveUserId(store));
  const inflightKey = resolvedTargetId || '__active__';

  if (!explicitRefreshToken) {
    const existing = inflightAccountRefreshes.get(inflightKey);
    if (existing) {
      if (setActive && !existing.setActive) {
        // Wait for background (setActive=false) refresh to finish & persist its rotated token,
        // then proceed with a setActive=true refresh so Web boo_rt cookie & Android active state are updated.
        await existing.promise.catch(() => {});
      } else {
        logAuthEvent('refresh_deduped', { targetId: resolvedTargetId || 'active' });
        const outcome = await existing.promise;
        if (outcome.ok && outcome.token && setActive && outcome.userId) {
          const knownRt = memoryAccountRefreshTokens.get(outcome.userId) || null;
          await setSessionCredentials(outcome.token, knownRt, outcome.userId);
        }
        return outcome;
      }
    }
  }

  let task: Promise<RefreshOutcome> | null = null;
  task = (async (): Promise<RefreshOutcome> => {
    try {
      let rt =
        explicitRefreshToken ||
        (resolvedTargetId ? memoryAccountRefreshTokens.get(resolvedTargetId) || null : null);

      if (!rt && store) {
        if (accountUserId) {
          // Strict account isolation: only read this account's dedicated refresh token
          const acctRes = await safeStoreGet(store, accountRtKey(accountUserId));
          if (!acctRes.ok) {
            return {
              ok: false,
              token: null,
              userId: accountUserId,
              reason: 'STORAGE_ERROR',
              message: acctRes.message,
            };
          }
          rt = acctRes.value;
        } else {
          const activeRtRes = await safeStoreGet(store, KEY_ACTIVE_REFRESH_TOKEN);
          if (!activeRtRes.ok) {
            return {
              ok: false,
              token: null,
              userId: resolvedTargetId,
              reason: 'STORAGE_ERROR',
              message: activeRtRes.message,
            };
          }
          rt = activeRtRes.value;
          if (!rt && resolvedTargetId) {
            const acctRes = await safeStoreGet(store, accountRtKey(resolvedTargetId));
            if (acctRes.ok) {
              rt = acctRes.value;
            }
          }
        }
      }

      // On Android, refresh tokens live exclusively in Keystore (never cookies)
      if (store && !rt) {
        logAuthEvent('refresh_missing_credential', { targetId: resolvedTargetId || 'active' });
        return {
          ok: false,
          token: null,
          userId: resolvedTargetId,
          reason: 'MISSING_CREDENTIAL',
          message: 'Saved session credential not found on device.',
        };
      }

      let res: Response | null = null;
      let lastFetchErr: unknown = null;
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 18_000);
        try {
          res = await fetch(buildUrl('/api/auth/refresh'), {
            method: 'POST',
            credentials: 'include',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'X-Boo-Platform': store ? 'android' : 'web',
            },
            body: JSON.stringify({
              ...(rt ? { refreshToken: rt } : {}),
              ...(resolvedTargetId ? { accountUserId: resolvedTargetId } : {}),
              setActive,
            }),
          });
          if (res.status < 500 || attempt === maxAttempts) {
            break;
          }
        } catch (fetchErr) {
          lastFetchErr = fetchErr;
          if (attempt === maxAttempts) {
            throw fetchErr;
          }
        } finally {
          window.clearTimeout(timeoutId);
        }
        await new Promise((r) => setTimeout(r, attempt === 1 ? 600 : 1400));
      }
      if (!res) {
        throw lastFetchErr || new Error('Network error');
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          logAuthEvent('refresh_rejected', {
            status: res.status,
            code: data?.code || 'INVALID_SESSION',
            targetId: resolvedTargetId || 'active',
          });
          return {
            ok: false,
            token: null,
            userId: resolvedTargetId,
            reason: data?.code === 'ACCOUNT_MISMATCH' ? 'ACCOUNT_MISMATCH' : 'INVALID_SESSION',
            message: data?.error || 'Session expired. Please sign in again.',
          };
        }
        logAuthEvent('refresh_server_error', { status: res.status, targetId: resolvedTargetId || 'active' });
        return {
          ok: false,
          token: null,
          userId: resolvedTargetId,
          reason: 'NETWORK_ERROR',
          message: data?.error || `Server temporarily unavailable (${res.status}).`,
        };
      }

      if (!data?.token) {
        return {
          ok: false,
          token: null,
          userId: resolvedTargetId,
          reason: 'NETWORK_ERROR',
          message: 'Invalid response from authentication server.',
        };
      }

      const returnedUserId = data?.user?.id ? String(data.user.id) : null;
      if (accountUserId && returnedUserId && returnedUserId !== accountUserId) {
        logAuthEvent('refresh_account_mismatch', { expected: accountUserId, actual: returnedUserId });
        return {
          ok: false,
          token: null,
          userId: accountUserId,
          reason: 'ACCOUNT_MISMATCH',
          message: 'Account identity mismatch during session refresh.',
        };
      }

      const finalUserId = accountUserId || returnedUserId || resolvedTargetId || null;
      const newToken = String(data.token);
      const newRt = data.refreshToken ? String(data.refreshToken) : null;

      if (setActive) {
        const persisted = await setSessionCredentials(newToken, newRt, finalUserId);
        if (store && newRt && !persisted) {
          logAuthEvent('refresh_persist_failed', { userId: finalUserId });
          return {
            ok: false,
            token: newToken,
            userId: finalUserId,
            reason: 'STORAGE_ERROR',
            message: 'Unable to save rotated session credential to Android Keystore.',
          };
        }
      } else if (finalUserId) {
        memoryAccountAccessTokens.set(finalUserId, newToken);
        if (newRt) {
          memoryAccountRefreshTokens.set(finalUserId, newRt);
          if (store) {
            const writeRes = await safeStoreSet(store, accountRtKey(finalUserId), newRt);
            if (!writeRes.ok) {
              logAuthEvent('refresh_secondary_persist_failed', { userId: finalUserId, code: writeRes.code });
              return {
                ok: false,
                token: newToken,
                userId: finalUserId,
                reason: 'STORAGE_ERROR',
                message: writeRes.message,
              };
            }
          }
        }
      }

      logAuthEvent('refresh_succeeded', { userId: finalUserId, setActive });
      return { ok: true, token: newToken, userId: finalUserId };
    } catch (err) {
      logAuthEvent('refresh_network_error', {
        targetId: resolvedTargetId || 'active',
        name: err instanceof Error ? err.name : 'Error',
      });
      return {
        ok: false,
        token: null,
        userId: resolvedTargetId,
        reason: 'NETWORK_ERROR',
        message: 'Unable to reach Boo servers. Check your connection and retry.',
      };
    } finally {
      if (!explicitRefreshToken && inflightAccountRefreshes.get(inflightKey)?.promise === task) {
        inflightAccountRefreshes.delete(inflightKey);
      }
    }
  })();

  if (!explicitRefreshToken) inflightAccountRefreshes.set(inflightKey, { promise: task, setActive });
  return task;
}

export async function refreshAccessToken(
  explicitRefreshToken?: string | null,
  accountUserId?: string | null,
  setActive = true
): Promise<string | null> {
  const outcome = await refreshAccessTokenDetailed(explicitRefreshToken, accountUserId, setActive);
  return outcome.ok ? outcome.token : outcome.token && outcome.reason === 'STORAGE_ERROR' ? outcome.token : null;
}

export async function getAccountAccessToken(accountId: string): Promise<string | null> {
  const cached = memoryAccountAccessTokens.get(accountId);
  if (cached) return cached;
  if (authSnapshot.state === 'switching_account') return null;
  return refreshAccessToken(null, accountId, false);
}

export async function refreshAccountAccessToken(accountId: string): Promise<string | null> {
  memoryAccountAccessTokens.delete(accountId);
  if (authSnapshot.state === 'switching_account') return null;
  return refreshAccessToken(null, accountId, false);
}

export async function switchToSavedAccount(accountId: string): Promise<SwitchAccountResult> {
  if (authSnapshot.state === 'switching_account') {
    return {
      ok: false,
      reason: 'ALREADY_SWITCHING',
      message: 'An account switch is already in progress.',
    };
  }

  const prevUserId = activeUserId;
  const prevAccessToken = memoryAccessToken;
  const prevRefreshToken = prevUserId ? memoryAccountRefreshTokens.get(prevUserId) || null : null;

  updateAuthState('switching_account', { activeUserId: prevUserId });
  logAuthEvent('account_switch_start', { fromUserId: prevUserId, toUserId: accountId });

  const outcome = await refreshAccessTokenDetailed(null, accountId, true);
  if (outcome.ok && outcome.token) {
    updateAuthState('authenticated', { activeUserId: accountId });
    logAuthEvent('account_switch_success', { toUserId: accountId });
    return { ok: true };
  }

  // Atomic rollback: restore previous active session intact
  logAuthEvent('account_switch_rollback', {
    fromUserId: prevUserId,
    toUserId: accountId,
    reason: outcome.reason || 'UNKNOWN',
  });
  await setSessionCredentials(prevAccessToken, prevRefreshToken, prevUserId);
  updateAuthState(prevUserId && prevAccessToken ? 'authenticated' : 'unauthenticated', {
    activeUserId: prevUserId,
  });

  return {
    ok: false,
    reason: outcome.reason || 'INVALID_SESSION',
    message: outcome.message || 'Unable to switch account.',
  };
}

export async function logoutSession(userId?: string | null): Promise<void> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const store = await getNativeSecureStorage();
    let rt: string | null = null;
    if (store) {
      const key = userId ? accountRtKey(userId) : KEY_ACTIVE_REFRESH_TOKEN;
      const res = await safeStoreGet(store, key);
      rt = res.ok ? res.value : null;
    } else if (userId) {
      rt = memoryAccountRefreshTokens.get(userId) || null;
    }
    await fetch(buildUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Boo-Platform': store ? 'android' : 'web',
        ...(memoryAccessToken ? { Authorization: `Bearer ${memoryAccessToken}` } : {}),
      },
      body: JSON.stringify({
        ...(rt ? { refreshToken: rt } : {}),
        ...(userId ? { accountUserId: userId } : {}),
      }),
    }).catch(() => {});
  } finally {
    window.clearTimeout(timer);
    await setSessionCredentials(null, null, userId || null);
    if (!userId || userId === activeUserId) {
      updateAuthState('unauthenticated', { activeUserId: null });
    }
  }
}

export async function resetCorruptedSecureStorage(): Promise<boolean> {
  const store = await getNativeSecureStorage();
  if (!store || !store.resetCorrupted) return false;
  try {
    await store.resetCorrupted();
    memoryAccessToken = null;
    activeUserId = null;
    memoryAccountAccessTokens.clear();
    memoryAccountRefreshTokens.clear();
    updateAuthState('unauthenticated', { activeUserId: null });
    logAuthEvent('storage_reset_corrupted_completed');
    return true;
  } catch (err) {
    logAuthEvent('storage_reset_corrupted_failed', { code: extractStorageErrorCode(err) });
    return false;
  }
}

export async function retrySessionRestore(): Promise<void> {
  inflightHydration = null;
  await hydrateStoredToken();
}

/**
 * Deterministic startup session hydration & one-time legacy plaintext credential migration:
 * 1. Verifies native Keystore storage health on Android without wiping credentials on transient errors.
 * 2. Detects any legacy `aegis_ng_token` or `boo_saved_accounts[].token` in localStorage / Preferences.
 * 3. Exchanges valid legacy token via POST /api/auth/migrate-session into Keystore / HttpOnly cookie.
 * 4. Permanently scrubs all plaintext tokens from localStorage and Capacitor Preferences.
 * 5. Restores active session via persistent `active_user_id` + `active_refresh_token` / `account_rt_<id>`
 *    (on Android) or HttpOnly cookie (on Web), transitioning the auth state machine deterministically.
 */
export function hydrateStoredToken(): Promise<void> {
  if (inflightHydration) return inflightHydration;
  inflightHydration = (async () => {
    updateAuthState('restoring_session', { activeUserId });
    try {
      const store = await getNativeSecureStorage();
      const legacyPrefs = await getLegacyNativePrefs();

      if (store?.getStatus) {
        const statusRes = await store.getStatus().catch(() => ({
          available: false,
          status: 'KEYSTORE_UNAVAILABLE',
          message: 'Android Keystore bridge failed to initialize.',
        }));
        if (!statusRes.available) {
          logAuthEvent('startup_storage_unavailable', { status: statusRes.status });
          updateAuthState('storage_error', {
            errorCode: statusRes.status || 'KEYSTORE_UNAVAILABLE',
            errorMessage:
              statusRes.status === 'PREFS_CORRUPTED'
                ? 'Device secure storage encryption key was invalidated. Reset secure storage to sign in again.'
                : 'Android secure storage is temporarily unavailable. Tap Retry to restore your session.',
          });
          return;
        }
      }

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
                        await safeStoreSet(store, accountRtKey(String(a.id)), String(mData.refreshToken));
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
              const uid = data.user?.id ? String(data.user.id) : null;
              await setSessionCredentials(data.token, data.refreshToken || null, uid);
              updateAuthState('authenticated', { activeUserId: uid });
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
      let targetUserId: string | null = null;
      if (store) {
        const activeIdRes = await safeStoreGet(store, KEY_ACTIVE_USER_ID);
        if (!activeIdRes.ok) {
          updateAuthState('storage_error', {
            errorCode: activeIdRes.code,
            errorMessage: activeIdRes.message,
          });
          return;
        }
        targetUserId = activeIdRes.value;
        const activeRtRes = await safeStoreGet(store, KEY_ACTIVE_REFRESH_TOKEN);
        if (!activeRtRes.ok) {
          updateAuthState('storage_error', {
            errorCode: activeRtRes.code,
            errorMessage: activeRtRes.message,
          });
          return;
        }
        let activeRt = activeRtRes.value;
        if (!activeRt && targetUserId) {
          const acctRtRes = await safeStoreGet(store, accountRtKey(targetUserId));
          if (!acctRtRes.ok) {
            updateAuthState('storage_error', {
              errorCode: acctRtRes.code,
              errorMessage: acctRtRes.message,
            });
            return;
          }
          activeRt = acctRtRes.value;
        }
        if (!activeRt) {
          logAuthEvent('startup_no_active_session');
          updateAuthState('unauthenticated', { activeUserId: null });
          return;
        }
        const outcome = await refreshAccessTokenDetailed(activeRt, targetUserId, true);
        if (outcome.ok && outcome.token) {
          updateAuthState('authenticated', { activeUserId: outcome.userId });
          return;
        }
        if (outcome.reason === 'INVALID_SESSION' || outcome.reason === 'ACCOUNT_MISMATCH') {
          await setSessionCredentials(null, null, null);
          await safeStoreRemove(store, KEY_ACTIVE_REFRESH_TOKEN);
          await safeStoreRemove(store, KEY_ACTIVE_USER_ID);
          if (targetUserId) {
            await safeStoreRemove(store, accountRtKey(targetUserId));
          }
          updateAuthState('unauthenticated', {
            activeUserId: null,
            errorCode: outcome.reason,
            errorMessage: outcome.message || null,
          });
          return;
        }
        if (outcome.reason === 'STORAGE_ERROR') {
          updateAuthState('storage_error', {
            activeUserId: outcome.userId || targetUserId,
            errorCode: 'STORAGE_ERROR',
            errorMessage: outcome.message || 'Unable to save session to Android Keystore.',
          });
          return;
        }
        // Network / server unavailable: preserve stored credentials and enter recoverable_error
        updateAuthState('recoverable_error', {
          activeUserId: targetUserId,
          errorCode: 'NETWORK_ERROR',
          errorMessage: outcome.message || 'Unable to reach Boo servers. Tap Retry to continue.',
        });
        return;
      }

      // Web startup (HttpOnly cookie)
      const webOutcome = await refreshAccessTokenDetailed(null, null, true);
      if (webOutcome.ok && webOutcome.token) {
        updateAuthState('authenticated', { activeUserId: webOutcome.userId });
      } else if (webOutcome.reason === 'NETWORK_ERROR') {
        updateAuthState('recoverable_error', {
          activeUserId: null,
          errorCode: 'NETWORK_ERROR',
          errorMessage: webOutcome.message || 'Unable to reach Boo servers.',
        });
      } else {
        updateAuthState('unauthenticated', { activeUserId: null });
      }
    } catch (err) {
      logAuthEvent('startup_unexpected_error', {
        name: err instanceof Error ? err.name : 'Error',
      });
      updateAuthState('recoverable_error', {
        errorCode: 'STARTUP_ERROR',
        errorMessage: 'Session restoration paused unexpectedly. Tap Retry to continue.',
      });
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

const APPROX_COORDS_KEY = 'boo_approx_coords_v1';
let approxCoordsPromise: Promise<void> | null = null;

function saveApproxCoords(lat: number, lng: number) {
  try {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    localStorage.setItem(
      APPROX_COORDS_KEY,
      JSON.stringify({ lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)), ts: Date.now() })
    );
  } catch {
    // ignore
  }
}

function getCachedApproxCoords(): { lat: number; lng: number } | null {
  try {
    const raw = localStorage.getItem(APPROX_COORDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lng === 'number' &&
      typeof parsed?.ts === 'number' &&
      Date.now() - parsed.ts < 15 * 60_000
    ) {
      return { lat: parsed.lat, lng: parsed.lng };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function primeApproxDeviceCoords(forcePrompt = false): Promise<{ lat: number; lng: number } | null> {
  const existing = getCachedApproxCoords();
  if (existing) return existing;
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return null;

  if (!forcePrompt && navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (perm.state !== 'granted') return null;
    } catch {
      return null;
    }
  } else if (!forcePrompt) {
    return null;
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        saveApproxCoords(pos.coords.latitude, pos.coords.longitude);
        resolve(getCachedApproxCoords());
      },
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 2500, maximumAge: 600_000 }
    );
  });
}

const inflightGets = new Map<string, Promise<unknown>>();

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; idempotencyKey?: string; _retried?: boolean } = {}
): Promise<T> {
  const { method = 'GET', body, auth = true, idempotencyKey, _retried = false } = options;
  if (auth && !getStoredToken() && inflightHydration) {
    await inflightHydration.catch(() => {});
  }

  const isDedupableGet = method.toUpperCase() === 'GET' && body === undefined && !_retried;
  const dedupeKey = isDedupableGet ? `${auth ? (getStoredToken() ? 'auth' : 'anon') : 'pub'}:${path}` : '';
  if (isDedupableGet && inflightGets.has(dedupeKey)) {
    return inflightGets.get(dedupeKey) as Promise<T>;
  }

  const run = async (): Promise<T> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (path.startsWith('/api/auth/')) {
      const store = await getNativeSecureStorage();
      headers['X-Boo-Platform'] = store ? 'android' : 'web';
    }
    if (method === 'POST' && (path === '/api/posts' || /^\/api\/posts\/[^/]+\/comments/.test(path))) {
      let approx = getCachedApproxCoords();
      if (!approx) {
        approx = await primeApproxDeviceCoords(false).catch(() => null);
      } else if (!approxCoordsPromise) {
        approxCoordsPromise = primeApproxDeviceCoords(false).then(() => {}).finally(() => {
          approxCoordsPromise = null;
        });
      }
      if (approx) {
        headers['X-Boo-Approx-Lat'] = String(approx.lat);
        headers['X-Boo-Approx-Lng'] = String(approx.lng);
      }
    }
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
  };

  if (!isDedupableGet) {
    return run();
  }

  const promise = run().finally(() => {
    inflightGets.delete(dedupeKey);
  });
  inflightGets.set(dedupeKey, promise);
  return promise;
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
      saveApproxCoords(pos.coords.latitude, pos.coords.longitude);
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
    return (import.meta.env.VITE_PUBLIC_ORIGIN || 'https://boosocial.app').replace(/\/+$/, '');
  }
  return origin;
}

export interface FypTelemetryEventInput {
  postId: string;
  eventType:
    | 'impression'
    | 'dwell'
    | 'skip'
    | 'video_progress'
    | 'video_complete'
    | 'video_replay'
    | 'profile_visit'
    | 'expand'
    | 'share';
  dwellMs?: number;
  videoWatchMs?: number;
  videoDurationMs?: number;
  completionRatio?: number;
  isBackground?: boolean;
}

const fypEventBuffer: FypTelemetryEventInput[] = [];
let fypFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function flushFypTelemetry(): void {
  if (fypEventBuffer.length === 0 || !getStoredToken()) return;
  const batch = fypEventBuffer.splice(0, 25);
  if (fypFlushTimer) {
    clearTimeout(fypFlushTimer);
    fypFlushTimer = null;
  }
  void apiRequest('/api/fyp/events', {
    method: 'POST',
    body: { events: batch },
  }).catch(() => {});
}

export function queueFypEvent(ev: FypTelemetryEventInput): void {
  if (!ev?.postId || !getStoredToken()) return;
  fypEventBuffer.push(ev);
  if (fypEventBuffer.length >= 12) {
    flushFypTelemetry();
  } else if (!fypFlushTimer) {
    fypFlushTimer = setTimeout(() => {
      fypFlushTimer = null;
      flushFypTelemetry();
    }, 2000);
  }
}

export async function sendFypFeedback(
  postId: string,
  feedbackType: 'more_like_this' | 'less_like_this' | 'not_interested' | 'hide'
): Promise<{ recorded: boolean }> {
  return apiRequest('/api/fyp/feedback', {
    method: 'POST',
    body: { postId, feedbackType },
  });
}

export async function toggleMuteCreator(creatorId: string): Promise<{ muted: boolean; creatorId: string }> {
  return apiRequest(`/api/fyp/mute/${encodeURIComponent(creatorId)}`, {
    method: 'POST',
  });
}

export async function uploadMediaDirectOrInline(
  file: Blob,
  contentType: string
): Promise<{ mode: 'direct' | 'inline'; publicUrl?: string }> {
  try {
    const presign = await apiRequest<{
      configured?: boolean;
      uploadUrl?: string;
      publicUrl?: string;
    }>('/api/media/presign', {
      method: 'POST',
      body: { contentType, sizeBytes: file.size },
    });
    if (presign.configured && presign.uploadUrl && presign.publicUrl) {
      const putRes = await fetch(presign.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: file,
      });
      if (putRes.ok) {
        return { mode: 'direct', publicUrl: presign.publicUrl };
      }
    }
  } catch {
    // Graceful fallback to inline encoding
  }
  return { mode: 'inline' };
}
