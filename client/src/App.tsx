import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { PullToRefresh } from './components/PullToRefresh';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  Home,
  Film,
  LogIn,
  LogOut,
  MapPin,
  MessageCircle,
  Moon,
  MoreVertical,
  Navigation,
  PenLine,
  Plus,
  Radio,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AffiliateBadge, VerifiedBadge } from './components/VerifiedBadge';
import type { CashtagTarget } from './components/CashtagMarketModal';
import { compareSemver, useControlPlane } from './lib/controlPlane';
import {
  ApiError,
  apiRequest,
  getAuthState,
  getPublicOrigin,
  getCached,
  getRealDevicePosition,
  getSavedAccounts,
  getStoredToken,
  getAccountAccessToken,
  logoutSession,
  MAX_SAVED_ACCOUNTS,
  removeSavedAccount,
  resetCorruptedSecureStorage,
  retrySessionRestore,
  setCached,
  setStoredToken,
  subscribeAuthState,
  switchToSavedAccount,
  upsertSavedAccount,
  type Appointment,
  type AuthLifecycleSnapshot,
  type CommunitySummary,
  type FeedPost,
  type GroupedNotification,
  type HealthPass,
  type KycSubmission,
  type NotificationItem,
  type NotificationLog,
  type PostComment,
  type PostDraft,
  type ProfileSummary,
  type SavedAccount,
  type SosAlert,
  type TrustedContact,
  type User,
} from './api';
import { AuthView } from './components/AuthView';
import { Avatar } from './components/Avatar';
import { BooLogo } from './components/BooLogo';
import { Dropdown } from './components/Dropdown';
import { HoldSosButton } from './components/HoldSosButton';
import { HomeFeed } from './components/HomeFeed';
import {
  NotificationBanner,
  clearAndroidNotificationSession,
  dispatchOsNotification,
  markAndroidNotificationsSeen,
  playNotificationChime,
  syncAndroidNotificationSession,
} from './components/NotificationBanner';
import type { ReportTarget } from './components/ReportUserModal';
import type { SubscribeTarget } from './components/SubscribeModal';
import { WelcomeSplash } from './components/WelcomeSplash';

const AdminPanel = lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
const BookmarksPanel = lazy(() => import('./components/BookmarksPanel').then((m) => ({ default: m.BookmarksPanel })));
const BooBrowserSheet = lazy(() => import('./components/BooBrowserSheet').then((m) => ({ default: m.BooBrowserSheet })));
const CashtagMarketModal = lazy(() => import('./components/CashtagMarketModal').then((m) => ({ default: m.CashtagMarketModal })));
const CommunitiesDiscoverModal = lazy(() => import('./components/CommunitiesDiscoverModal').then((m) => ({ default: m.CommunitiesDiscoverModal })));
const CommunityDetailView = lazy(() => import('./components/CommunityDetailView').then((m) => ({ default: m.CommunityDetailView })));
const ContactsPanel = lazy(() => import('./components/ContactsPanel').then((m) => ({ default: m.ContactsPanel })));
const CreatorStudioPanel = lazy(() => import('./components/CreatorStudioPanel').then((m) => ({ default: m.CreatorStudioPanel })));
const DraftsPanel = lazy(() => import('./components/DraftsPanel').then((m) => ({ default: m.DraftsPanel })));
const KycPanel = lazy(() => import('./components/KycPanel').then((m) => ({ default: m.KycPanel })));
const LiveTrackView = lazy(() => import('./components/LiveTrackView').then((m) => ({ default: m.LiveTrackView })));
const MessagesPanel = lazy(() => import('./components/MessagesPanel').then((m) => ({ default: m.MessagesPanel })));
const NotificationsPanel = lazy(() => import('./components/NotificationsPanel').then((m) => ({ default: m.NotificationsPanel })));
const OAuthAuthorizeView = lazy(() => import('./components/OAuthAuthorizeView').then((m) => ({ default: m.OAuthAuthorizeView })));
const PostAnalyticsModal = lazy(() => import('./components/PostAnalyticsModal').then((m) => ({ default: m.PostAnalyticsModal })));
const PostDetailView = lazy(() => import('./components/PostDetailView').then((m) => ({ default: m.PostDetailView })));
const ProfileComposeModal = lazy(() => import('./components/ProfileComposeModal').then((m) => ({ default: m.ProfileComposeModal })));
const ProfilePanel = lazy(() => import('./components/ProfilePanel').then((m) => ({ default: m.ProfilePanel })));
const ReelsView = lazy(() => import('./components/ReelsView').then((m) => ({ default: m.ReelsView })));
const ReportUserModal = lazy(() => import('./components/ReportUserModal').then((m) => ({ default: m.ReportUserModal })));
const SearchPanel = lazy(() => import('./components/SearchPanel').then((m) => ({ default: m.SearchPanel })));
const SettingsPanel = lazy(() => import('./components/SettingsPanel').then((m) => ({ default: m.SettingsPanel })));
const SharePostModal = lazy(() => import('./components/SharePostModal').then((m) => ({ default: m.SharePostModal })));
const SubscribeModal = lazy(() => import('./components/SubscribeModal').then((m) => ({ default: m.SubscribeModal })));
const WalletPanel = lazy(() => import('./components/WalletPanel').then((m) => ({ default: m.WalletPanel })));

type MainTab = 'home' | 'reels' | 'search' | 'notifications' | 'messages' | 'profile' | 'bookmarks' | 'drafts' | 'creator-studio' | 'safety' | 'wallet' | 'settings' | 'admin';
type SafetySubTab = 'hub' | 'appointments' | 'contacts' | 'kyc';

const VALID_TABS = new Set<MainTab>([
  'home',
  'reels',
  'search',
  'notifications',
  'messages',
  'profile',
  'bookmarks',
  'drafts',
  'creator-studio',
  'safety',
  'wallet',
  'settings',
  'admin',
]);
const VALID_SAFETY_TABS = new Set<SafetySubTab>(['hub', 'appointments', 'contacts', 'kyc']);

