export interface User {
  id: string;
  email: string;
  phone: string;
  role: 'provider' | 'client' | 'admin';
  display_alias: string;
  username: string;
  username_change_count: number;
  city: string;
  precise_location: string;
  bio: string;
  avatar_url: string;
  banner_url: string;
  show_location_on_posts?: number;
  dob: string;
  kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  created_at: string;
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
  kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  health_pass_status?: string | null;
  health_pass_expires_at?: string | null;
  health_lab_name?: string | null;
  subscribers_count?: number;
  is_subscribed?: number | boolean;
  created_at?: string;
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
  post_type: 'POST' | 'REPOST' | 'COLLAB';
  original_post_id: string | null;
  collab_user_id: string | null;
  collab_alias: string | null;
  collab_username: string | null;
  collab_avatar: string | null;
  collab_kyc: string | null;
  location_tag: string;
  created_at: string;
  likes_count: number;
  reposts_count: number;
  comments_count: number;
  liked_by_me: boolean;
  reposted_by_me: boolean;
  original_post: Omit<FeedPost, 'original_post' | 'likes_count' | 'reposts_count' | 'comments_count' | 'liked_by_me' | 'reposted_by_me'> | null;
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
  content: string;
  created_at: string;
  likes_count: number;
  liked_by_me: boolean;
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
    kyc_status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
    created_at: string;
    subscribers_count: number;
    subscribing_count: number;
    is_subscribed: boolean;
    health_pass: HealthPass | null;
    username_history: { old_username: string; new_username: string; changed_at: string }[];
  };
  posts: FeedPost[];
  reposts: FeedPost[];
  collabs: FeedPost[];
}

export interface NotificationItem {
  id: string;
  type: 'SUBSCRIBE' | 'LIKE' | 'REPOST' | 'COLLAB' | 'COMMENT' | 'REPLY' | 'MESSAGE' | 'APPOINTMENT' | 'SAFETY';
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
}

export interface MessageThread {
  peer: {
    id: string;
    display_alias: string;
    username: string;
    avatar_url: string;
    kyc_status: string;
    precise_location: string;
  };
  lastMessage: string;
  lastAt: string;
  unreadCount: number;
}

export interface DirectMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  media_type?: 'text' | 'image' | 'video' | 'voice';
  media_data?: string;
  duration_sec?: number | null;
  edited_at?: string | null;
  is_read: number;
  created_at: string;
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

const TOKEN_KEY = 'aegis_ng_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest<T>(path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function getCurrentPositionOrFallback(): Promise<{ lat: number; lng: number; accuracy: number; source: 'GPS' | 'SIMULATED' }> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve({ lat: 6.4281, lng: 3.4219, accuracy: 25, source: 'SIMULATED' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 15),
          source: 'GPS',
        });
      },
      () => {
        resolve({
          lat: Number((6.4281 + (Math.random() - 0.5) * 0.004).toFixed(6)),
          lng: Number((3.4219 + (Math.random() - 0.5) * 0.004).toFixed(6)),
          accuracy: 20,
          source: 'SIMULATED',
        });
      },
      { enableHighAccuracy: true, timeout: 4500 }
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
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'ESCROW_HOLD' | 'ESCROW_RELEASE';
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