export default function App() {
  const { config: controlConfig, appVersion } = useControlPlane();
  const [trackToken, setTrackToken] = useState<string | null>(() => {
    const match = window.location.pathname.match(/^\/track\/([A-Za-z0-9_-]+)/);
    return match ? match[1] : null;
  });
  const isOAuthAuthorize = window.location.pathname === '/oauth/authorize';
  const [oauthForceLogin, setOauthForceLogin] = useState(false);

  const [authLifecycle, setAuthLifecycle] = useState<AuthLifecycleSnapshot>(() => getAuthState());
  useEffect(() => subscribeAuthState(setAuthLifecycle), []);
  const [user, setUser] = useState<User | null>(null);
  const [authScreen, setAuthScreen] = useState<'welcome' | 'login' | 'register'>('welcome');
  const [minSplashDone, setMinSplashDone] = useState(() => !getStoredToken() && getAuthState().state === 'unauthenticated');
  const [kyc, setKyc] = useState<KycSubmission | null>(null);
  const [healthPass, setHealthPass] = useState<HealthPass | null>(null);
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [groupedNotifs, setGroupedNotifs] = useState<GroupedNotification[]>([]);
  const [activeCommunityId, setActiveCommunityId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('community')
  );
  const [composeCommunity, setComposeCommunity] = useState<CommunitySummary | null>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [bannerQueue, setBannerQueue] = useState<NotificationItem[]>([]);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);

  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<MainTab>(() => {
    if (
      window.location.pathname === '/admin' ||
      window.location.pathname.startsWith('/admin/') ||
      window.location.pathname === '/console' ||
      window.location.pathname.startsWith('/console/')
    ) {
      return 'admin';
    }
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('tab') as MainTab | null;
    if (raw && VALID_TABS.has(raw)) return raw;
    if (params.get('profile')) return 'profile';
    if (params.get('chat')) return 'messages';
    if (params.get('q')) return 'search';
    return 'home';
  });
  const [safetySubTab, setSafetySubTab] = useState<SafetySubTab>(() => {
    const raw = new URLSearchParams(window.location.search).get('section') as SafetySubTab | null;
    return raw && VALID_SAFETY_TABS.has(raw) ? raw : 'hub';
  });
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('profile')
  );
  const [activePostId, setActivePostId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('post')
  );
  const [activeReplyId, setActiveReplyId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('reply')
  );
  const openPost = (postId: string, replyId?: string) => {
    setActiveReplyId(replyId || null);
    setActivePostId(postId);
  };
  const [sharingPost, setSharingPost] = useState<FeedPost | null>(null);
  const [quotingPost, setQuotingPost] = useState<FeedPost | null>(null);
  const [quotingComment, setQuotingComment] = useState<PostComment | null>(null);
  const [subscribeTarget, setSubscribeTarget] = useState<SubscribeTarget | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [analyticsPostId, setAnalyticsPostId] = useState<string | null>(null);
  useEffect(() => {
    const handler = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) setAnalyticsPostId(id);
    };
    window.addEventListener('boo:open-post-analytics', handler);
    return () => window.removeEventListener('boo:open-post-analytics', handler);
  }, []);
  const [subRefreshKey, setSubRefreshKey] = useState(0);
  const [searchInitialQuery, setSearchInitialQuery] = useState<string>(() =>
    new URLSearchParams(window.location.search).get('q') || ''
  );
  const [chatPeerId, setChatPeerId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('chat')
  );
  const [chatGroupId, setChatGroupId] = useState<string | null>(null);
  const [activeCashtag, setActiveCashtag] = useState<CashtagTarget | null>(null);
  const [draftsInitialTab, setDraftsInitialTab] = useState<'saved' | 'scheduled'>('saved');
  const [editingDraft, setEditingDraft] = useState<PostDraft | null>(null);
  const [composeChartSymbol, setComposeChartSymbol] = useState<string | null>(null);
  useEffect(() => {
    const onOpenCashtag = (e: Event) => {
      const detail = (e as CustomEvent<CashtagTarget>).detail;
      if (detail?.symbol) setActiveCashtag(detail);
    };
    const onInternalLink = (e: Event) => {
      const detail = (e as CustomEvent<{ pathname?: string }>).detail;
      const p = detail?.pathname || '';
      const postM = p.match(/^\/p\/([^/?#]+)/i);
      if (postM) {
        setActivePostId(decodeURIComponent(postM[1]));
        return;
      }
      const userM = p.match(/^\/u\/([^/?#]+)/i);
      if (userM) {
        setViewingProfileId(decodeURIComponent(userM[1]));
        setTab('profile');
      }
    };
    const onOpenDrafts = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: 'saved' | 'scheduled' }>).detail;
      setDraftsInitialTab(detail?.tab === 'scheduled' ? 'scheduled' : 'saved');
      setActivePostId(null);
      setTab('drafts');
    };
    const onComposeChart = (e: Event) => {
      const sym = (e as CustomEvent<{ symbol?: string }>).detail?.symbol;
      if (sym) setComposeChartSymbol(sym);
    };
    window.addEventListener('boo:open-cashtag', onOpenCashtag);
    window.addEventListener('boo:internal-link', onInternalLink);
    window.addEventListener('boo:open-drafts', onOpenDrafts);
    window.addEventListener('boo:compose-chart', onComposeChart);
    return () => {
      window.removeEventListener('boo:open-cashtag', onOpenCashtag);
      window.removeEventListener('boo:internal-link', onInternalLink);
      window.removeEventListener('boo:open-drafts', onOpenDrafts);
      window.removeEventListener('boo:compose-chart', onComposeChart);
    };
  }, []);

  // Periodic sweep for scheduled posts + 5-minute unfinished draft dropdown notification reminder
  useEffect(() => {
    if (!user?.id) return;
    const checkRemindersAndSweep = () => {
      apiRequest('/api/drafts/sweep', { method: 'POST' }).catch(() => {});
      try {
        const raw = localStorage.getItem('boo_unfinished_draft_v1');
        if (!raw) return;
        const parsed = JSON.parse(raw) as {
          userId?: string;
          draftId?: string | null;
          content?: string;
          savedAt?: number;
          reminded?: boolean;
        };
        if (
          parsed &&
          parsed.userId === user.id &&
          !parsed.reminded &&
          parsed.content &&
          parsed.savedAt &&
          Date.now() - parsed.savedAt >= 5 * 60_000
        ) {
          localStorage.setItem('boo_unfinished_draft_v1', JSON.stringify({ ...parsed, reminded: true }));
          const snippet = parsed.content.length > 68 ? `${parsed.content.slice(0, 67)}…` : parsed.content;
          const localNotif: NotificationItem = {
            id: `local_draft_${Date.now()}`,
            user_id: user.id,
            actor_id: user.id,
            type: 'DRAFT_REMINDER',
            title: 'Finish your draft post',
            body: `You started writing "${snippet}" — tap to finish and post it.`,
            target_id: parsed.draftId || null,
            is_read: 0,
            created_at: new Date().toISOString(),
            actor_alias: user.display_alias,
            actor_username: user.username,
            actor_avatar: user.avatar_url || '',
            actor_kyc: user.kyc_status,
          };
          setBannerQueue((prev) => [...prev, localNotif]);
          playNotificationChime();
          dispatchOsNotification(localNotif, () => {
            setDraftsInitialTab('saved');
            setTab('drafts');
          });
        }
      } catch {
        // ignore malformed localStorage
      }
      // Also check unfinished DM drafts (5-minute reminder dropdown notification)
      try {
        const dmRaw = localStorage.getItem('boo_dm_drafts_v1');
        if (dmRaw) {
          const map = JSON.parse(dmRaw) as Record<
            string,
            { userId?: string; peerId?: string; peerAlias?: string; text?: string; savedAt?: number; reminded?: boolean }
          >;
          let mutated = false;
          for (const key of Object.keys(map)) {
            const entry = map[key];
            if (
              entry &&
              entry.userId === user.id &&
              !entry.reminded &&
              entry.text?.trim() &&
              entry.savedAt &&
              Date.now() - entry.savedAt >= 5 * 60_000
            ) {
              entry.reminded = true;
              mutated = true;
              const txt = entry.text.trim();
              const snippet = txt.length > 64 ? `${txt.slice(0, 63)}…` : txt;
              const dmNotif: NotificationItem = {
                id: `local_dm_draft_${entry.peerId}_${Date.now()}`,
                user_id: user.id,
                actor_id: user.id,
                type: 'DM_DRAFT_REMINDER',
                title: `Unfinished message to ${entry.peerAlias || 'chat'}`,
                body: `Draft: "${snippet}" — tap to finish and send.`,
                target_id: entry.peerId || key,
                is_read: 0,
                created_at: new Date().toISOString(),
                actor_alias: entry.peerAlias || user.display_alias,
                actor_username: user.username,
                actor_avatar: user.avatar_url || '',
                actor_kyc: user.kyc_status,
              };
              setBannerQueue((prev) => [...prev, dmNotif]);
              playNotificationChime();
              dispatchOsNotification(dmNotif, () => {
                setChatPeerId(entry.peerId || key);
                setTab('messages');
              });
              break;
            }
          }
          if (mutated) {
            localStorage.setItem('boo_dm_drafts_v1', JSON.stringify(map));
          }
        }
      } catch {
        // ignore
      }
    };
    checkRemindersAndSweep();
    const timer = window.setInterval(checkRemindersAndSweep, 25_000);
    return () => window.clearInterval(timer);
  }, [user?.id]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCommunitiesOpen, setSidebarCommunitiesOpen] = useState(false);
  const [sidebarCommunities, setSidebarCommunities] = useState<CommunitySummary[]>(
    () => getCached<CommunitySummary[]>('communities:joined') || []
  );
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(() => getSavedAccounts());
  const [otherAccountUnreads, setOtherAccountUnreads] = useState<Record<string, number>>({});
  const [showAccountsSheet, setShowAccountsSheet] = useState(false);

  // Fetch unread notification counts for other saved accounts (for sidebar + accounts sheet badges)
  useEffect(() => {
    if (!user?.id) return;
    const others = savedAccounts.filter((a) => a.id !== user.id);
    if (others.length === 0) {
      setOtherAccountUnreads({});
      return;
    }
    let cancelled = false;
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    const fetchAll = async () => {
      const next: Record<string, number> = {};
      await Promise.all(
        others.map(async (acct) => {
          try {
            const acctToken = await getAccountAccessToken(acct.id);
            if (!acctToken) return;
            const res = await fetch(`${apiBase}/api/notifications`, {
              headers: { Authorization: `Bearer ${acctToken}` },
            });
            if (!res.ok) return;
            const data = (await res.json()) as {
              unreadCount?: number;
              messageAlerts?: Array<unknown>;
              notifications?: Array<{ is_read?: number }>;
            };
            const notifCount =
              typeof data.unreadCount === 'number'
                ? data.unreadCount
                : Array.isArray(data.notifications)
                  ? data.notifications.filter((n) => n.is_read === 0).length
                  : 0;
            const msgCount = Array.isArray(data.messageAlerts) ? data.messageAlerts.length : 0;
            const count = notifCount + msgCount;
            if (count > 0) next[acct.id] = count;
          } catch {
            // ignore network hiccups for secondary accounts
          }
        })
      );
      if (!cancelled) setOtherAccountUnreads(next);
    };
    void fetchAll();
    const timer = window.setInterval(() => void fetchAll(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.id, savedAccounts]);
  const [addAccountChoiceOpen, setAddAccountChoiceOpen] = useState(false);
  const [addAccountMode, setAddAccountMode] = useState<'login' | 'register' | null>(null);
  const prevTokenBeforeAddRef = useRef<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('aegis_theme') === 'dark' ? 'dark' : 'light'
  );
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const isPoppingRef = useRef(false);
  type NavEntry = {
    tab: MainTab;
    safetySubTab: SafetySubTab;
    viewingProfileId: string | null;
    activePostId: string | null;
    activeReplyId: string | null;
    chatPeerId: string | null;
    searchInitialQuery: string;
  };
  const navStackRef = useRef<NavEntry[]>([]);
  const prevNavRef = useRef<NavEntry>({
    tab,
    safetySubTab,
    viewingProfileId,
    activePostId,
    activeReplyId,
    chatPeerId,
    searchInitialQuery,
  });

  // Sync navigation state to in-app stack & browser history so phone/browser Back button navigates in-app
  useEffect(() => {
    if (trackToken || isOAuthAuthorize) return;
    const current: NavEntry = {
      tab,
      safetySubTab,
      viewingProfileId,
      activePostId,
      activeReplyId,
      chatPeerId,
      searchInitialQuery,
    };
    const prev = prevNavRef.current;
    const changed =
      prev.tab !== current.tab ||
      prev.safetySubTab !== current.safetySubTab ||
      prev.viewingProfileId !== current.viewingProfileId ||
      prev.activePostId !== current.activePostId ||
      prev.activeReplyId !== current.activeReplyId ||
      prev.chatPeerId !== current.chatPeerId ||
      prev.searchInitialQuery !== current.searchInitialQuery;

    if (changed) {
      if (!isPoppingRef.current) {
        navStackRef.current.push(prev);
        if (navStackRef.current.length > 40) navStackRef.current.shift();
      }
      prevNavRef.current = current;
    }

    const params = new URLSearchParams();
    if (tab !== 'home') params.set('tab', tab);
    if (tab === 'safety' && safetySubTab !== 'hub') params.set('section', safetySubTab);
    if (tab === 'profile' && viewingProfileId) params.set('profile', viewingProfileId);
    if (tab === 'messages' && chatPeerId) params.set('chat', chatPeerId);
    if (tab === 'search' && searchInitialQuery) params.set('q', searchInitialQuery);
    if (activePostId) {
      params.set('post', activePostId);
      if (activeReplyId) params.set('reply', activeReplyId);
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      if (isPoppingRef.current) {
        isPoppingRef.current = false;
      } else {
        window.history.pushState(null, '', nextUrl);
      }
    } else {
      isPoppingRef.current = false;
    }
  }, [trackToken, tab, safetySubTab, viewingProfileId, activePostId, activeReplyId, chatPeerId, searchInitialQuery]);

  // Expose native Android Back button handler (called by MainActivity.java OnBackPressedCallback)
  useEffect(() => {
    const win = window as unknown as {
      __booHandleAndroidBack?: () => 'handled' | 'exit';
      __booSubBack?: (() => boolean) | null;
    };
    win.__booHandleAndroidBack = () => {
      if (sidebarOpen) {
        setSidebarOpen(false);
        return 'handled';
      }
      if (sharingPost) {
        setSharingPost(null);
        return 'handled';
      }
      if (quotingPost) {
        setQuotingPost(null);
        return 'handled';
      }
      if (subscribeTarget) {
        setSubscribeTarget(null);
        return 'handled';
      }
      if (reportTarget) {
        setReportTarget(null);
        return 'handled';
      }
      if (win.__booSubBack && win.__booSubBack()) {
        return 'handled';
      }
      if (activePostId) {
        isPoppingRef.current = true;
        setActivePostId(null);
        setActiveReplyId(null);
        return 'handled';
      }
      if (tab === 'messages' && chatPeerId) {
        isPoppingRef.current = true;
        setChatPeerId(null);
        return 'handled';
      }
      const prev = navStackRef.current.pop();
      if (prev) {
        isPoppingRef.current = true;
        setTab(prev.tab);
        setSafetySubTab(prev.safetySubTab);
        setViewingProfileId(prev.viewingProfileId);
        setActivePostId(prev.activePostId);
        setActiveReplyId(prev.activeReplyId);
        setChatPeerId(prev.chatPeerId);
        setSearchInitialQuery(prev.searchInitialQuery);
        return 'handled';
      }
      if (tab !== 'home') {
        isPoppingRef.current = true;
        setViewingProfileId(null);
        setChatPeerId(null);
        setTab('home');
        return 'handled';
      }
      return 'exit';
    };
    return () => {
      delete win.__booHandleAndroidBack;
    };
  }, [sidebarOpen, sharingPost, quotingPost, subscribeTarget, reportTarget, activePostId, tab, chatPeerId]);

  // Expose deep-link handler for Android boo://p/:postId intents & notification taps
  useEffect(() => {
    const win = window as unknown as {
      __booOpenPost?: (postId: string) => void;
      __booOpenNotificationRoute?: (route: string) => void;
    };
    win.__booOpenPost = (postId: string) => {
      if (!postId) return;
      setActivePostId(postId);
      setActiveReplyId(null);
    };
    win.__booOpenNotificationRoute = (route: string) => {
      if (!route) return;
      if (route.startsWith('chat:')) {
        const peerId = route.slice(5);
        if (peerId) {
          setActivePostId(null);
          setChatPeerId(peerId);
          setTab('messages');
        }
      } else if (route.startsWith('post:')) {
        const postId = route.slice(5);
        if (postId) {
          setActivePostId(postId);
          setActiveReplyId(null);
        }
      } else if (route.startsWith('profile:')) {
        const target = route.slice(8);
        if (target) {
          setActivePostId(null);
          setViewingProfileId(target);
          setTab('profile');
        }
      } else {
        setActivePostId(null);
        setTab('notifications');
      }
    };
    return () => {
      delete win.__booOpenPost;
      delete win.__booOpenNotificationRoute;
    };
  }, []);

  // Track latest tab/chatPeerId for live notification filtering
  const latestTabRef = useRef(tab);
  latestTabRef.current = tab;
  const latestChatPeerRef = useRef(chatPeerId);
  latestChatPeerRef.current = chatPeerId;
  const latestUserRef = useRef(user);
  latestUserRef.current = user;

  const [settingsInitialSection, setSettingsInitialSection] = useState<'organization' | null>(null);

  const openOrgSettings = useCallback(() => {
    setActivePostId(null);
    setSettingsInitialSection('organization');
    setTab('settings');
  }, []);

  const navigateFromNotification = useCallback((n: NotificationItem) => {
    if (n.is_read === 0) {
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
      setUnreadNotifs((c) => Math.max(0, c - 1));
      apiRequest(`/api/notifications/${encodeURIComponent(n.id)}/read`, { method: 'POST' }).catch(() => {});
    }
    const titleLower = String(n.title || '').toLowerCase();
    if (n.type === 'DM_DRAFT_REMINDER' && n.target_id) {
      setActivePostId(null);
      setChatGroupId(null);
      setChatPeerId(n.target_id);
      setTab('messages');
      return;
    }
    if (n.type === 'DRAFT_REMINDER') {
      setActivePostId(null);
      setDraftsInitialTab('saved');
      setTab('drafts');
      return;
    }
    if (n.type === 'SCHEDULED_POST_UPCOMING') {
      setActivePostId(null);
      setDraftsInitialTab('scheduled');
      setTab('drafts');
      return;
    }
    if (n.type === 'SCHEDULED_POST_PUBLISHED' && n.target_id) {
      setActivePostId(n.target_id);
      return;
    }
    if (titleLower.includes('organization verified') || titleLower.includes('organization review')) {
      openOrgSettings();
      return;
    }
    if (titleLower.includes('organization affiliation')) {
      const target = n.actor_username || n.target_id || n.actor_id;
      if (target) {
        const me = latestUserRef.current;
        setActivePostId(null);
        setViewingProfileId(me && (target === me.username || target === me.id) ? null : target);
        setTab('profile');
        return;
      }
    }
    if (n.type === 'MESSAGE' && n.target_id) {
      setActivePostId(null);
      setChatPeerId(null);
      setChatGroupId(n.target_id);
      setTab('messages');
    } else if (n.type === 'MESSAGE' && n.actor_id) {
      setActivePostId(null);
      setChatGroupId(null);
      setChatPeerId(n.actor_id);
      setTab('messages');
    } else if (
      ['TAG', 'LIKE', 'REPOST', 'COLLAB', 'COMMENT', 'REPLY', 'POST'].includes(n.type) &&
      n.target_id
    ) {
      setActiveReplyId(null);
      setActivePostId(n.target_id);
    } else if (n.actor_username || n.actor_id) {
      const target = n.actor_username || n.actor_id!;
      const me = latestUserRef.current;
      setActivePostId(null);
      setViewingProfileId(me && (target === me.username || target === me.id) ? null : target);
      setTab('profile');
    } else {
      setActivePostId(null);
      setTab('notifications');
    }
  }, [openOrgSettings]);

  // Real-time notification polling (powers dropdown banner + Android/Web OS notifications)
  useEffect(() => {
    if (!user) {
      seenNotifIdsRef.current = null;
      setBannerQueue([]);
      if (authLifecycle.state === 'unauthenticated') {
        clearAndroidNotificationSession();
      }
      return;
    }

    seenNotifIdsRef.current = null;
    setBannerQueue([]);

    const bgApiBase = (import.meta.env.VITE_API_BASE_URL || getPublicOrigin()).replace(/\/+$/, '');
    syncAndroidNotificationSession(bgApiBase, getStoredToken());

    let cancelled = false;
    const pollNotifications = async () => {
      try {
        const res = await apiRequest<{
          notifications: NotificationItem[];
          groupedNotifications?: GroupedNotification[];
          messageAlerts?: NotificationItem[];
          unreadCount: number;
          unreadMessagesCount?: number;
        }>('/api/notifications');
        if (cancelled) return;
        const incoming = res.notifications || [];
        const msgAlerts = res.messageAlerts || [];
        const allForBanners = [...incoming, ...msgAlerts];
        setNotifications(incoming);
        setGroupedNotifs(res.groupedNotifications || []);
        setUnreadNotifs(res.unreadCount || 0);
        if (typeof res.unreadMessagesCount === 'number') {
          setUnreadMessages(res.unreadMessagesCount);
        }
        markAndroidNotificationsSeen(allForBanners.map((n) => n.id));

        if (seenNotifIdsRef.current === null) {
          seenNotifIdsRef.current = new Set(allForBanners.map((n) => n.id));
          return;
        }

        const fresh = allForBanners
          .filter((n) => n.is_read === 0 && !seenNotifIdsRef.current!.has(n.id))
          .reverse();

        for (const n of allForBanners) {
          seenNotifIdsRef.current.add(n.id);
        }

        if (fresh.length > 0) {
          const toBanner: NotificationItem[] = [];
          for (const n of fresh) {
            const viewingSameChat =
              n.type === 'MESSAGE' &&
              !n.target_id &&
              latestTabRef.current === 'messages' &&
              latestChatPeerRef.current === n.actor_id &&
              !document.hidden;

            if (!viewingSameChat) {
              toBanner.push(n);
              dispatchOsNotification(n, () => navigateFromNotification(n));
            }
          }
          if (toBanner.length > 0) {
            setBannerQueue((prev) => [...prev, ...toBanner].slice(-5));
            if (!document.hidden) {
              playNotificationChime();
            }
          }
        }
      } catch {
        // Silent background poll failure
      }
    };

    const intervalId = window.setInterval(pollNotifications, 2500);
    const onVisibility = () => {
      if (!document.hidden) {
        pollNotifications();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);
    // Seed seen IDs immediately for the active account without firing past notifications
    pollNotifications();

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
    };
  }, [user?.id, navigateFromNotification]);

  useEffect(() => {
    const onPopState = () => {
      if (sidebarOpen) {
        setSidebarOpen(false);
        return;
      }
      const win = window as unknown as { __booSubBack?: (() => boolean) | null };
      if (win.__booSubBack && win.__booSubBack()) {
        return;
      }
      isPoppingRef.current = true;
      navStackRef.current.pop();
      const params = new URLSearchParams(window.location.search);
      const nextTab = params.get('tab') as MainTab | null;
      const nextSec = params.get('section') as SafetySubTab | null;
      setTab(nextTab && VALID_TABS.has(nextTab) ? nextTab : 'home');
      setSafetySubTab(nextSec && VALID_SAFETY_TABS.has(nextSec) ? nextSec : 'hub');
      setViewingProfileId(params.get('profile'));
      setChatPeerId(params.get('chat'));
      setSearchInitialQuery(params.get('q') || '');
      setActivePostId(params.get('post'));
      setActiveReplyId(params.get('reply'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [sidebarOpen]);

  useEffect(() => {
    if (!sidebarOpen || !user) return;
    apiRequest<{ joined: CommunitySummary[] }>('/api/communities')
      .then((res) => {
        const list = res.joined || [];
        setSidebarCommunities(list);
        setCached('communities:joined', list);
      })
      .catch(() => {});
  }, [sidebarOpen, user]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const initialH = window.innerHeight;
    const onResize = () => {
      setKeyboardOpen(vv.height < initialH * 0.78);
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('aegis_theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0E1116' : '#FFFFFF');
    const androidTheme = (window as {
      AndroidTheme?: { setTheme: (t: string) => void; getSafeTop?: () => number; getSafeBottom?: () => number };
    }).AndroidTheme;
    androidTheme?.setTheme(theme);
    if (androidTheme?.getSafeTop) {
      const top = androidTheme.getSafeTop();
      if (top > 0) document.documentElement.style.setProperty('--safe-top', `${top}px`);
    }
    if (androidTheme?.getSafeBottom) {
      const bottom = androidTheme.getSafeBottom();
      if (bottom > 0) document.documentElement.style.setProperty('--safe-bottom', `${bottom}px`);
    }
  }, [theme]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  // Modals
  const [showNewAppt, setShowNewAppt] = useState(false);
  const [checkoutAppt, setCheckoutAppt] = useState<Appointment | null>(null);
  const [checkoutPin, setCheckoutPin] = useState('');
  const [resolveSosId, setResolveSosId] = useState<string | null>(null);
  const [resolvePin, setResolvePin] = useState('');
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [setupSafePin, setSetupSafePin] = useState('');
  const [setupDuressPin, setSetupDuressPin] = useState('');
  const [pendingSosType, setPendingSosType] = useState<'MANUAL_PANIC' | 'SILENT_DURESS' | null>(null);
  const [savingPins, setSavingPins] = useState(false);
  const [simulatingGps, setSimulatingGps] = useState(false);

  // New Appointment Form
  const [apptCounterparty, setApptCounterparty] = useState('');
  const [apptArea, setApptArea] = useState('Victoria Island, Lagos');
  const [apptVenue, setApptVenue] = useState('');
  const [apptDuration, setApptDuration] = useState(60);
  const [apptInterval, setApptInterval] = useState(30);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4200);
  }, []);

  const refreshAll = useCallback(async () => {
    const me = await apiRequest<{ user: User; kyc: KycSubmission | null; healthPass: HealthPass | null }>('/api/auth/me');
    setUser(me.user);
    setKyc(me.kyc);
    setHealthPass(me.healthPass);
    const activeToken = getStoredToken();
    if (activeToken) {
      setSavedAccounts(upsertSavedAccount(me.user, activeToken));
    }

    // Fetch secondary data in parallel without blocking initial render / feed load
    void Promise.all([
      apiRequest<{ profiles: ProfileSummary[] }>('/api/profiles').catch(() => null),
      apiRequest<{ contacts: TrustedContact[] }>('/api/contacts').catch(() => null),
      apiRequest<{ appointments: Appointment[] }>('/api/appointments').catch(() => null),
      apiRequest<{ alerts: SosAlert[]; notificationLogs: NotificationLog[] }>('/api/sos').catch(() => null),
      apiRequest<{ notifications: NotificationItem[]; groupedNotifications?: GroupedNotification[]; unreadCount: number; unreadMessagesCount?: number }>('/api/notifications').catch(() => null),
    ]).then(([pRes, cRes, aRes, sRes, nRes]) => {
      if (pRes) {
        setProfiles(pRes.profiles);
        if (pRes.profiles.length > 0) {
          setApptCounterparty((prev) => prev || pRes.profiles[0].id);
        }
      }
      if (cRes) setContacts(cRes.contacts);
      if (aRes) setAppointments(aRes.appointments);
      if (sRes) {
        setSosAlerts(sRes.alerts);
        setLogs(sRes.notificationLogs);
      }
      if (nRes) {
        setNotifications(nRes.notifications);
        setGroupedNotifs(nRes.groupedNotifications || []);
        setUnreadNotifs(nRes.unreadCount);
        if (typeof nRes.unreadMessagesCount === 'number') {
          setUnreadMessages(nRes.unreadMessagesCount);
        }
      }
    });
  }, []);

  useEffect(() => {
    if (authLifecycle.state === 'initializing' || authLifecycle.state === 'restoring_session') {
      setBooting(true);
      return;
    }
    if (
      authLifecycle.state === 'unauthenticated' ||
      authLifecycle.state === 'recoverable_error' ||
      authLifecycle.state === 'storage_error'
    ) {
      setBooting(false);
      setMinSplashDone(true);
      return;
    }
    if (authLifecycle.state !== 'authenticated' || !getStoredToken()) {
      return;
    }
    if (user && (!authLifecycle.activeUserId || user.id === authLifecycle.activeUserId)) {
      setBooting(false);
      setMinSplashDone(true);
      return;
    }

    const timer = window.setTimeout(() => setMinSplashDone(true), 80);
    // A 401 only signs the user out after several spaced retries, so a transient server hiccup
    // (cold start, DB reconnect) never ejects a valid session.
    const attempt = async () => {
      let lastErr: unknown;
      for (let i = 0; i < 3; i += 1) {
        try {
          await refreshAll();
          return;
        } catch (err) {
          lastErr = err;
          if (!(err instanceof ApiError && err.status === 401)) throw err;
          await new Promise((r) => window.setTimeout(r, 1200 * (i + 1)));
        }
      }
      throw lastErr;
    };
    attempt()
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          setStoredToken(null);
          setUser(null);
        } else {
          showToast(err instanceof Error ? err.message : 'Unable to reach server. Please retry.', true);
        }
      })
      .finally(() => setBooting(false));
    return () => window.clearTimeout(timer);
  }, [authLifecycle.state, authLifecycle.activeUserId, refreshAll, showToast]);

  useEffect(() => {
    if (authLifecycle.state !== 'recoverable_error') return;
    const tryRecover = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void retrySessionRestore();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tryRecover();
    };
    window.addEventListener('online', tryRecover);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', tryRecover);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authLifecycle.state]);

  const activeAppt = appointments.find((a) => ['CHECKED_IN', 'OVERDUE', 'SOS_ACTIVE'].includes(a.status)) || null;
  const activeSos = sosAlerts.find((s) => s.status === 'ACTIVE') || null;
  const [locationAccess, setLocationAccess] = useState<'granted' | 'denied' | 'prompt'>('prompt');

  // Stream live GPS pings only during an active Safety Check-In appointment (never overwrite profile location)
  useEffect(() => {
    if (!user || !activeAppt || !('geolocation' in navigator)) return;
    let lastPingAt = 0;

    const handleCoords = (pos: GeolocationPosition) => {
      setLocationAccess('granted');
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const now = Date.now();

      if (now - lastPingAt > 15_000) {
        lastPingAt = now;
        apiRequest(`/api/appointments/${activeAppt.id}/location`, {
          method: 'POST',
          body: { lat, lng, accuracy: Math.round(pos.coords.accuracy || 15), source: 'GPS' },
        }).catch(() => {});
      }
    };

    const handleErr = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setLocationAccess('denied');
      }
    };

    const watchId = navigator.geolocation.watchPosition(handleCoords, handleErr, {
      enableHighAccuracy: false,
      maximumAge: 60_000,
      timeout: 15_000,
    });

    return () => navigator.geolocation.clearWatch(watchId);
  }, [user?.id, activeAppt?.id]);

  useEffect(() => {
    if (!import.meta.env.DEV || !simulatingGps || !activeAppt) return;
    let step = 0;
    const baseLat = activeAppt.last_lat ?? 6.4281;
    const baseLng = activeAppt.last_lng ?? 3.4219;
    const timer = window.setInterval(async () => {
      step += 1;
      const lat = Number((baseLat + step * 0.00055).toFixed(6));
      const lng = Number((baseLng + Math.sin(step) * 0.00045).toFixed(6));
      try {
        await apiRequest(`/api/appointments/${activeAppt.id}/location`, {
          method: 'POST',
          body: { lat, lng, accuracy: 9, batteryPct: Math.max(20, 90 - step), source: 'SIMULATED' },
        });
        await refreshAll();
      } catch {
        setSimulatingGps(false);
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [simulatingGps, activeAppt?.id, refreshAll]);

  if (trackToken) {
    return (
      <Suspense fallback={null}>
        <LiveTrackView
          shareToken={trackToken}
          onBack={() => {
            setTrackToken(null);
            window.history.replaceState({}, '', '/');
          }}
        />
      </Suspense>
    );
  }

  if (
    booting ||
    authLifecycle.state === 'initializing' ||
    authLifecycle.state === 'restoring_session' ||
    (user && !minSplashDone)
  ) {
    return (
      <div className="app-shell">
        <main
          className="main-content"
          style={{
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '100dvh',
            paddingTop: 'var(--safe-top, 0px)',
            paddingBottom: 'var(--safe-bottom, 0px)',
            gap: 12,
          }}
        >
          <BooLogo height={56} animated />
        </main>
      </div>
    );
  }

  if (!user) {
    if (
      (authLifecycle.state === 'recoverable_error' || authLifecycle.state === 'storage_error') &&
      authScreen === 'welcome'
    ) {
      const isCorruptedStorage =
        authLifecycle.state === 'storage_error' && authLifecycle.errorCode === 'PREFS_CORRUPTED';
      return (
        <div className="app-shell">
          <main
            className="main-content"
            style={{
              justifyContent: 'center',
              alignItems: 'center',
              minHeight: '100dvh',
              padding: 24,
              paddingTop: 'calc(var(--safe-top, 0px) + 24px)',
              paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)',
              textAlign: 'center',
              gap: 14,
            }}
          >
            <BooLogo height={44} />
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>
              {isCorruptedStorage
                ? 'Secure Storage Needs Reset'
                : authLifecycle.state === 'storage_error'
                  ? 'Secure Storage Unavailable'
                  : 'Connection Paused'}
            </h2>
            <p className="muted" style={{ maxWidth: 340, fontSize: 13.5, lineHeight: 1.5, margin: 0 }}>
              {authLifecycle.errorMessage || 'Unable to restore your session right now. Your saved accounts are safe.'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 280, marginTop: 8 }}>
              {!isCorruptedStorage && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void retrySessionRestore()}
                  style={{ width: '100%', height: 44 }}
                >
                  Retry Session Restore
                </button>
              )}
              {isCorruptedStorage && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    const ok = await resetCorruptedSecureStorage();
                    if (ok) {
                      setAuthScreen('login');
                    } else {
                      showToast('Unable to reset device secure storage.', true);
                    }
                  }}
                  style={{ width: '100%', height: 44 }}
                >
                  Reset Secure Storage & Sign In
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setAuthScreen('login')}
                style={{ width: '100%', height: 44 }}
              >
                Sign in manually
              </button>
            </div>
          </main>
        </div>
      );
    }
    if (isOAuthAuthorize && !oauthForceLogin) {
      return (
        <Suspense fallback={null}>
          <OAuthAuthorizeView
            user={user}
            onRequireLogin={() => {
              setAuthScreen('login');
              setOauthForceLogin(true);
            }}
          />
        </Suspense>
      );
    }

    if (authScreen === 'welcome') {
      return (
        <WelcomeSplash
          onGetStarted={() => setAuthScreen('register')}
          onSignIn={() => setAuthScreen('login')}
        />
      );
    }
    return (
      <AuthView
        initialMode={authScreen === 'register' ? 'register' : 'login'}
        onBackToWelcome={() => setAuthScreen('welcome')}
        onAuthenticated={async (loggedInUser) => {
          setUser(loggedInUser);
          setOauthForceLogin(false);
          await refreshAll();
        }}
      />
    );
  }

  if (isOAuthAuthorize) {
    return (
      <Suspense fallback={null}>
        <OAuthAuthorizeView
          user={user}
          onRequireLogin={() => {
            setAuthScreen('login');
            setOauthForceLogin(true);
          }}
        />
      </Suspense>
    );
  }

  if (addAccountMode) {
    return (
      <AuthView
        initialMode={addAccountMode}
        onBackToWelcome={() => {
          if (prevTokenBeforeAddRef.current) {
            setStoredToken(prevTokenBeforeAddRef.current);
          }
          setAddAccountMode(null);
        }}
        onAuthenticated={async (newUser) => {
          setAddAccountMode(null);
          setAddAccountChoiceOpen(false);
          setShowAccountsSheet(false);
          setSidebarOpen(false);
          setViewingProfileId(null);
          setActivePostId(null);
          setChatPeerId(null);
          setTab('home');
          setUser(newUser);
          await refreshAll();
          showToast(`Signed in as @${newUser.username}`);
        }}
      />
    );
  }

  const openProfile = (usernameOrId: string) => {
    setActivePostId(null);
    setActiveReplyId(null);
    setActiveCommunityId(null);
    if (usernameOrId === user.username || usernameOrId === user.id) {
      setViewingProfileId(null);
    } else {
      setViewingProfileId(usernameOrId);
    }
    setTab('profile');
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
  };

  const openChatWith = (peerId: string) => {
    setChatPeerId(peerId);
    setTab('messages');
  };

  const openBookingWith = (peerId: string) => {
    setApptCounterparty(peerId);
    setTab('safety');
    setSafetySubTab('appointments');
    setShowNewAppt(true);
  };

  const handleTriggerSos = async (triggerType: 'MANUAL_PANIC' | 'SILENT_DURESS' = 'MANUAL_PANIC', bypassPinGate = false) => {
    if (!bypassPinGate && !user?.safety_pins_configured) {
      setPendingSosType(triggerType);
      setSetupSafePin('');
      setSetupDuressPin('');
      setShowPinSetup(true);
      return;
    }
    try {
      const pos = await getRealDevicePosition();
      const res = await apiRequest<{ dispatched: unknown[] }>('/api/sos/trigger', {
        method: 'POST',
        body: {
          appointmentId: activeAppt?.id ?? null,
          lat: pos.lat,
          lng: pos.lng,
          triggerType,
        },
      });
      await refreshAll();
      showToast(
        triggerType === 'SILENT_DURESS'
          ? `Silent SOS dispatched to ${res.dispatched.length} channel(s).`
          : `EMERGENCY SOS ACTIVE — Alerted ${res.dispatched.length} channel(s) with GPS.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SOS dispatch failed.';
      if (msg.toLowerCase().includes('safe pin')) {
        setPendingSosType(triggerType);
        setShowPinSetup(true);
      }
      showToast(msg, true);
    }
  };

  const handleSaveSafetyPins = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(setupSafePin) || !/^\d{4,6}$/.test(setupDuressPin)) {
      showToast('Both Safe PIN and Duress PIN must be 4–6 digits.', true);
      return;
    }
    if (setupSafePin === setupDuressPin) {
      showToast('Safe PIN and Silent Duress PIN must be different.', true);
      return;
    }
    setSavingPins(true);
    try {
      await apiRequest('/api/settings/pins', {
        method: 'POST',
        body: { safePin: setupSafePin, duressPin: setupDuressPin },
      });
      setUser((prev) => (prev ? { ...prev, safety_pins_configured: true } : prev));
      setShowPinSetup(false);
      setSetupSafePin('');
      setSetupDuressPin('');
      showToast('Safety PINs saved to your profile. You can now use SOS safely.');
      setPendingSosType(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save Safety PINs.', true);
    } finally {
      setSavingPins(false);
    }
  };

  const handleResolveSos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveSosId) return;
    try {
      await apiRequest(`/api/sos/${resolveSosId}/resolve`, {
        method: 'POST',
        body: { pin: resolvePin, resolution: 'RESOLVED' },
      });
      setResolveSosId(null);
      setResolvePin('');
      await refreshAll();
      showToast('All-clear sent to your trusted contacts.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to resolve SOS.', true);
    }
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const scheduledStart = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await apiRequest('/api/appointments', {
        method: 'POST',
        body: {
          counterpartyId: apptCounterparty,
          scheduledStart,
          durationMinutes: Number(apptDuration),
          area: apptArea,
          venueNote: apptVenue,
          checkinIntervalMinutes: Number(apptInterval),
        },
      });
      setShowNewAppt(false);
      setApptVenue('');
      await refreshAll();
      showToast('Appointment booked. Confirm & Check-In when arriving.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create appointment.', true);
    }
  };

  const handleCheckIn = async (apptId: string) => {
    try {
      const pos = await getRealDevicePosition();
      const res = await apiRequest<{ dispatched: unknown[] }>(`/api/appointments/${apptId}/checkin`, {
        method: 'POST',
        body: { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, batteryPct: 89, source: pos.source },
      });
      await refreshAll();
      showToast(`Checked in (${pos.source} GPS). Live safety link sent to ${res.dispatched.length} channel(s).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Check-in failed.', true);
    }
  };

  const handleSafePing = async (apptId: string) => {
    try {
      const pos = await getRealDevicePosition();
      await apiRequest(`/api/appointments/${apptId}/safe-ping`, {
        method: 'POST',
        body: { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, batteryPct: 86, source: pos.source },
      });
      await refreshAll();
      showToast('Safe check-in confirmed. Timer reset.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Safe ping failed.', true);
    }
  };

  const handleCheckOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutAppt) return;
    try {
      const pos = await getRealDevicePosition();
      await apiRequest(`/api/appointments/${checkoutAppt.id}/checkout`, {
        method: 'POST',
        body: { pin: checkoutPin, lat: pos.lat, lng: pos.lng },
      });
      setCheckoutAppt(null);
      setCheckoutPin('');
      setSimulatingGps(false);
      await refreshAll();
      showToast('Checked out safely. Live tracking closed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Check-out failed.', true);
    }
  };

  const openLiveTrack = (shareToken: string) => {
    window.history.pushState({}, '', `/track/${shareToken}`);
    setTrackToken(shareToken);
  };

  const copyShareLink = (shareToken: string) => {
    const url = `${getPublicOrigin()}/track/${shareToken}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast('Live Safety Link copied.');
  };

  const handleSwitchAccount = async (acct: SavedAccount) => {
    if (acct.id === user.id) {
      setShowAccountsSheet(false);
      return;
    }
    setShowAccountsSheet(false);
    setAddAccountChoiceOpen(false);
    setSidebarOpen(false);
    try {
      const result = await switchToSavedAccount(acct.id);
      if (!result.ok) {
        if (result.reason === 'ALREADY_SWITCHING') {
          return;
        }
        if (result.reason === 'INVALID_SESSION') {
          setSavedAccounts(removeSavedAccount(acct.id));
          showToast(`Session expired for @${acct.username}. Please sign in again.`, true);
          startAddAccount('login', true);
          return;
        }
        if (result.reason === 'MISSING_CREDENTIAL' || result.reason === 'ACCOUNT_MISMATCH') {
          showToast(`Please sign in again to switch to @${acct.username}.`, true);
          startAddAccount('login', true);
          return;
        }
        // Network or storage error: previous session was atomically restored; keep saved account
        showToast(result.message || 'Unable to switch account right now.', true);
        return;
      }
      setViewingProfileId(null);
      setActivePostId(null);
      setChatPeerId(null);
      setTab('home');
      await refreshAll();
      showToast(`Switched to @${acct.username}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSavedAccounts(removeSavedAccount(acct.id));
        showToast(`Session expired for @${acct.username}. Please sign in again.`, true);
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to switch account.', true);
      }
    }
  };

  const startAddAccount = (mode: 'login' | 'register', bypassLimit = false) => {
    if (!bypassLimit && savedAccounts.length >= MAX_SAVED_ACCOUNTS) {
      showToast(`You can add up to ${MAX_SAVED_ACCOUNTS} accounts.`, true);
      return;
    }
    prevTokenBeforeAddRef.current = getStoredToken();
    setAddAccountChoiceOpen(false);
    setShowAccountsSheet(false);
    setSidebarOpen(false);
    setAddAccountMode(mode);
  };

  const handleLogout = async () => {
    const loggedOutId = user?.id;
    setSidebarOpen(false);
    setShowAccountsSheet(false);
    setAddAccountChoiceOpen(false);
    if (loggedOutId) {
      const remaining = removeSavedAccount(loggedOutId);
      setSavedAccounts(remaining);
    }
    setViewingProfileId(null);
    setActivePostId(null);
    setChatPeerId(null);
    setStoredToken(null);
    setUser(null);
    setAuthScreen('welcome');
    setSimulatingGps(false);
    await logoutSession(loggedOutId);
  };

  const memberDropdownOptions = profiles.map((p) => ({
    value: p.id,
    label: p.display_alias,
    sublabel: `@${p.username} · ${p.kyc_status}`,
  }));

  const needsForceUpdate =
    controlConfig.app.forceUpdate &&
    compareSemver(appVersion, controlConfig.app.minimumVersion) < 0 &&
    user.role !== 'admin';

  if ((controlConfig.app.maintenanceMode && user.role !== 'admin') || needsForceUpdate) {
    return (
      <div className="app-shell">
        <main
          className="main-content"
          style={{
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '100dvh',
            padding: 24,
            textAlign: 'center',
            gap: 14,
          }}
        >
          <BooLogo height={44} />
          <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>
            {needsForceUpdate ? 'Update Required' : 'Scheduled Maintenance'}
          </h2>
          <p className="muted" style={{ maxWidth: 360, fontSize: 13.5, lineHeight: 1.5, margin: 0 }}>
            {needsForceUpdate
              ? `Please update Boo to version ${controlConfig.app.minimumVersion} or newer to continue.`
              : controlConfig.app.maintenanceMessage}
          </p>
        </main>
      </div>
    );
  }

  if (tab === 'admin') {
    return (
      <div style={{ minHeight: '100dvh', background: 'var(--bg-canvas)', color: 'var(--ink-primary)' }}>
        <div
          style={{
            maxWidth: 1120,
            margin: '0 auto',
            padding: 'calc(14px + var(--safe-top, 0px)) 16px calc(32px + var(--safe-bottom, 0px))',
          }}
        >
          <AdminPanel onToast={showToast} />
        </div>
        {toast && (
          <div className={`toast ${toast.isError ? 'toast-error' : ''}`} role="status">
            {toast.msg}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Suspense fallback={null}>
      {controlConfig.app.announcementVisible && controlConfig.app.announcementText && (
        <div
          style={{
            background: 'rgba(16, 185, 129, 0.14)',
            borderBottom: '1px solid var(--border-hairline)',
            padding: '8px 14px',
            fontSize: 12.5,
            textAlign: 'center',
          }}
        >
          <span>{controlConfig.app.announcementText}</span>
        </div>
      )}
      {!activePostId && !activeCommunityId && tab !== 'profile' && tab !== 'reels' && tab !== 'drafts' && tab !== 'search' && tab !== 'creator-studio' && (
      <header className="top-bar">
        <div className="header-left">
          <button
            id="btn-open-sidebar"
            type="button"
            className="header-avatar-btn"
            aria-label="Open menu"
            style={{ position: 'relative' }}
            onClick={() => setSidebarOpen(true)}
          >
            <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={32} />
            {Object.values(otherAccountUnreads).some((c) => c > 0) && (
              <span
                aria-label="Notifications waiting on another account"
                style={{
                  position: 'absolute',
                  top: -1,
                  right: -1,
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  background: 'var(--safe-emerald)',
                  boxShadow: '0 0 0 2px var(--bg-canvas)',
                }}
              />
            )}
          </button>
        </div>

        <div className="header-center">
          {tab === 'home' ? (
            <button
              id="btn-header-logo"
              type="button"
              className="header-logo-btn"
              aria-label="Boo Home"
              onClick={() => {
                setViewingProfileId(null);
                setTab('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <BooLogo height={22} />
            </button>
          ) : (
            <span style={{ fontWeight: 700, fontSize: 17, color: 'var(--ink-primary)' }}>
              {tab === 'notifications'
                ? 'Notifications'
                : tab === 'messages'
                  ? 'Messages'
                  : tab === 'bookmarks'
                    ? 'Bookmarks'
                    : tab === 'wallet'
                      ? 'Wallet'
                      : tab === 'settings'
                        ? 'Settings'
                        : tab === 'safety'
                          ? 'Safety & ID'
                          : ''}
            </span>
          )}
        </div>

        <div className="header-right">
          {activeSos ? (
            <button
              id="btn-header-sos"
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setTab('safety')}
            >
              <ShieldAlert size={13} /> SOS
            </button>
          ) : (tab === 'notifications' || tab === 'messages') ? (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Settings"
              onClick={() => setTab('settings')}
              style={{ width: 34, height: 34, color: 'var(--ink-primary)' }}
            >
              <Settings size={19} />
            </button>
          ) : null}
        </div>
      </header>
      )}

      {/* Slide-out Left Sidebar Drawer */}
      {sidebarOpen && (
        <div className="drawer-backdrop" onClick={() => setSidebarOpen(false)}>
          <aside className="drawer-panel" aria-label="Account menu" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div className="row-between" style={{ alignItems: 'center', marginBottom: 10 }}>
                <Avatar
                  name={user.display_alias}
                  avatarUrl={user.avatar_url}
                  size={44}
                  onClick={() => {
                    setSidebarOpen(false);
                    setViewingProfileId(null);
                    setTab('profile');
                  }}
                />
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  {savedAccounts
                    .filter((a) => a.id !== user.id)
                    .slice(0, 3)
                    .map((acct) => {
                      const acctUnread = otherAccountUnreads[acct.id] || 0;
                      return (
                        <button
                          key={acct.id}
                          type="button"
                          aria-label={
                            acctUnread > 0
                              ? `Switch to @${acct.username} (${acctUnread} notifications)`
                              : `Switch to @${acct.username}`
                          }
                          title={
                            acctUnread > 0
                              ? `Switch to @${acct.username} (${acctUnread} waiting)`
                              : `Switch to @${acct.username}`
                          }
                          onClick={() => void handleSwitchAccount(acct)}
                          style={{
                            position: 'relative',
                            padding: 0,
                            border: 'none',
                            borderRadius: 0,
                            background: 'transparent',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            lineHeight: 0,
                          }}
                        >
                          <Avatar
                            name={acct.display_alias}
                            avatarUrl={acct.avatar_url}
                            size={30}
                            shape={acct.org_verified ? 'square' : undefined}
                          />
                          {acctUnread > 0 && (
                            <span
                              className="tabular"
                              style={{
                                position: 'absolute',
                                top: -6,
                                right: -7,
                                minWidth: 18,
                                height: 18,
                                padding: '0 4.5px',
                                borderRadius: 999,
                                background: 'var(--safe-emerald)',
                                color: '#FFFFFF',
                                fontSize: 10.5,
                                fontWeight: 800,
                                lineHeight: '18px',
                                textAlign: 'center',
                                boxShadow: '0 0 0 2px var(--bg-canvas)',
                                pointerEvents: 'none',
                              }}
                            >
                              {acctUnread > 99 ? '99+' : acctUnread}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  <button
                    id="btn-open-accounts"
                    type="button"
                    aria-label="Accounts"
                    title="Accounts"
                    onClick={() => {
                      setAddAccountChoiceOpen(false);
                      setShowAccountsSheet(true);
                    }}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 999,
                      border: '1px solid var(--border-strong)',
                      background: 'transparent',
                      color: 'var(--ink-primary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <MoreVertical size={16} />
                  </button>
                </div>
              </div>
              <div className="row" style={{ gap: 5 }}>
                <strong style={{ fontSize: 16 }}>{user.display_alias}</strong>
                {(user.kyc_status === 'VERIFIED' || user.org_verified) && (
                  <VerifiedBadge size={14} isOrg={Boolean(user.org_verified)} />
                )}
                {user.affiliated_org && <AffiliateBadge org={user.affiliated_org} size={14} />}
              </div>
              <div className="muted" style={{ fontSize: 13 }}>@{user.username}</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
                {user.precise_location || user.city}
              </div>
            </div>

            <nav className="drawer-nav">
              <button
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setViewingProfileId(null);
                  setTab('profile');
                }}
              >
                <span className="drawer-item-left"><UserIcon size={18} /> Profile</span>
              </button>

              <button
                id="btn-open-bookmarks"
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setActivePostId(null);
                  setTab('bookmarks');
                }}
              >
                <span className="drawer-item-left"><Bookmark size={18} /> Bookmarks</span>
              </button>

              <button
                id="btn-open-drafts"
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setActivePostId(null);
                  setDraftsInitialTab('saved');
                  setTab('drafts');
                }}
              >
                <span className="drawer-item-left"><PenLine size={18} /> Drafts</span>
              </button>

              <button
                id="btn-open-communities"
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setSidebarCommunitiesOpen(true);
                }}
              >
                <span className="drawer-item-left"><Users size={18} /> Communities</span>
                {sidebarCommunities.length > 0 && (
                  <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{sidebarCommunities.length}</span>
                )}
              </button>

              <button
                id="btn-open-wallet"
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setTab('wallet');
                }}
              >
                <span className="drawer-item-left"><Wallet size={18} /> Wallet</span>
              </button>

              <button
                id="btn-open-safety"
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setSafetySubTab('hub');
                  setTab('safety');
                }}
              >
                <span className="drawer-item-left">
                  {activeSos ? <ShieldAlert size={18} color="#D92D20" /> : <ShieldCheck size={18} />}
                  Safety &amp; SOS
                </span>
                {activeSos && <span className="badge badge-sos">Active</span>}
                {!activeSos && activeAppt && <span className="badge badge-safe">Live</span>}
              </button>

              <button
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setSafetySubTab('appointments');
                  setTab('safety');
                }}
              >
                <span className="drawer-item-left"><CalendarCheck size={18} /> Check-Ins</span>
              </button>

              <button
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setSafetySubTab('contacts');
                  setTab('safety');
                }}
              >
                <span className="drawer-item-left"><Users size={18} /> Trusted contacts</span>
              </button>

              <button
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setSafetySubTab('kyc');
                  setTab('safety');
                }}
              >
                <span className="drawer-item-left"><ShieldCheck size={18} /> ID verification</span>
                {user.kyc_status === 'VERIFIED' && <span className="badge badge-safe">Verified</span>}
              </button>

              <button
                id="btn-open-creator-studio"
                type="button"
                className={`drawer-item ${tab === 'creator-studio' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setActivePostId(null);
                  setTab('creator-studio');
                }}
              >
                <span className="drawer-item-left"><Sparkles size={18} /> Creator Studio</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  Soon
                </span>
              </button>
            </nav>

            <div className="drawer-footer">
              <button
                id="btn-toggle-theme"
                type="button"
                className="drawer-item"
                role="switch"
                aria-checked={theme === 'dark'}
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              >
                <span className="drawer-item-left">
                  {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                  Dark mode
                </span>
                <span className={`theme-switch ${theme === 'dark' ? 'on' : ''}`} aria-hidden="true">
                  <span className="theme-switch-thumb" />
                </span>
              </button>
              <button
                id="btn-open-settings"
                type="button"
                className="drawer-item"
                onClick={() => {
                  setSidebarOpen(false);
                  setTab('settings');
                }}
              >
                <span className="drawer-item-left"><Settings size={18} /> Settings</span>
              </button>
              <button
                id="btn-logout"
                type="button"
                className="drawer-item danger"
                onClick={() => {
                  setSidebarOpen(false);
                  void handleLogout();
                }}
              >
                <span className="drawer-item-left"><LogOut size={18} /> Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* X-style Accounts Switcher & Add Account Bottom Sheet */}
      {showAccountsSheet && (
        <div
          className="drawer-backdrop"
          style={{
            zIndex: 120,
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 0,
          }}
          onClick={() => {
            setShowAccountsSheet(false);
            setAddAccountChoiceOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Accounts"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 520,
              background: 'var(--bg-canvas)',
              borderTop: '1px solid var(--border-hairline)',
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              padding: '10px 20px calc(var(--safe-bottom, 0px) + 20px)',
              boxShadow: '0 -12px 40px rgba(0, 0, 0, 0.35)',
            }}
          >
            <div
              aria-hidden="true"
              style={{
                width: 38,
                height: 4,
                borderRadius: 999,
                background: 'var(--border-strong)',
                margin: '0 auto 14px',
                opacity: 0.65,
              }}
            />

            <div className="row-between" style={{ alignItems: 'center', marginBottom: 14 }}>
              <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                <strong style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>
                  {addAccountChoiceOpen ? 'Add an account' : 'Accounts'}
                </strong>
                {!addAccountChoiceOpen && (
                  <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {Math.max(1, savedAccounts.length)}/{MAX_SAVED_ACCOUNTS}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close accounts"
                onClick={() => {
                  setShowAccountsSheet(false);
                  setAddAccountChoiceOpen(false);
                }}
              >
                <X size={18} />
              </button>
            </div>

            {!addAccountChoiceOpen ? (
              <>
                <div
                  style={{
                    borderTop: '1px solid var(--border-hairline)',
                    margin: '0 -20px 16px',
                    maxHeight: '48dvh',
                    overflowY: 'auto',
                  }}
                >
                  {(savedAccounts.length > 0
                    ? savedAccounts
                    : [
                        {
                          id: user.id,
                          username: user.username,
                          display_alias: user.display_alias,
                          avatar_url: user.avatar_url,
                          kyc_status: user.kyc_status,
                          org_verified: Boolean(user.org_verified),
                          affiliated_org: user.affiliated_org || null,
                          token: getStoredToken() || '',
                        },
                      ]
                  ).map((acct) => {
                    const isActive = acct.id === user.id;
                    return (
                      <div
                        key={acct.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handleSwitchAccount(acct)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleSwitchAccount(acct);
                          }
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: '12px 20px',
                          borderBottom: '1px solid var(--border-hairline)',
                          background: isActive ? 'rgba(16, 185, 129, 0.06)' : 'transparent',
                          color: 'var(--ink-primary)',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ position: 'relative', flexShrink: 0 }}>
                          <Avatar name={acct.display_alias} avatarUrl={acct.avatar_url} size={42} />
                          {!isActive && (otherAccountUnreads[acct.id] || 0) > 0 && (
                            <span
                              className="tabular"
                              style={{
                                position: 'absolute',
                                top: -4,
                                right: -5,
                                minWidth: 19,
                                height: 19,
                                padding: '0 5px',
                                borderRadius: 999,
                                background: 'var(--safe-emerald)',
                                color: '#FFFFFF',
                                fontSize: 10.5,
                                fontWeight: 800,
                                lineHeight: '19px',
                                textAlign: 'center',
                                boxShadow: '0 0 0 2px var(--bg-canvas)',
                              }}
                            >
                              {otherAccountUnreads[acct.id] > 99 ? '99+' : otherAccountUnreads[acct.id]}
                            </span>
                          )}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row" style={{ gap: 5, alignItems: 'center' }}>
                            <strong
                              style={{
                                fontSize: 15,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {acct.display_alias}
                            </strong>
                            {(acct.kyc_status === 'VERIFIED' || acct.org_verified) && (
                              <VerifiedBadge size={13} isOrg={Boolean(acct.org_verified)} />
                            )}
                            {acct.affiliated_org && <AffiliateBadge org={acct.affiliated_org} size={13} />}
                          </div>
                          <div className="muted" style={{ fontSize: 13 }}>
                            @{acct.username}
                          </div>
                        </div>
                        {isActive && (
                          <span
                            aria-label="Active account"
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 999,
                              background: '#10B981',
                              color: '#FFFFFF',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Check size={14} strokeWidth={3} />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  id="btn-add-account"
                  type="button"
                  className="btn btn-secondary btn-block"
                  disabled={savedAccounts.length >= MAX_SAVED_ACCOUNTS}
                  style={{
                    height: 46,
                    borderRadius: 999,
                    fontSize: 15,
                    fontWeight: 700,
                    opacity: savedAccounts.length >= MAX_SAVED_ACCOUNTS ? 0.5 : 1,
                  }}
                  onClick={() => setAddAccountChoiceOpen(true)}
                >
                  {savedAccounts.length >= MAX_SAVED_ACCOUNTS
                    ? `Maximum ${MAX_SAVED_ACCOUNTS} accounts reached`
                    : 'Add an account'}
                </button>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button
                  id="btn-add-account-signup"
                  type="button"
                  className="btn btn-safe btn-block"
                  style={{
                    height: 48,
                    borderRadius: 999,
                    fontSize: 15,
                    fontWeight: 700,
                    background: '#10B981',
                    color: '#FFFFFF',
                    border: 'none',
                  }}
                  onClick={() => startAddAccount('register')}
                >
                  <UserPlus size={18} /> Create a new account
                </button>
                <button
                  id="btn-add-account-login"
                  type="button"
                  className="btn btn-secondary btn-block"
                  style={{
                    height: 48,
                    borderRadius: 999,
                    fontSize: 15,
                    fontWeight: 700,
                  }}
                  onClick={() => startAddAccount('login')}
                >
                  <LogIn size={18} /> Log in to an existing account
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  style={{ height: 42, borderRadius: 999, fontSize: 14 }}
                  onClick={() => setAddAccountChoiceOpen(false)}
                >
                  Back
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <main className="main-content">
        {/* Compact, Clean Active SOS Status Bar (inside Safety tab only) */}
        {activeSos && tab === 'safety' && !activePostId && (
          <div style={{ padding: '12px 16px 0' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 14px',
                borderRadius: 14,
                background: 'rgba(217, 45, 32, 0.1)',
                border: '1px solid rgba(217, 45, 32, 0.24)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6, color: 'var(--sos-crimson)', fontWeight: 700, fontSize: 13.5 }}>
                  <AlertTriangle size={15} />
                  <span>SOS Active</span>
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Emergency contacts notified with your live GPS
                </div>
              </div>
              <button
                id="btn-open-standdown"
                type="button"
                className="btn btn-danger btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => setResolveSosId(activeSos.id)}
              >
                Stand Down
              </button>
            </div>
          </div>
        )}

        {/* Sleek Floating SOS Pill (above bottom nav, never enters status bar or clutters pages) */}
        {activeSos && tab !== 'safety' && !keyboardOpen && (
          <div
            style={{
              position: 'fixed',
              left: '50%',
              transform: 'translateX(-50%)',
              bottom: 'calc(68px + var(--safe-bottom, 0px))',
              zIndex: 40,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 6px 6px 14px',
              borderRadius: 999,
              background: '#181B20',
              color: '#FFFFFF',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
              maxWidth: 'calc(100vw - 32px)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setActivePostId(null);
                setTab('safety');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                border: 'none',
                background: 'transparent',
                color: '#FFFFFF',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                padding: 0,
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: '#EF4444',
                  boxShadow: '0 0 0 3px rgba(239, 68, 68, 0.3)',
                  flexShrink: 0,
                }}
              />
              <span>SOS Active</span>
            </button>
            <button
              id="btn-floating-standdown"
              type="button"
              onClick={() => setResolveSosId(activeSos.id)}
              style={{
                border: 'none',
                borderRadius: 999,
                background: '#EF4444',
                color: '#FFFFFF',
                fontSize: 12,
                fontWeight: 600,
                padding: '6px 12px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Stand Down
            </button>
          </div>
        )}

        {activeCommunityId && !activePostId ? (
          <CommunityDetailView
            communityId={activeCommunityId}
            user={user}
            onBack={() => setActiveCommunityId(null)}
            onComposeInCommunity={(comm) => setComposeCommunity(comm)}
            onOpenProfile={(uname) => {
              setActiveCommunityId(null);
              openProfile(uname);
            }}
            onOpenPost={(pid) => {
              setActiveCommunityId(null);
              openPost(pid);
            }}
            onJoinedChange={() => setSubRefreshKey((k) => k + 1)}
            onToast={showToast}
          />
        ) : activePostId ? (
          <PostDetailView
            postId={activePostId}
            initialReplyId={activeReplyId}
            currentUser={user}
            refreshKey={subRefreshKey}
            onBack={() => {
              setActivePostId(null);
              setActiveReplyId(null);
            }}
            onOpenProfile={(id) => {
              setActivePostId(null);
              setActiveReplyId(null);
              openProfile(id);
            }}
            onOpenPost={(id) => openPost(id)}
            onSharePost={setSharingPost}
            onQuotePost={setQuotingPost}
            onQuoteComment={setQuotingComment}
            onClickHashtag={(tag) => {
              setActivePostId(null);
              setActiveReplyId(null);
              setSearchInitialQuery(`#${tag}`);
              setTab('search');
            }}
            onRequestSubscribe={setSubscribeTarget}
            onReportUser={setReportTarget}
            onOpenAnalytics={setAnalyticsPostId}
            onToast={showToast}
          />
        ) : (
          <>
            {tab === 'creator-studio' && (
              <CreatorStudioPanel
                currentUserId={user.id}
                onBack={() => setTab('home')}
                onOpenPost={(pid) => openPost(pid)}
                onOpenAnalytics={(pid) => setAnalyticsPostId(pid)}
              />
            )}

            {tab === 'reels' && (
              <ReelsView
                currentUser={user}
                onOpenProfile={openProfile}
                onSharePost={setSharingPost}
                onRequestSubscribe={setSubscribeTarget}
                onToast={showToast}
              />
            )}

            {tab === 'home' && (
              <PullToRefresh
                variant="logo"
                onRefresh={async () => {
                  setSubRefreshKey((k) => k + 1);
                  await Promise.all([
                    refreshAll(),
                    new Promise((r) => setTimeout(r, 350)),
                  ]);
                }}
              >
                <HomeFeed
                user={user}
                profiles={profiles}
                refreshKey={subRefreshKey}
                onOpenProfile={openProfile}
                onOpenPost={openPost}
                onOpenCommunity={(cid) => setActiveCommunityId(cid)}
                onSharePost={setSharingPost}
                onQuotePost={setQuotingPost}
                onClickHashtag={(tag) => {
                  setSearchInitialQuery(`#${tag}`);
                  setTab('search');
                }}
                onRequestSubscribe={setSubscribeTarget}
                onReportUser={setReportTarget}
                onToast={showToast}
              />
              </PullToRefresh>
            )}

            {tab === 'search' && (
              <PullToRefresh
                variant="spinner"
                safeTop
                onRefresh={async () => {
                  setSubRefreshKey((k) => k + 1);
                  await Promise.all([
                    refreshAll(),
                    new Promise((r) => setTimeout(r, 350)),
                  ]);
                }}
              >
                <SearchPanel
                  initialQuery={searchInitialQuery}
                  currentUserId={user.id}
                  userAvatar={user.avatar_url}
                  userAlias={user.display_alias}
                  refreshKey={subRefreshKey}
                  onOpenSidebar={() => setSidebarOpen(true)}
                  onOpenSettings={() => setTab('settings')}
                  onOpenProfile={openProfile}
                  onOpenPost={openPost}
                  onSharePost={setSharingPost}
                  onQuotePost={setQuotingPost}
                  onRequestSubscribe={setSubscribeTarget}
                  onReportUser={setReportTarget}
                  onToast={showToast}
                />
              </PullToRefresh>
            )}

            {tab === 'bookmarks' && (
              <PullToRefresh
                variant="spinner"
                onRefresh={async () => {
                  setSubRefreshKey((k) => k + 1);
                  await Promise.all([
                    refreshAll(),
                    new Promise((r) => setTimeout(r, 350)),
                  ]);
                }}
              >
                <BookmarksPanel
                  onOpenProfile={openProfile}
                  onOpenPost={openPost}
                  onSharePost={setSharingPost}
                  onClickHashtag={(tag) => {
                    setSearchInitialQuery(`#${tag}`);
                    setTab('search');
                  }}
                  onToast={showToast}
                />
              </PullToRefresh>
            )}

            {tab === 'drafts' && (
              <DraftsPanel
                initialTab={draftsInitialTab}
                onBack={() => setTab('home')}
                onOpenDraftInComposer={(draft) => setEditingDraft(draft)}
                onPostPublished={(postId) => {
                  setSubRefreshKey((k) => k + 1);
                  refreshAll();
                  openPost(postId);
                }}
                onToast={showToast}
              />
            )}

            {tab === 'notifications' && (
              <PullToRefresh
                variant="spinner"
                onRefresh={async () => {
                  await Promise.all([
                    refreshAll(),
                    new Promise((r) => setTimeout(r, 350)),
                  ]);
                }}
              >
                <NotificationsPanel
                  items={notifications}
                  groupedItems={groupedNotifs}
                  onRefresh={refreshAll}
                  onOpenProfile={openProfile}
                  onOpenPost={openPost}
                  onOpenChat={openChatWith}
                  onOpenOrgSettings={openOrgSettings}
                />
              </PullToRefresh>
            )}

            {tab === 'messages' && (
              <PullToRefresh
                variant="spinner"
                onRefresh={async () => {
                  setSubRefreshKey((k) => k + 1);
                  await Promise.all([
                    refreshAll(),
                    new Promise((r) => setTimeout(r, 350)),
                  ]);
                }}
              >
                <MessagesPanel
                  user={user}
                  profiles={profiles}
                  initialPeerId={chatPeerId}
                  initialGroupId={chatGroupId}
                  onClearInitialGroup={() => setChatGroupId(null)}
                  onActivePeerChange={setChatPeerId}
                  onOpenProfile={openProfile}
                  onOpenPost={(id) => openPost(id)}
                  onBookWithUser={openBookingWith}
                  onShareGroupLink={async (url, groupName) => {
                    try {
                      await apiRequest('/api/posts', {
                        method: 'POST',
                        body: { content: `Join ${groupName} on Boo: ${url}` },
                      });
                      showToast(`Posted ${groupName} invite link to your feed!`);
                      setSubRefreshKey((k) => k + 1);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Unable to post group link.', true);
                    }
                  }}
                  onToast={showToast}
                />
              </PullToRefresh>
            )}

            {tab === 'wallet' && (
              <WalletPanel onBack={() => setTab('home')} onToast={showToast} />
            )}



            {tab === 'settings' && (
              <SettingsPanel
                user={user}
                locationAccess={locationAccess}
                initialSection={settingsInitialSection}
                onClearInitialSection={() => setSettingsInitialSection(null)}
                onRefresh={refreshAll}
                onOpenSafetyTab={(sub) => {
                  setSafetySubTab(sub);
                  setTab('safety');
                }}
                onLogout={handleLogout}
                onToast={showToast}
              />
            )}

            {tab === 'profile' && (
              <ProfilePanel
                currentUser={user}
                profileIdentifier={viewingProfileId || user.username}
                isViewingOther={Boolean(viewingProfileId)}
                refreshKey={subRefreshKey}
                onBack={() => {
                  setViewingProfileId(null);
                  setTab('home');
                }}
                onOpenProfile={openProfile}
                onOpenPost={openPost}
                onOpenCommunity={(cid) => setActiveCommunityId(cid)}
                onSharePost={setSharingPost}
                onQuotePost={setQuotingPost}
                onClickHashtag={(tag) => {
                  setSearchInitialQuery(`#${tag}`);
                  setTab('search');
                }}
                onMessageUser={openChatWith}
                onBookWithUser={openBookingWith}
                onOpenWallet={() => setTab('wallet')}
                onProfileUpdated={refreshAll}
                onRequestSubscribe={setSubscribeTarget}
                onReportUser={setReportTarget}
                onToast={showToast}
              />
            )}
          </>
        )}

        <PostAnalyticsModal
          postId={analyticsPostId}
          onClose={() => setAnalyticsPostId(null)}
        />

        <ProfileComposeModal
          user={user}
          open={Boolean(composeCommunity)}
          defaultCommunity={composeCommunity}
          onClose={() => setComposeCommunity(null)}
          onPublished={() => {
            setSubRefreshKey((k) => k + 1);
          }}
          onToast={showToast}
        />

        {!activePostId && tab === 'safety' && (
          <div>
            <div className="underline-tabs" role="tablist" aria-label="Safety modules">
              <button type="button" className={`underline-tab ${safetySubTab === 'hub' ? 'active' : ''}`} onClick={() => setSafetySubTab('hub')}>
                SOS Hub
              </button>
              <button type="button" className={`underline-tab ${safetySubTab === 'appointments' ? 'active' : ''}`} onClick={() => setSafetySubTab('appointments')}>
                Check-Ins
              </button>
              <button type="button" className={`underline-tab ${safetySubTab === 'contacts' ? 'active' : ''}`} onClick={() => setSafetySubTab('contacts')}>
                Contacts
              </button>
              <button type="button" className={`underline-tab ${safetySubTab === 'kyc' ? 'active' : ''}`} onClick={() => setSafetySubTab('kyc')}>
                Verify
              </button>
            </div>

            <div className="section-pad">
              {safetySubTab === 'hub' && (
                <>
                  <HoldSosButton onTrigger={() => handleTriggerSos('MANUAL_PANIC')} />
                  <div className="row-between card-subtle" style={{ padding: '10px 14px' }}>
                    <span style={{ fontSize: 13 }} className="muted">Discreet silent alert without audio?</span>
                    <button id="btn-silent-sos" className="btn btn-secondary btn-sm" onClick={() => handleTriggerSos('SILENT_DURESS')}>
                      Silent SOS
                    </button>
                  </div>

                  {activeAppt ? (
                    <div className="card-safe">
                      <div className="row-between" style={{ marginBottom: 8 }}>
                        <div className="row" style={{ fontWeight: 700, color: 'var(--safe-emerald)' }}>
                          <Radio size={15} /> Live Session Active
                        </div>
                        <span className="badge badge-safe">{activeAppt.status.replace('_', ' ')}</span>
                      </div>
                      <div style={{ fontWeight: 600, fontSize: 15 }}>{activeAppt.area}</div>
                      {activeAppt.venue_note && <div className="muted" style={{ fontSize: 13 }}>{activeAppt.venue_note}</div>}
                      <div className="divider" />
                      <div className="row-between" style={{ fontSize: 12.5 }}>
                        <span className="muted">Next Check-In Due</span>
                        <span className="mono">{activeAppt.next_checkin_due_at ? new Date(activeAppt.next_checkin_due_at).toLocaleTimeString() : '—'}</span>
                      </div>
                      <div className="row-between" style={{ fontSize: 12.5, marginTop: 4 }}>
                        <span className="muted">Latest GPS</span>
                        <span className="mono">
                          {activeAppt.last_lat !== null && activeAppt.last_lng !== null
                            ? `${activeAppt.last_lat.toFixed(5)}, ${activeAppt.last_lng.toFixed(5)}`
                            : 'Pending'}
                        </span>
                      </div>
                      <div className="grid-2" style={{ marginTop: 12 }}>
                        <button id="btn-im-safe" className="btn btn-safe btn-sm" onClick={() => handleSafePing(activeAppt.id)}>
                          <CheckCircle2 size={14} /> I&apos;m Safe Ping
                        </button>
                        <button id="btn-open-checkout" className="btn btn-primary btn-sm" onClick={() => setCheckoutAppt(activeAppt)}>
                          Check-Out (PIN)
                        </button>
                      </div>
                      <div className="row-wrap" style={{ marginTop: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => openLiveTrack(activeAppt.share_token)}>
                          <MapPin size={13} /> Live Link
                        </button>
                        <button className="btn btn-secondary btn-sm" onClick={() => copyShareLink(activeAppt.share_token)}>
                          <Copy size={13} /> Copy Link
                        </button>
                        {import.meta.env.DEV && (
                          <button
                            className={`btn btn-sm ${simulatingGps ? 'btn-safe' : 'btn-secondary'}`}
                            onClick={() => setSimulatingGps((v) => !v)}
                          >
                            <Navigation size={13} /> {simulatingGps ? 'GPS Sim: ON' : 'Sim GPS'}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="card">
                      <div style={{ fontWeight: 600 }}>No active appointment check-in</div>
                      <p className="muted" style={{ margin: '4px 0 12px', fontSize: 13 }}>
                        Check in when arriving at a verified appointment to share live GPS tracking with your trusted contacts.
                      </p>
                      <button className="btn btn-primary btn-sm" onClick={() => setSafetySubTab('appointments')}>
                        <CalendarCheck size={14} /> Manage Check-Ins
                      </button>
                    </div>
                  )}
                </>
              )}

              {safetySubTab === 'appointments' && (
                <div className="form-stack" style={{ gap: 12 }}>
                  <div className="row-between">
                    <h2 style={{ fontSize: 18 }}>Safety Check-Ins</h2>
                    <button id="btn-new-appt" className="btn btn-primary btn-sm" onClick={() => setShowNewAppt(true)}>
                      <Plus size={14} /> New Check-In
                    </button>
                  </div>
                  {appointments.map((a) => {
                    const otherAlias = user.id === a.provider_id ? a.client_alias : a.provider_alias;
                    const isActive = ['CHECKED_IN', 'OVERDUE', 'SOS_ACTIVE'].includes(a.status);
                    return (
                      <div key={a.id} className={isActive ? 'card-safe' : 'card'}>
                        <div className="row-between" style={{ marginBottom: 4 }}>
                          <strong>{a.area}</strong>
                          <span className={`badge ${a.status === 'SOS_ACTIVE' || a.status === 'OVERDUE' ? 'badge-sos' : isActive || a.status === 'CONFIRMED' ? 'badge-safe' : 'badge-neutral'}`}>
                            {a.status.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="muted" style={{ fontSize: 13 }}>
                          With <strong>{otherAlias}</strong> · {a.duration_minutes}m · Ping every {a.checkin_interval_minutes}m
                        </div>
                        {a.venue_note && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>Venue: {a.venue_note}</div>}
                        <div className="row-wrap" style={{ marginTop: 10 }}>
                          {a.status === 'REQUESTED' && (
                            <button
                              className="btn btn-safe btn-sm"
                              onClick={async () => {
                                await apiRequest(`/api/appointments/${a.id}/confirm`, { method: 'POST' });
                                await refreshAll();
                                showToast('Appointment confirmed.');
                              }}
                            >
                              Confirm
                            </button>
                          )}
                          {['REQUESTED', 'CONFIRMED'].includes(a.status) && (
                            <button className="btn btn-primary btn-sm" onClick={() => handleCheckIn(a.id)}>
                              <MapPin size={13} /> Check-In &amp; Share GPS
                            </button>
                          )}
                          {isActive && (
                            <>
                              <button className="btn btn-safe btn-sm" onClick={() => handleSafePing(a.id)}>I&apos;m Safe</button>
                              <button className="btn btn-primary btn-sm" onClick={() => setCheckoutAppt(a)}>Check-Out</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => openLiveTrack(a.share_token)}>Live Link</button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {safetySubTab === 'contacts' && (
                <ContactsPanel contacts={contacts} logs={logs} onRefresh={refreshAll} onToast={showToast} />
              )}

              {safetySubTab === 'kyc' && (
                <KycPanel user={user} kyc={kyc} healthPass={healthPass} onRefresh={refreshAll} onToast={showToast} />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Floating Toast */}
      {toast && (
        <div className={`toast-float ${toast.isError ? 'toast-error' : 'toast-info'}`}>
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Bottom Navigation: Home, Reels, Search, Notifications, Messages (icon-only) */}
      {!activePostId && !keyboardOpen && (
        <nav className="bottom-nav" aria-label="Primary navigation">
          <button
            id="nav-home"
            aria-label="Home"
            title="Home"
            className={`nav-item ${tab === 'home' ? 'active' : ''}`}
            onClick={() => { setActivePostId(null); setTab('home'); }}
          >
            <Home size={22} strokeWidth={tab === 'home' ? 2.4 : 1.9} />
          </button>
          <button
            id="nav-reels"
            aria-label="Reels"
            title="Reels"
            className={`nav-item ${tab === 'reels' ? 'active' : ''}`}
            onClick={() => { setActivePostId(null); setTab('reels'); }}
          >
            <Film size={22} strokeWidth={tab === 'reels' ? 2.4 : 1.9} />
          </button>
          <button
            id="nav-search"
            aria-label="Search"
            title="Search"
            className={`nav-item ${tab === 'search' ? 'active' : ''}`}
            onClick={() => { setActivePostId(null); setTab('search'); }}
          >
            <Search size={22} strokeWidth={tab === 'search' ? 2.4 : 1.9} />
          </button>
          <button
            id="nav-notifications"
            aria-label="Notifications"
            title="Notifications"
            className={`nav-item ${tab === 'notifications' ? 'active' : ''}`}
            onClick={() => { setActivePostId(null); setTab('notifications'); }}
          >
            <Bell size={22} strokeWidth={tab === 'notifications' ? 2.4 : 1.9} />
            {unreadNotifs > 0 && <span className="nav-dot">{unreadNotifs > 99 ? '99+' : unreadNotifs}</span>}
          </button>
          <button
            id="nav-messages"
            aria-label="Messages"
            title="Messages"
            className={`nav-item ${tab === 'messages' ? 'active' : ''}`}
            onClick={() => { setActivePostId(null); setTab('messages'); }}
          >
            <MessageCircle size={22} strokeWidth={tab === 'messages' ? 2.4 : 1.9} />
            {unreadMessages > 0 && <span className="nav-dot">{unreadMessages > 99 ? '99+' : unreadMessages}</span>}
          </button>
        </nav>
      )}

      {/* Modal: New Appointment */}
      {showNewAppt && (
        <div className="modal-backdrop" onClick={() => setShowNewAppt(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 14 }}>Schedule Safety Check-In</h2>
            <form className="form-stack" onSubmit={handleCreateAppointment} autoComplete="off">
              <div className="field">
                <label>Verified Member</label>
                <Dropdown
                  id="dd-appt-member"
                  value={apptCounterparty}
                  options={memberDropdownOptions}
                  onChange={setApptCounterparty}
                  placeholder="Select member…"
                />
              </div>
              <div className="field">
                <label htmlFor="appt-area">Area / District</label>
                <input id="appt-area" className="input" value={apptArea} onChange={(e) => setApptArea(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="appt-venue">Private Venue / Hotel Note</label>
                <input id="appt-venue" className="input" placeholder="e.g. Radisson Blu VI, Room 408" value={apptVenue} onChange={(e) => setApptVenue(e.target.value)} />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="appt-duration">Duration (mins)</label>
                  <input id="appt-duration" className="input" type="number" min={30} max={720} value={apptDuration} onChange={(e) => setApptDuration(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label htmlFor="appt-interval">Safety Ping (mins)</label>
                  <input id="appt-interval" className="input" type="number" min={5} max={120} value={apptInterval} onChange={(e) => setApptInterval(Number(e.target.value))} />
                </div>
              </div>
              <div className="grid-2" style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowNewAppt(false)}>Cancel</button>
                <button id="btn-submit-appt" type="submit" className="btn btn-primary">Create Check-In</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Check-Out with Safe PIN or Silent Duress PIN */}
      {checkoutAppt && (
        <div className="modal-backdrop" onClick={() => setCheckoutAppt(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>Confirm Safe Check-Out</h2>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
              Enter your <strong>Safe PIN</strong> or your <strong>Silent Duress PIN</strong>.
            </p>
            <form className="form-stack" onSubmit={handleCheckOut} autoComplete="off">
              <input
                id="input-checkout-pin"
                className="input mono"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Enter 4-6 digit PIN"
                value={checkoutPin}
                onChange={(e) => setCheckoutPin(e.target.value)}
                required
              />
              <div className="grid-2">
                <button type="button" className="btn btn-secondary" onClick={() => setCheckoutAppt(null)}>Cancel</button>
                <button id="btn-confirm-checkout" type="submit" className="btn btn-primary">Confirm Check-Out</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Set Personal Safety PINs Before First SOS */}
      {showPinSetup && (
        <div className="modal-backdrop" onClick={() => !savingPins && setShowPinSetup(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>Set Your Safety PINs</h2>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13, lineHeight: 1.45 }}>
              Before using SOS{pendingSosType === 'SILENT_DURESS' ? ' (Silent Duress)' : ''}, create your personal{' '}
              <strong>Safe PIN</strong> (to stand down alerts) and <strong>Silent Duress PIN</strong>. Both are securely saved to your profile.
            </p>
            <form className="form-stack" onSubmit={handleSaveSafetyPins} autoComplete="off">
              <div className="field">
                <label className="field-label" htmlFor="input-setup-safe-pin">Safe PIN (4–6 digits)</label>
                <input
                  id="input-setup-safe-pin"
                  className="input mono"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="new-password"
                  placeholder="e.g. 2580"
                  value={setupSafePin}
                  onChange={(e) => setSetupSafePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="input-setup-duress-pin">Silent Duress PIN (must differ)</label>
                <input
                  id="input-setup-duress-pin"
                  className="input mono"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="new-password"
                  placeholder="e.g. 9012"
                  value={setupDuressPin}
                  onChange={(e) => setSetupDuressPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </div>
              <div className="grid-2" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={savingPins}
                  onClick={() => setShowPinSetup(false)}
                >
                  Cancel
                </button>
                <button id="btn-save-safety-pins" type="submit" className="btn btn-safe" disabled={savingPins}>
                  {savingPins ? 'Saving…' : 'Save PINs'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Stand Down Active SOS */}
      {resolveSosId && (
        <div className="modal-backdrop" onClick={() => setResolveSosId(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>Stand Down Emergency SOS</h2>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
              Enter your verified <strong>Safe PIN</strong> to send an All-Clear to your trusted contacts.
            </p>
            <form className="form-stack" onSubmit={handleResolveSos} autoComplete="off">
              <input
                id="input-resolve-pin"
                className="input mono"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Safe PIN"
                value={resolvePin}
                onChange={(e) => setResolvePin(e.target.value)}
                required
              />
              <div className="grid-2">
                <button type="button" className="btn btn-secondary" onClick={() => setResolveSosId(null)}>Cancel</button>
                <button id="btn-confirm-standdown" type="submit" className="btn btn-safe">Confirm I&apos;m Safe</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal: Share Post via DM or External Link */}
      {sharingPost && (
        <SharePostModal
          post={sharingPost}
          profiles={profiles}
          onClose={() => setSharingPost(null)}
          onToast={showToast}
        />
      )}
      {/* Modal: Paid Monthly Subscription via Wallet */}
      <SubscribeModal
        target={subscribeTarget}
        onClose={() => setSubscribeTarget(null)}
        onSubscribed={() => {
          setSubRefreshKey((k) => k + 1);
          refreshAll();
        }}
        onOpenWallet={() => {
          setActivePostId(null);
          setActiveReplyId(null);
          setTab('wallet');
        }}
        onToast={showToast}
      />
      {/* Modal: Confidential Safety Report */}
      <ReportUserModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onToast={showToast}
      />
      {/* Full-Screen X-style Quote Post Composer */}
      <ProfileComposeModal
        user={user}
        open={Boolean(quotingPost || quotingComment)}
        quotedPost={quotingPost}
        quotedComment={quotingComment}
        onClose={() => {
          setQuotingPost(null);
          setQuotingComment(null);
        }}
        onPublished={() => {
          setSubRefreshKey((k) => k + 1);
          refreshAll();
        }}
        onToast={showToast}
      />
      {/* Full-Screen Composer for Editing Saved Drafts & Scheduled Posts */}
      <ProfileComposeModal
        user={user}
        open={Boolean(editingDraft)}
        initialDraft={editingDraft}
        onOpenDrafts={() => {
          setEditingDraft(null);
          setTab('drafts');
        }}
        onClose={() => setEditingDraft(null)}
        onPublished={() => {
          setSubRefreshKey((k) => k + 1);
          refreshAll();
        }}
        onToast={showToast}
      />
      {/* Full-Screen Composer for Sharing Market Charts from Search */}
      <ProfileComposeModal
        user={user}
        open={Boolean(composeChartSymbol)}
        initialChartSymbol={composeChartSymbol}
        onClose={() => setComposeChartSymbol(null)}
        onPublished={() => {
          setSubRefreshKey((k) => k + 1);
          refreshAll();
        }}
        onToast={showToast}
      />
      {/* Sidebar Communities Discover & Shortcuts Modal */}
      <CommunitiesDiscoverModal
        open={sidebarCommunitiesOpen}
        user={user}
        onClose={() => setSidebarCommunitiesOpen(false)}
        onJoinedChange={() => {
          setSubRefreshKey((k) => k + 1);
          apiRequest<{ joined: CommunitySummary[] }>('/api/communities')
            .then((res) => {
              const list = res.joined || [];
              setSidebarCommunities(list);
              setCached('communities:joined', list);
            })
            .catch(() => {});
        }}
        onOpenCommunity={(cid) => {
          setSidebarCommunitiesOpen(false);
          setActivePostId(null);
          setActiveCommunityId(cid);
        }}
        onToast={showToast}
      />
      {/* Top Drop-Down Notification Banner (Web & Android App) */}
      <NotificationBanner
        notification={bannerQueue[0] || null}
        onOpen={navigateFromNotification}
        onDismiss={() => setBannerQueue((prev) => prev.slice(1))}
      />
      {/* Smart Cashtag ($TICKER) Market Sheet */}
      <CashtagMarketModal
        target={activeCashtag}
        onClose={() => setActiveCashtag(null)}
        onOpenPost={(pid) => {
          setActivePostId(pid);
        }}
      />
      {/* X-Style BOO In-App Browser Sheet (backed by @capacitor/browser Chrome Custom Tabs) */}
      <BooBrowserSheet
        onOpenPost={openPost}
        onOpenProfile={openProfile}
        onToast={showToast}
      />
      </Suspense>
    </div>
  );
}
