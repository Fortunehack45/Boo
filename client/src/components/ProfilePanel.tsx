import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LocationPickerModal } from './LocationPickerModal';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BarChart2,
  BellPlus,
  BellRing,
  Bookmark,
  Building2,
  Calendar,
  CalendarCheck,
  Camera,
  CheckCircle2,
  ChevronRight,
  Copy,
  CornerDownRight,
  Edit3,
  Flag,
  Heart,
  History,
  LayoutGrid,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  MoreVertical,
  Pin,
  Plus,
  Repeat2,
  Search,
  Share2,
  SlidersHorizontal,
  Smile,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
  Link2,
} from 'lucide-react';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { apiRequest, formatCompactNumber, formatRelativeTime, getPublicOrigin, setCached, type FeedPost, type FullProfileResponse, type ProfileReplyItem, type User } from '../api';
import { analyzeAndPrepareImage, type MediaAudit } from '../utils/mediaAuthenticity';
import { Avatar, BANNER_PRESETS, getBannerStyle } from './Avatar';
import { Dropdown } from './Dropdown';
import { EmojiPickerModal } from './EmojiPickerModal';
import { ImageEditorModal } from './ImageEditorModal';
import { PostCard } from './PostCard';
const ProfileComposeModal = lazy(() => import('./ProfileComposeModal').then((m) => ({ default: m.ProfileComposeModal })));
import { PullToRefresh } from './PullToRefresh';
import type { ReportTarget } from './ReportUserModal';
import { RichEmojiComposer } from './RichEmojiComposer';
import { RichDisplayName, RichPostText } from './RichPostText';
import type { SubscribeTarget } from './SubscribeModal';
import { SwipePager } from './SwipePager';
import { UsernameHistoryPage } from './UsernameHistoryPage';

interface ProfilePanelProps {
  currentUser: User;
  profileIdentifier: string;
  isViewingOther: boolean;
  onBack?: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string, replyId?: string) => void;
  onOpenCommunity?: (communityId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onQuotePost?: (post: FeedPost) => void;
  onClickHashtag: (tag: string) => void;
  onMessageUser: (userId: string) => void;
  onBookWithUser: (userId: string) => void;
  onOpenWallet: () => void;
  onProfileUpdated: () => Promise<void>;
  refreshKey?: number;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const BANNER_DROPDOWN_OPTIONS = Object.entries(BANNER_PRESETS).map(([value, meta]) => ({
  value,
  label: meta.label,
  swatch: meta.css,
}));

export function ProfilePanel({
  currentUser,
  profileIdentifier,
  isViewingOther,
  onBack,
  onOpenProfile,
  onOpenPost,
  onOpenCommunity,
  onSharePost,
  onQuotePost,
  onClickHashtag,
  onMessageUser,
  onBookWithUser,
  onOpenWallet,
  onProfileUpdated,
  refreshKey = 0,
  onRequestSubscribe,
  onReportUser,
  onToast,
}: ProfilePanelProps) {
  const [data, setData] = useState<FullProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'posts' | 'affiliates' | 'replies' | 'reposts' | 'collabs' | 'likes'>(() => {
    const saved = sessionStorage.getItem(`aegis_profile_subtab_${profileIdentifier}`);
    if (saved === 'posts' || saved === 'affiliates' || saved === 'replies' || saved === 'reposts' || saved === 'collabs' || saved === 'likes') {
      return saved;
    }
    return 'posts';
  });
  useEffect(() => {
    sessionStorage.setItem(`aegis_profile_subtab_${profileIdentifier}`, subTab);
  }, [profileIdentifier, subTab]);
  const [showHistory, setShowHistory] = useState(false);
  const [showKycInfo, setShowKycInfo] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<{ kind: 'avatar' | 'banner'; url: string; label: string } | null>(null);

  const [editing, setEditing] = useState(false);
  const [editAlias, setEditAlias] = useState('');
  const [aliasEmojiOpen, setAliasEmojiOpen] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [editAvatar, setEditAvatar] = useState('preset:emerald');
  const [editWebsite, setEditWebsite] = useState('');
  const [editShape, setEditShape] = useState<'auto' | 'circle' | 'square'>('auto');
  const [editBanner, setEditBanner] = useState('banner:lagos-dusk');
  const [avatarAudit, setAvatarAudit] = useState<MediaAudit | null>(null);
  const [bannerAudit, setBannerAudit] = useState<MediaAudit | null>(null);
  const [avatarCheck, setAvatarCheck] = useState<{ state: 'idle' | 'scanning' | 'ok' | 'error'; text: string }>({
    state: 'idle',
    text: '',
  });
  const [bannerCheck, setBannerCheck] = useState<{ state: 'idle' | 'scanning' | 'ok' | 'error'; text: string }>({
    state: 'idle',
    text: '',
  });
  const [saving, setSaving] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ mode: 'avatar' | 'banner'; src: string } | null>(null);
  const headerBarRef = useRef<HTMLDivElement | null>(null);
  const headerBackdropRef = useRef<HTMLDivElement | null>(null);
  const headerTitleRef = useRef<HTMLDivElement | null>(null);
  const headerCtaRef = useRef<HTMLButtonElement | null>(null);
  const bannerWrapRef = useRef<HTMLDivElement | null>(null);
  const bannerOverlayRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLHeadingElement | null>(null);
  const avatarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
    const applyScroll = () => {
      rafId = 0;
      const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
      const headerEl = headerBarRef.current;
      const bannerEl = bannerWrapRef.current;
      const nameEl = nameRef.current;
      const avatarEl = avatarRef.current;
      const headerH = headerEl?.offsetHeight || 56;
      const bannerH = bannerEl?.offsetHeight || 124;
      const pinDistance = Math.max(48, bannerH - headerH);
      const bannerCollapseP = clamp01(y / pinDistance);
      const nameTop = nameEl ? nameEl.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
      const nameH = nameEl?.offsetHeight || 26;
      const titleSlideP = y > 0 ? clamp01((headerH - nameTop) / nameH) : 0;
      const ctaSlideP = clamp01((titleSlideP - 0.35) / 0.65);
      const avatarScale = 1 - clamp01(y / Math.max(60, pinDistance)) * 0.42;
      const stickyPinned = bannerCollapseP > 0.98;
      const avatarTop = avatarEl ? avatarEl.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
      const avatarClipPx = Math.max(0, headerH * bannerCollapseP - avatarTop) / Math.max(0.5, avatarScale);

      if (headerEl) {
        headerEl.style.boxShadow = stickyPinned ? '0 2px 0 #10b981' : '0 2px 0 rgba(16, 185, 129, 0)';
      }
      if (headerBackdropRef.current) {
        headerBackdropRef.current.style.opacity = String(clamp01(bannerCollapseP * 4));
      }
      if (headerTitleRef.current) {
        headerTitleRef.current.style.opacity = String(titleSlideP);
        headerTitleRef.current.style.transform = `translate3d(0, ${((1 - titleSlideP) * 16).toFixed(2)}px, 0)`;
      }
      if (headerCtaRef.current) {
        headerCtaRef.current.style.opacity = String(ctaSlideP);
        headerCtaRef.current.style.transform = `translate3d(0, ${((1 - ctaSlideP) * 12).toFixed(2)}px, 0)`;
        headerCtaRef.current.style.pointerEvents = ctaSlideP > 0.2 ? 'auto' : 'none';
      }
      if (bannerOverlayRef.current) {
        bannerOverlayRef.current.style.opacity = String(bannerCollapseP);
      }
      if (avatarEl) {
        avatarEl.style.clipPath = avatarClipPx > 0 ? `inset(${avatarClipPx.toFixed(1)}px 0 0 0)` : 'none';
        avatarEl.style.transform = `scale(${avatarScale.toFixed(3)})`;
      }
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(applyScroll);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    applyScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [profileIdentifier]);

  const [subsModal, setSubsModal] = useState<'followers' | 'following' | 'subscribers' | 'subscribing' | null>(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subscribersHidden, setSubscribersHidden] = useState(false);
  const [subscribingHidden, setSubscribingHidden] = useState(false);
  const [subsData, setSubsData] = useState<{
    followers: Array<{ id: string; display_alias: string; username: string; avatar_url: string; kyc_status: string; org_verified?: boolean; affiliated_org?: { id: string; display_alias: string; username: string; avatar_url: string; role_label?: string } | null; precise_location: string; city: string; is_following?: boolean; is_subscribed: boolean }>;
    following: Array<{ id: string; display_alias: string; username: string; avatar_url: string; kyc_status: string; org_verified?: boolean; affiliated_org?: { id: string; display_alias: string; username: string; avatar_url: string; role_label?: string } | null; precise_location: string; city: string; is_following?: boolean; is_subscribed: boolean }>;
    subscribers: Array<{ id: string; display_alias: string; username: string; avatar_url: string; kyc_status: string; org_verified?: boolean; affiliated_org?: { id: string; display_alias: string; username: string; avatar_url: string; role_label?: string } | null; precise_location: string; city: string; is_following?: boolean; is_subscribed: boolean }>;
    subscribing: Array<{ id: string; display_alias: string; username: string; avatar_url: string; kyc_status: string; org_verified?: boolean; affiliated_org?: { id: string; display_alias: string; username: string; avatar_url: string; role_label?: string } | null; precise_location: string; city: string; is_following?: boolean; is_subscribed: boolean }>;
  }>({ followers: [], following: [], subscribers: [], subscribing: [] });

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const profileSeqRef = useRef(0);

  const loadProfile = async (silent = false) => {
    const seq = ++profileSeqRef.current;
    if (!silent) {
      setData(null);
      setLoading(true);
    }
    try {
      const res = await apiRequest<FullProfileResponse>(`/api/users/${encodeURIComponent(profileIdentifier)}/profile`);
      if (seq !== profileSeqRef.current) return;
      setData(res);
      setCached(`profile:${profileIdentifier}`, {
        ...res,
        posts: (res.posts || []).filter((p) => !p.subscribers_only && !p.original_post?.subscribers_only),
        reposts: (res.reposts || []).filter((p) => !p.subscribers_only && !p.original_post?.subscribers_only),
        collabs: (res.collabs || []).filter((p) => !p.subscribers_only && !p.original_post?.subscribers_only),
      });
    } catch (err) {
      if (seq !== profileSeqRef.current) return;
      onToast(err instanceof Error ? err.message : 'Unable to load profile.', true);
    } finally {
      if (seq === profileSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const prevProfileRef = useRef<string>(profileIdentifier);

  useEffect(() => {
    if (prevProfileRef.current !== profileIdentifier) {
      prevProfileRef.current = profileIdentifier;
      setData(null);
      setLoading(true);
      setSubTab('posts');
      setShowHistory(false);
      setShowKycInfo(false);
      setSubsModal(null);
      setEditing(false);
    }
    loadProfile(false);
  }, [profileIdentifier]);

  useEffect(() => {
    const win = window as unknown as { __booSubBack?: (() => boolean) | null };
    win.__booSubBack = () => {
      if (mediaPreview) {
        setMediaPreview(null);
        return true;
      }
      if (composeOpen) {
        setComposeOpen(false);
        return true;
      }
      if (editing) {
        setEditing(false);
        return true;
      }
      if (showHistory) {
        setShowHistory(false);
        return true;
      }
      if (subsModal) {
        setSubsModal(null);
        setSubsSearch('');
        return true;
      }
      if (profileMenuOpen) {
        setProfileMenuOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      win.__booSubBack = null;
    };
  }, [mediaPreview, composeOpen, editing, showHistory, subsModal, profileMenuOpen]);

  // Persist Subscribers/Subscribing view & Edit Profile page across browser reloads
  useEffect(() => {
    if (subsModal) {
      sessionStorage.setItem(`boo_profile_subs_${profileIdentifier}`, subsModal);
    } else {
      sessionStorage.removeItem(`boo_profile_subs_${profileIdentifier}`);
    }
  }, [profileIdentifier, subsModal]);

  useEffect(() => {
    if (editing) {
      sessionStorage.setItem(`boo_profile_editing_${profileIdentifier}`, '1');
    } else {
      sessionStorage.removeItem(`boo_profile_editing_${profileIdentifier}`);
    }
  }, [profileIdentifier, editing]);

  useEffect(() => {
    if (!data) return;
    const savedSubs = sessionStorage.getItem(`boo_profile_subs_${profileIdentifier}`);
    if ((savedSubs === 'subscribers' || savedSubs === 'subscribing') && !subsModal) {
      openSubsModal(savedSubs);
      return;
    }
    const savedEdit = sessionStorage.getItem(`boo_profile_editing_${profileIdentifier}`);
    if (savedEdit === '1' && data.profile.id === currentUser.id && !editing) {
      setEditAlias(data.profile.display_alias);
      setEditUsername(data.profile.username);
      setEditBio(data.profile.bio || '');
      setEditLocation(data.profile.precise_location || data.profile.city || '');
      setEditAvatar(data.profile.avatar_url || 'preset:emerald');
      setEditBanner(data.profile.banner_url || 'banner:lagos-dusk');
      setEditing(true);
    }
  }, [data?.profile.id]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
  }, [profileIdentifier]);

  useEffect(() => {
    if (refreshKey > 0) loadProfile(true);
  }, [refreshKey]);

  const openSubsModal = async (initialTab: 'followers' | 'following' | 'subscribers' | 'subscribing') => {
    if (!data) return;
    setSubsModal(initialTab);
    setSubsLoading(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
    try {
      const [subRes, followRes] = await Promise.all([
        apiRequest<{
          hidden: boolean;
          subscribersHidden?: boolean;
          subscribingHidden?: boolean;
          subscribers: typeof subsData.subscribers;
          subscribing: typeof subsData.subscribing;
        }>(`/api/users/${encodeURIComponent(data.profile.id)}/subscriptions`),
        apiRequest<{
          followers: typeof subsData.followers;
          following: typeof subsData.following;
        }>(`/api/users/${encodeURIComponent(data.profile.id)}/follows`).catch(() => ({
          followers: [],
          following: [],
        })),
      ]);
      setSubscribersHidden(Boolean(subRes.subscribersHidden ?? subRes.hidden));
      setSubscribingHidden(Boolean(subRes.subscribingHidden ?? subRes.hidden));
      setSubsData({
        followers: followRes.followers || [],
        following: followRes.following || [],
        subscribers: subRes.subscribers || [],
        subscribing: subRes.subscribing || [],
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load list.', true);
    } finally {
      setSubsLoading(false);
    }
  };

  const openEditModal = () => {
    if (!data) return;
    setEditAlias(data.profile.display_alias);
    setEditUsername(data.profile.username);
    setEditBio(data.profile.bio);
    setEditLocation(data.profile.precise_location || data.profile.city || '');
    setEditWebsite(data.profile.website_url || '');
    setEditShape(data.profile.avatar_shape || 'auto');
    setEditAvatar(data.profile.avatar_url || 'preset:emerald');
    setEditBanner(data.profile.banner_url || 'banner:lagos-dusk');
    setAvatarAudit(null);
    setBannerAudit(null);
    setAvatarCheck({ state: 'idle', text: '' });
    setBannerCheck({ state: 'idle', text: '' });
    setEditing(true);
  };

  const handleSelectAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarCheck({ state: 'scanning', text: 'Checking image authenticity…' });
    try {
      const result = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1200 });
      if (!result.ok || !result.dataUrl) {
        setAvatarAudit(result.audit);
        setAvatarCheck({ state: 'error', text: result.error || 'Profile photo rejected.' });
        onToast(result.error || 'Profile photo rejected.', true);
        return;
      }
      setAvatarAudit(result.audit);
      setAvatarCheck({
        state: 'ok',
        text: 'Photo ready. Adjust framing below.',
      });
      setCropTarget({ mode: 'avatar', src: result.dataUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to inspect profile photo.';
      setAvatarCheck({ state: 'error', text: msg });
      onToast(msg, true);
    }
  };

  const handleSelectBannerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBannerCheck({ state: 'scanning', text: 'Scanning banner for SynthID / AI generation…' });
    try {
      const result = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1600 });
      if (!result.ok || !result.dataUrl) {
        setBannerAudit(result.audit);
        setBannerCheck({ state: 'error', text: result.error || 'Banner image rejected.' });
        onToast(result.error || 'Banner image rejected.', true);
        return;
      }
      setBannerAudit(result.audit);
      setBannerCheck({
        state: 'ok',
        text: 'Authentic banner verified. Adjust crop & framing below.',
      });
      setCropTarget({ mode: 'banner', src: result.dataUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to inspect banner photo.';
      setBannerCheck({ state: 'error', text: msg });
      onToast(msg, true);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (avatarCheck.state === 'scanning' || bannerCheck.state === 'scanning') return;
    setSaving(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: {
          displayAlias: editAlias,
          username: editUsername.toLowerCase().trim(),
          bio: editBio,
          preciseLocation: editLocation,
          websiteUrl: editWebsite,
          profileLinks: [],
          ...(isOrgProfile ? { avatarShape: editShape } : {}),
          avatarUrl: editAvatar,
          bannerUrl: editBanner,
          avatarAudit: avatarAudit || undefined,
          bannerAudit: bannerAudit || undefined,
        },
      });
      setEditing(false);
      await onProfileUpdated();
      if (res.user.username !== profileIdentifier && !isViewingOther) {
        onOpenProfile(res.user.username);
      } else {
        await loadProfile(true);
      }
      onToast('Profile updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update profile.', true);
    } finally {
      setSaving(false);
    }
  };

  const [postNotifSheetOpen, setPostNotifSheetOpen] = useState(false);
  const [savingPostNotif, setSavingPostNotif] = useState(false);

  const handleSetPostNotifMode = async (mode: 'off' | 'all_posts' | 'posts_and_replies') => {
    if (!data || savingPostNotif) return;
    setSavingPostNotif(true);
    try {
      await apiRequest<{ mode: string }>(`/api/users/${data.profile.id}/post-notifications`, {
        method: 'PUT',
        body: { mode },
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                post_notification_mode: mode,
              },
            }
          : prev
      );
      setPostNotifSheetOpen(false);
      onToast(
        mode === 'all_posts'
          ? `Post notifications turned on for @${data.profile.username}.`
          : mode === 'posts_and_replies'
            ? `Posts & replies notifications turned on for @${data.profile.username}.`
            : `Post notifications turned off for @${data.profile.username}.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update post notifications.');
    } finally {
      setSavingPostNotif(false);
    }
  };

  const handleFollow = async () => {
    if (!data) return;
    try {
      const res = await apiRequest<{ following: boolean; followers_count: number }>(
        `/api/users/${data.profile.id}/follow`,
        { method: 'POST' }
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                is_following: res.following,
                followers_count: res.followers_count,
              },
            }
          : prev
      );
      onToast(res.following ? `Following @${data.profile.username}` : `Unfollowed @${data.profile.username}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update follow status.', true);
    }
  };

  const patchProfilePost = (postId: string, fn: (p: FeedPost) => FeedPost) => {
    setData((prev) => {
      if (!prev) return prev;
      const mapList = (arr?: FeedPost[]) =>
        arr ? arr.map((p) => (p.id === postId || p.original_post_id === postId ? fn(p) : p)) : arr;
      return {
        ...prev,
        posts: mapList(prev.posts) || prev.posts,
        reposts: mapList(prev.reposts) || prev.reposts,
        collabs: mapList(prev.collabs) || prev.collabs,
        likes: mapList(prev.likes) || prev.likes,
      };
    });
  };

  const handleLike = async (postId: string) => {
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.liked_by_me;
      return { ...p, liked_by_me: next, likes_count: Math.max(0, (p.likes_count || 0) + (next ? 1 : -1)) };
    };
    patchProfilePost(postId, toggle);
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    } catch {
      patchProfilePost(postId, toggle);
    }
  };

  const handleRepost = async (postId: string) => {
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.reposted_by_me;
      return { ...p, reposted_by_me: next, reposts_count: Math.max(0, (p.reposts_count || 0) + (next ? 1 : -1)) };
    };
    patchProfilePost(postId, toggle);
    try {
      await apiRequest(`/api/posts/${postId}/repost`, { method: 'POST' });
    } catch {
      patchProfilePost(postId, toggle);
    }
  };

  const handleBookmark = async (postId: string) => {
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.bookmarked_by_me;
      nextState = next;
      return { ...p, bookmarked_by_me: next, bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (next ? 1 : -1)) };
    };
    patchProfilePost(postId, toggle);
    onToast(nextState ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    } catch {
      patchProfilePost(postId, toggle);
    }
  };

  const handleLikeReply = async (commentId: string) => {
    const toggleRep = (r: ProfileReplyItem): ProfileReplyItem => {
      const next = !r.liked_by_me;
      return { ...r, liked_by_me: next, likes_count: Math.max(0, (r.likes_count || 0) + (next ? 1 : -1)) };
    };
    setData((prev) => (prev ? { ...prev, replies: (prev.replies || []).map((r) => (r.id === commentId ? toggleRep(r) : r)) } : prev));
    try {
      await apiRequest(`/api/comments/${commentId}/like`, { method: 'POST' });
    } catch {
      setData((prev) => (prev ? { ...prev, replies: (prev.replies || []).map((r) => (r.id === commentId ? toggleRep(r) : r)) } : prev));
    }
  };

  const handleBookmarkReply = async (commentId: string) => {
    let nextState = true;
    const toggleRep = (r: ProfileReplyItem): ProfileReplyItem => {
      const next = !r.bookmarked_by_me;
      nextState = next;
      return { ...r, bookmarked_by_me: next };
    };
    setData((prev) => (prev ? { ...prev, replies: (prev.replies || []).map((r) => (r.id === commentId ? toggleRep(r) : r)) } : prev));
    onToast(nextState ? 'Reply saved to Bookmarks.' : 'Reply removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/comments/${commentId}/bookmark`, { method: 'POST' });
    } catch {
      setData((prev) => (prev ? { ...prev, replies: (prev.replies || []).map((r) => (r.id === commentId ? toggleRep(r) : r)) } : prev));
    }
  };

  const handleShareReply = async (rep: ProfileReplyItem) => {
    const url = `${getPublicOrigin()}/?post=${encodeURIComponent(rep.post_id)}&reply=${encodeURIComponent(rep.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Reply on Boo`,
          text: rep.content.slice(0, 140),
          url,
        });
        return;
      } catch {
        // fallback
      }
    }
    navigator.clipboard?.writeText(url).catch(() => {});
    onToast('Reply link copied.');
  };

  const [subsSearch, setSubsSearch] = useState('');

  const handleToggleSubInList = async (targetId: string) => {
    try {
      await apiRequest(`/api/users/${targetId}/subscribe`, { method: 'POST' });
      if (subsModal) await openSubsModal(subsModal);
      await loadProfile(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update subscription.', true);
    }
  };

  const handleToggleFollowInList = async (targetId: string) => {
    try {
      await apiRequest(`/api/users/${targetId}/follow`, { method: 'POST' });
      if (subsModal) await openSubsModal(subsModal);
      await loadProfile(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update follow status.', true);
    }
  };

  if (loading && !data) {
    return (
      <div aria-busy="true" aria-label="Loading profile">
        {/* Exact Banner + Floating Back & More Button Shapes */}
        <div className="profile-banner-wrap" style={{ position: 'relative' }}>
          <div className="profile-banner boo-skeleton" style={{ borderRadius: 0 }} />
          <div
            className="boo-skeleton"
            style={{
              position: 'absolute',
              top: 'calc(12px + var(--safe-top, 0px))',
              left: 12,
              width: 34,
              height: 34,
              borderRadius: '50%',
              opacity: 0.7,
            }}
          />
          <div
            className="boo-skeleton"
            style={{
              position: 'absolute',
              top: 'calc(12px + var(--safe-top, 0px))',
              right: 12,
              width: 34,
              height: 34,
              borderRadius: '50%',
              opacity: 0.7,
            }}
          />
        </div>

        {/* Exact Profile Body */}
        <div className="profile-body">
          <div className="profile-avatar-row">
            <div
              className="boo-skeleton"
              style={{
                width: 80,
                height: 80,
                borderRadius: '50%',
                border: '4px solid var(--bg-canvas)',
                flexShrink: 0,
              }}
            />
            <div className="row" style={{ gap: 8, paddingBottom: 2 }}>
              <div className="boo-skeleton" style={{ width: 36, height: 36, borderRadius: '50%' }} />
              <div className="boo-skeleton" style={{ width: 96, height: 34, borderRadius: 999 }} />
            </div>
          </div>

          {/* Display Name + Verification Pill */}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <div className="boo-skeleton" style={{ width: 128, height: 22, borderRadius: 6 }} />
            <div className="boo-skeleton" style={{ width: 18, height: 18, borderRadius: '50%' }} />
          </div>
          {/* @username */}
          <div className="boo-skeleton" style={{ width: 88, height: 14, borderRadius: 6, marginTop: 6 }} />

          {/* Bio Skeleton Lines */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
            <div className="boo-skeleton" style={{ width: '88%', height: 13, borderRadius: 6 }} />
            <div className="boo-skeleton" style={{ width: '58%', height: 13, borderRadius: 6 }} />
          </div>

          {/* Exact 3 Meta Rows (Location, Joined, Username Changed) */}
          <div className="profile-meta-list" style={{ marginTop: 12 }}>
            <div className="profile-meta-item">
              <div className="boo-skeleton" style={{ width: 14, height: 14, borderRadius: '50%', flexShrink: 0 }} />
              <div className="boo-skeleton" style={{ width: 148, height: 13, borderRadius: 6 }} />
            </div>
            <div className="profile-meta-item">
              <div className="boo-skeleton" style={{ width: 14, height: 14, borderRadius: 4, flexShrink: 0 }} />
              <div className="boo-skeleton" style={{ width: 164, height: 13, borderRadius: 6 }} />
            </div>
            <div className="profile-meta-item">
              <div className="boo-skeleton" style={{ width: 14, height: 14, borderRadius: '50%', flexShrink: 0 }} />
              <div className="boo-skeleton" style={{ width: 176, height: 13, borderRadius: 6 }} />
            </div>
          </div>

          {/* Exact Stats Row (Following · Followers) */}
          <div className="profile-stats">
            <div className="boo-skeleton" style={{ width: 86, height: 14, borderRadius: 6 }} />
            <div className="boo-skeleton" style={{ width: 88, height: 14, borderRadius: 6 }} />
          </div>
        </div>

        {/* Exact 5 Underline Tabs (Posts | Replies | Reposts | Collabs | Likes) */}
        <div
          className="underline-tabs static-tabs"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', alignItems: 'center', height: 44 }}
        >
          {[42, 48, 52, 50, 42].map((w, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                position: 'relative',
              }}
            >
              <div className="boo-skeleton" style={{ width: w, height: 13, borderRadius: 6 }} />
              {i === 0 && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    width: 44,
                    height: 2.5,
                    borderRadius: 999,
                    background: 'var(--safe-emerald)',
                    opacity: 0.45,
                  }}
                />
              )}
            </div>
          ))}
        </div>

        {/* Exact PostCard Skeletons */}
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} style={{ display: 'flex', gap: 12, padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="boo-skeleton" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  <div className="boo-skeleton" style={{ width: 88, height: 14, borderRadius: 6 }} />
                  <div className="boo-skeleton" style={{ width: 64, height: 13, borderRadius: 6 }} />
                </div>
                <div className="boo-skeleton" style={{ width: 28, height: 12, borderRadius: 6 }} />
              </div>
              <div className="boo-skeleton" style={{ width: '92%', height: 13, borderRadius: 6, marginBottom: 6 }} />
              <div className="boo-skeleton" style={{ width: '68%', height: 13, borderRadius: 6, marginBottom: 10 }} />
              {(idx === 0 || idx === 3) && (
                <div className="boo-skeleton" style={{ width: '100%', height: 200, borderRadius: 14, marginBottom: 10 }} />
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', maxWidth: 260, paddingTop: 4 }}>
                <div className="boo-skeleton" style={{ width: 32, height: 14, borderRadius: 999 }} />
                <div className="boo-skeleton" style={{ width: 32, height: 14, borderRadius: 999 }} />
                <div className="boo-skeleton" style={{ width: 32, height: 14, borderRadius: 999 }} />
                <div className="boo-skeleton" style={{ width: 32, height: 14, borderRadius: 999 }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="section-pad muted" style={{ paddingTop: 'calc(var(--safe-top, 0px) + 24px)' }}>
        Profile not found.
      </div>
    );
  }

  const { profile } = data;
  const isMe = profile.id === currentUser.id;
  const isOrgProfile = Boolean(profile.is_organization || profile.org_verified);
  const profileAvatarShape: 'circle' | 'square' =
    profile.avatar_shape === 'circle'
      ? 'circle'
      : profile.avatar_shape === 'square' || isOrgProfile
        ? 'square'
        : 'circle';
  const joinedDate = new Date(profile.created_at);
  const joinedFormatted = joinedDate.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(joinedDate.getUTCFullYear() < 1 ? { era: 'short' as const } : {}),
  });

  // Dedicated Username History Page (Boo Connected Thread Board)
  if (showHistory) {
    return (
      <UsernameHistoryPage
        displayAlias={profile.display_alias}
        currentUsername={profile.username}
        kycStatus={profile.kyc_status}
        createdAt={profile.created_at}
        changeCount={profile.username_change_count}
        history={profile.username_history}
        onBack={() => setShowHistory(false)}
      />
    );
  }

  // Full-Page Connections View (Followers | Following | Subscribers | Subscribing)
  if (subsModal) {
    const rawList =
      subsModal === 'followers'
        ? subsData.followers
        : subsModal === 'following'
          ? subsData.following
          : subsModal === 'subscribers'
            ? subsData.subscribers
            : subsData.subscribing;
    const isCurrentTabHidden =
      (subsModal === 'subscribers' && subscribersHidden) ||
      (subsModal === 'subscribing' && subscribingHidden);
    const isFollowTab = subsModal === 'followers' || subsModal === 'following';
    const q = subsSearch.trim().toLowerCase();
    const filteredList = q
      ? rawList.filter(
          (u) =>
            u.display_alias.toLowerCase().includes(q) ||
            u.username.toLowerCase().includes(q) ||
            (u.precise_location || u.city || '').toLowerCase().includes(q)
        )
      : rawList;

    return (
      <div style={{ minHeight: 'calc(100dvh - 112px)', display: 'flex', flexDirection: 'column' }}>
        {/* Sticky Page Header */}
        <div
          className="row"
          style={{
            padding: 'calc(var(--safe-top, 0px) + 10px) 12px 10px',
            borderBottom: '1px solid var(--border-hairline)',
            background: 'var(--bg-canvas)',
            position: 'sticky',
            top: 0,
            zIndex: 25,
            gap: 12,
          }}
        >
          <button
            id="btn-subs-page-back"
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Back to profile"
            style={{ color: 'var(--ink-primary)' }}
            onClick={() => {
              setSubsModal(null);
              setSubsSearch('');
            }}
          >
            <ArrowLeft size={20} />
          </button>
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 5 }}>
              <strong style={{ fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {profile.display_alias}
              </strong>
              {(profile.kyc_status === 'VERIFIED' || profile.org_verified) && (
                <VerifiedBadge size={14} isOrg={Boolean(profile.org_verified)} />
              )}
              {profile.affiliated_org && <AffiliateBadge org={profile.affiliated_org} size={14} />}
            </div>
            <div className="muted" style={{ fontSize: 12.5 }}>@{profile.username}</div>
          </div>
        </div>

        {/* Full-Width Scrollable Underline Tabs: Followers | Following | Subscribers | Subscribing */}
        <div className="underline-tabs static-tabs scrollable-tabs" role="tablist">
          <button
            type="button"
            className={`underline-tab ${subsModal === 'followers' ? 'active' : ''}`}
            onClick={() => setSubsModal('followers')}
          >
            Followers ({profile.followers_count ?? 0})
          </button>
          <button
            type="button"
            className={`underline-tab ${subsModal === 'following' ? 'active' : ''}`}
            onClick={() => setSubsModal('following')}
          >
            Following ({profile.following_count ?? 0})
          </button>
          {Boolean(profile.subscriptions_enabled) && profile.role !== 'client' && (
            <button
              type="button"
              className={`underline-tab ${subsModal === 'subscribers' ? 'active' : ''}`}
              onClick={() => setSubsModal('subscribers')}
            >
              Subscribers ({profile.subscribers_count})
            </button>
          )}
          {Boolean(profile.subscriptions_enabled) && (
            <button
              type="button"
              className={`underline-tab ${subsModal === 'subscribing' ? 'active' : ''}`}
              onClick={() => setSubsModal('subscribing')}
            >
              Subscribing ({profile.subscribing_count})
            </button>
          )}
        </div>

        {!isCurrentTabHidden && (
          <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div
              className="row"
              style={{
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 'var(--radius-pill)',
                padding: '0 12px',
                height: 38,
              }}
            >
              <Search size={15} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
              <input
                type="text"
                placeholder={`Search ${subsModal}…`}
                value={subsSearch}
                onChange={(e) => setSubsSearch(e.target.value)}
                style={{
                  flex: 1,
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  fontSize: 14,
                  color: 'var(--ink-primary)',
                }}
              />
            </div>
          </div>
        )}

        <div style={{ flex: 1 }}>
          {subsLoading ? (
            <div className="section-pad muted" style={{ textAlign: 'center', padding: 40 }}>
              Loading…
            </div>
          ) : isCurrentTabHidden ? (
            <div className="section-pad" style={{ textAlign: 'center', padding: 52 }}>
              <Lock size={30} color="var(--ink-muted)" style={{ marginBottom: 10 }} />
              <div style={{ fontWeight: 700, fontSize: 16 }}>
                {subsModal === 'subscribers' ? 'Subscribers list is private' : 'Subscribing list is private'}
              </div>
              <p className="muted" style={{ margin: '6px auto 0', fontSize: 13.5, maxWidth: 280 }}>
                @{profile.username} has chosen to hide their {subsModal === 'subscribers' ? 'Subscribers' : 'Subscribing'} list from other users.
              </p>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="section-pad muted" style={{ textAlign: 'center', padding: 42, fontSize: 14 }}>
              {q ? `No matches for "${subsSearch}".` : `No ${subsModal} yet.`}
            </div>
          ) : (
            filteredList.map((u) => (
              <div
                key={u.id}
                className="list-row clickable"
                onClick={() => {
                  setSubsModal(null);
                  setSubsSearch('');
                  onOpenProfile(u.username);
                }}
              >
                <div className="row-between" style={{ gap: 10 }}>
                  <div className="row" style={{ gap: 11, minWidth: 0, flex: 1 }}>
                    <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={44} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.display_alias}
                        </strong>
                        {(u.kyc_status === 'VERIFIED' || u.org_verified) && (
                          <><VerifiedBadge size={14} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={14} />}</>
                        )}
                      </div>
                      <div className="muted" style={{ fontSize: 12.5 }}>@{u.username}</div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {u.precise_location || u.city}
                      </div>
                    </div>
                  </div>
                  {u.id !== currentUser.id && (
                    isFollowTab ? (
                      <button
                        type="button"
                        className={`btn btn-sm ${u.is_following ? 'btn-secondary' : 'btn-primary'}`}
                        style={{ flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFollowInList(u.id);
                        }}
                      >
                        {u.is_following ? 'Following' : 'Follow'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`btn btn-sm ${u.is_subscribed ? 'btn-secondary' : 'btn-primary'}`}
                        style={{ flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSubInList(u.id);
                        }}
                      >
                        {u.is_subscribed ? <><UserCheck size={13} /> Subscribed</> : <><UserPlus size={13} /> Subscribe</>}
                      </button>
                    )
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  const effectiveTab = !isMe && subTab === 'likes' ? 'posts' : subTab;
  const headerH = headerBarRef.current?.offsetHeight || 56;
  const bannerH = bannerWrapRef.current?.offsetHeight || 124;
  const pinDistance = Math.max(48, bannerH - headerH);

  return (
    <PullToRefresh safeTop onRefresh={() => loadProfile(true)}>
    <div>
      {/* Boo Collapsing Sticky Profile Header (smoothly reveals on scroll like X, in Boo style) */}
      <div
        ref={headerBarRef}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          margin: '0 auto',
          width: '100%',
          maxWidth: 580,
          height: 'calc(56px + var(--safe-top))',
          paddingTop: 'var(--safe-top)',
          paddingLeft: onBack ? 58 : 16,
          paddingRight: 58,
          zIndex: 28,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          overflow: 'hidden',
          pointerEvents: 'none',
          boxShadow: '0 2px 0 rgba(16, 185, 129, 0)',
          transition: 'box-shadow 160ms ease',
        }}
      >
        {/* Opaque blurred-banner backdrop so feed content never shows through the pinned bar */}
        <div
          ref={headerBackdropRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 0,
            overflow: 'hidden',
            background: '#0b0e13',
            opacity: 0,
            willChange: 'opacity',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: -24,
              ...getBannerStyle(profile.banner_url),
              filter: 'blur(14px)',
              transform: 'scale(1.15)',
            }}
          />
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(6, 12, 10, 0.55)' }} />
        </div>
        {/* Left: Back + Sliding Name & Post Count */}
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <div
            ref={headerTitleRef}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              minWidth: 0,
              opacity: 0,
              transform: 'translate3d(0, 16px, 0)',
              willChange: 'transform, opacity',
            }}
          >
            <Avatar name={profile.display_alias} avatarUrl={profile.avatar_url} size={30} shape={profileAvatarShape} />
            <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
              <span
                style={{
                  fontSize: 15.5,
                  fontWeight: 800,
                  color: '#FFFFFF',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <RichDisplayName name={profile.display_alias?.trim() || profile.username} emojiSize={15} />
              </span>
              {(profile.kyc_status === 'VERIFIED' || profile.org_verified) && (
                <VerifiedBadge size={14} isOrg={Boolean(profile.org_verified)} />
              )}
              {profile.affiliated_org && <AffiliateBadge org={profile.affiliated_org} size={13} />}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255, 255, 255, 0.68)', lineHeight: 1.2 }}>
              {formatCompactNumber(data.posts?.length ?? 0)} {(data.posts?.length ?? 0) === 1 ? 'post' : 'posts'}
            </div>
            </div>
          </div>
        </div>

        {/* Right: Sliding Follow / Edit Pill + More */}
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {!isMe ? (
            <button
              ref={headerCtaRef}
              type="button"
              onClick={handleFollow}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 999,
                border: profile.is_following ? '1px solid rgba(255,255,255,0.28)' : 'none',
                background: profile.is_following ? 'rgba(17, 20, 26, 0.72)' : '#10b981',
                color: profile.is_following ? '#FFFFFF' : '#04120c',
                fontSize: 12.5,
                fontWeight: 800,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                opacity: 0,
                transform: 'translate3d(0, 12px, 0)',
                pointerEvents: 'none',
                willChange: 'transform, opacity',
              }}
            >
              {profile.is_following ? 'Following' : profile.follows_me ? 'Follow back' : 'Follow'}
            </button>
          ) : (
            <button
              ref={headerCtaRef}
              type="button"
              onClick={openEditModal}
              style={{
                height: 32,
                padding: '0 13px',
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.28)',
                background: 'rgba(17, 20, 26, 0.72)',
                color: '#FFFFFF',
                fontSize: 12.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                opacity: 0,
                transform: 'translate3d(0, 12px, 0)',
                pointerEvents: 'none',
                willChange: 'transform, opacity',
              }}
            >
              Edit Profile
            </button>
          )}
        </div>
      </div>

      {/* Floating Top-Right ⋮ Options Button (Own & Other Profiles) */}
      <div style={{ position: 'fixed', top: 'calc(10px + var(--safe-top))', right: 'max(12px, calc(50% - 278px))', zIndex: 29 }}>
        <button
          id="btn-profile-more"
          type="button"
          aria-label="Profile options"
          aria-expanded={profileMenuOpen}
          onClick={() => setProfileMenuOpen((v) => !v)}
          style={{
            width: 36,
            height: 36,
            borderRadius: '50%',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            background: 'rgba(15, 20, 25, 0.42)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <MoreVertical size={18} />
        </button>

        {profileMenuOpen && (
          <div
            role="menu"
            style={{
              position: 'absolute',
              top: 40,
              right: 0,
              zIndex: 40,
              minWidth: 196,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-md)',
              boxShadow: 'var(--shadow-popover)',
              overflow: 'hidden',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                setProfileMenuOpen(false);
                const url = `${getPublicOrigin()}/u/${encodeURIComponent(profile.username)}`;
                try {
                  if (navigator.share) {
                    await navigator.share({
                      title: `${profile.display_alias} (@${profile.username}) on Boo`,
                      url,
                    });
                    return;
                  }
                  await navigator.clipboard.writeText(url);
                  onToast('Profile link copied.');
                } catch {
                  onToast('Profile link ready to share.');
                }
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '11px 14px',
                border: 'none',
                borderBottom: '1px solid var(--border-hairline)',
                background: 'transparent',
                color: 'var(--ink-primary)',
                fontSize: 13.5,
                fontWeight: 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Share2 size={15} />
              <span>Share profile</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                setProfileMenuOpen(false);
                try {
                  await navigator.clipboard.writeText(`@${profile.username}`);
                  onToast(`Copied @${profile.username}`);
                } catch {
                  onToast(`@${profile.username}`);
                }
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '11px 14px',
                border: 'none',
                borderBottom: !isMe ? '1px solid var(--border-hairline)' : 'none',
                background: 'transparent',
                color: 'var(--ink-primary)',
                fontSize: 13.5,
                fontWeight: 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Copy size={15} />
              <span>Copy @username</span>
            </button>
            {!isMe && (
              <>
                {profile.role === 'provider' && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onBookWithUser(profile.id);
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      padding: '11px 14px',
                      border: 'none',
                      borderBottom: '1px solid var(--border-hairline)',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <CalendarCheck size={15} />
                    <span>Meetup Check-In</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    setProfileMenuOpen(false);
                    try {
                      await apiRequest(`/api/users/${encodeURIComponent(profile.id)}/block`, { method: 'POST' });
                      onToast(`Blocked @${profile.username}.`);
                      onBack?.();
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to block user.', true);
                    }
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 9,
                    padding: '11px 14px',
                    border: 'none',
                    borderBottom: '1px solid var(--border-hairline)',
                    background: 'transparent',
                    color: 'var(--ink-primary)',
                    fontSize: 13.5,
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Ban size={15} />
                  <span>Block @{profile.username}</span>
                </button>
                {onReportUser && (
                  <button
                    id="btn-report-profile"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onReportUser({
                        id: profile.id,
                        display_alias: profile.display_alias,
                        username: profile.username,
                        kind: 'user',
                      });
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      padding: '11px 14px',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--sos-crimson)',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <Flag size={15} />
                    <span>Report @{profile.username}</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Full-Bleed Profile Banner with Floating Circular Back & ⋮ Controls */}
      <div
        ref={bannerWrapRef}
        className="profile-banner-wrap"
        style={{ position: 'sticky', top: -pinDistance, zIndex: 20, overflow: 'hidden' }}
      >
        {/* Boo scrim: solid emerald-black dim that deepens as the banner pins (no blur, no glass) */}
        <div
          ref={bannerOverlayRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 2,
            pointerEvents: 'none',
            background: 'linear-gradient(90deg, rgba(6, 22, 16, 0.78), rgba(11, 14, 19, 0.74))',
            opacity: 0,
            willChange: 'opacity',
          }}
        />
        {(() => {
          const isBannerImg = Boolean(
            profile.banner_url &&
              (profile.banner_url.startsWith('http') || profile.banner_url.startsWith('data:image/'))
          );
          return (
            <div
              className="profile-banner"
              role={isBannerImg ? 'button' : undefined}
              tabIndex={isBannerImg ? 0 : undefined}
              aria-label={isBannerImg ? `View ${profile.display_alias}'s banner` : undefined}
              style={{
                ...getBannerStyle(profile.banner_url),
                cursor: isBannerImg ? 'pointer' : 'default',
              }}
              onClick={() => {
                if (isBannerImg) {
                  setMediaPreview({
                    kind: 'banner',
                    url: profile.banner_url,
                    label: `${profile.display_alias}'s banner`,
                  });
                }
              }}
            />
          );
        })()}

        {/* Floating Top-Left Back Button */}
        {onBack && (
          <button
            id="btn-profile-back"
            type="button"
            aria-label="Back"
            onClick={(e) => {
              e.stopPropagation();
              onBack();
            }}
            style={{
              position: 'fixed',
              top: 'calc(10px + var(--safe-top))',
              left: 'max(12px, calc(50% - 278px))',
              zIndex: 30,
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              background: 'rgba(15, 20, 25, 0.42)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={18} />
          </button>
        )}

      </div>

      {/* Profile Info Block */}
      <div className="profile-body">
        <div className="profile-avatar-row">
          <div className="profile-avatar-edit-wrap">
            {(() => {
              const isAvatarImg = Boolean(
                profile.avatar_url &&
                  (profile.avatar_url.startsWith('http') || profile.avatar_url.startsWith('data:image/'))
              );
              return (
                <div
                  ref={avatarRef}
                  role={isAvatarImg ? 'button' : undefined}
                  tabIndex={isAvatarImg ? 0 : undefined}
                  aria-label={isAvatarImg ? `View ${profile.display_alias}'s profile picture` : undefined}
                  style={{
                    cursor: isAvatarImg ? 'pointer' : 'default',
                    borderRadius: profileAvatarShape === 'square' ? '22%' : '50%',
                    display: 'inline-flex',
                    position: 'relative',
                    zIndex: 21,
                    transform: 'scale(1)',
                    transformOrigin: 'bottom left',
                    willChange: 'transform',
                  }}
                  onClick={() => {
                    if (isAvatarImg) {
                      setMediaPreview({
                        kind: 'avatar',
                        url: profile.avatar_url,
                        label: `${profile.display_alias}'s profile picture`,
                      });
                    }
                  }}
                >
                  <Avatar name={profile.display_alias} avatarUrl={profile.avatar_url} size={78} shape={profileAvatarShape} />
                </div>
              );
            })()}
          </div>
          <div
            className="row"
            style={{
              gap: 6,
              flexWrap: 'nowrap',
              justifyContent: 'flex-end',
              alignItems: 'center',
              marginBottom: -6,
              minWidth: 0,
            }}
          >
            {isMe ? (
              <>
                <button
                  id="btn-profile-wallet"
                  className="btn btn-secondary btn-sm"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={onOpenWallet}
                >
                  <Wallet size={14} /> Wallet
                </button>
                <button
                  id="btn-edit-profile"
                  className="btn btn-primary btn-sm"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={openEditModal}
                >
                  <Edit3 size={14} /> Edit Profile
                </button>
              </>
            ) : (
              <>
                <button
                  id="btn-follow-profile"
                  className={`btn btn-sm ${profile.is_following ? 'btn-secondary' : 'btn-primary'}`}
                  style={{ whiteSpace: 'nowrap', flexShrink: 0, padding: '0 12px', fontSize: 12.5 }}
                  onClick={handleFollow}
                >
                  {profile.is_following ? 'Following' : profile.follows_me ? 'Follow back' : 'Follow'}
                </button>
                {Boolean(profile.subscriptions_enabled) && profile.role !== 'client' && (
                  <button
                    id="btn-subscribe-profile"
                    className={`btn btn-sm ${profile.is_subscribed ? 'btn-secondary' : 'btn-safe'}`}
                    style={{ whiteSpace: 'nowrap', flexShrink: 0, padding: '0 11px', fontSize: 12.5 }}
                    onClick={() => {
                      if (!profile.is_subscribed && onRequestSubscribe) {
                        onRequestSubscribe({
                          id: profile.id,
                          display_alias: profile.display_alias,
                          username: profile.username,
                          avatar_url: profile.avatar_url,
                          kyc_status: profile.kyc_status,
                          price_ngn: profile.subscription_price_ngn ?? 5000,
                        });
                      } else {
                        void apiRequest(`/api/users/${profile.id}/subscribe`, { method: 'POST' }).then(() => loadProfile(true));
                      }
                    }}
                  >
                    {profile.is_subscribed ? (
                      <>
                        <UserCheck size={13} /> Subscribed
                      </>
                    ) : (
                      <>
                        <UserPlus size={13} /> Subscribe
                      </>
                    )}
                  </button>
                )}
                {profile.is_following && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-icon"
                    title="Post notifications"
                    aria-label="Post notifications"
                    style={{
                      flexShrink: 0,
                      ...(profile.post_notification_mode && profile.post_notification_mode !== 'off'
                        ? { color: 'var(--safe-emerald)', borderColor: 'rgba(16, 185, 129, 0.45)' }
                        : {}),
                    }}
                    onClick={() => setPostNotifSheetOpen(true)}
                  >
                    {profile.post_notification_mode && profile.post_notification_mode !== 'off' ? (
                      <BellRing size={15} />
                    ) : (
                      <BellPlus size={15} />
                    )}
                  </button>
                )}
                <button
                  className="btn btn-secondary btn-icon"
                  style={{ flexShrink: 0 }}
                  title="Message"
                  onClick={() => onMessageUser(profile.id)}
                >
                  <MessageCircle size={15} />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Name, @username & Verification */}
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <h1 ref={nameRef} style={{ fontSize: 21, fontWeight: 700 }}>
            <RichDisplayName name={profile.display_alias} emojiSize={20} />
          </h1>
          {(profile.kyc_status === 'VERIFIED' || profile.org_verified) && (
            <button
              type="button"
              style={{
                border: 'none',
                background: 'transparent',
                padding: 2,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                justifyContent: 'center',
                cursor: 'pointer',
              }}
              onClick={() => setShowKycInfo((v) => !v)}
              aria-label="Verified account info"
              aria-expanded={showKycInfo}
            >
              <VerifiedBadge size={20} isOrg={Boolean(profile.org_verified)} />
              {profile.affiliated_org && <AffiliateBadge org={profile.affiliated_org} size={18} />}
            </button>
          )}
        </div>
        <div className="muted mono" style={{ fontSize: 13, marginTop: 2 }}>@{profile.username}</div>

        {/* X-Style Verified Account Info Sheet (Boo bottom-docked sheet) */}
        {showKycInfo && createPortal(
          <div
            onClick={() => setShowKycInfo(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: 'rgba(0, 0, 0, 0.58)',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                background: 'var(--bg-canvas)',
                color: 'var(--ink-primary)',
                borderTopLeftRadius: 22,
                borderTopRightRadius: 22,
                padding: '12px 20px calc(26px + var(--safe-bottom, 0px))',
                borderTop: '1px solid var(--border-hairline)',
                boxShadow: '0 -14px 44px rgba(0, 0, 0, 0.28)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ width: 40, height: 4, borderRadius: 999, background: 'var(--border-strong, rgba(148,163,184,0.4))', margin: '0 auto 14px' }} />
              <div className="row-between" style={{ marginBottom: 16 }}>
                <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>
                  {profile.kyc_status === 'VERIFIED' || profile.org_verified
                    ? 'Verified account'
                    : 'Verification status'}
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Close"
                  onClick={() => setShowKycInfo(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ paddingTop: 2, flexShrink: 0 }}>
                    <VerifiedBadge size={20} isOrg={Boolean(profile.org_verified)} />
                  </div>
                  <div style={{ fontSize: 14.5, lineHeight: 1.45, color: 'var(--ink-primary)' }}>
                    {profile.org_verified ? (
                      <>
                        This account is a <strong>verified organization</strong> on Boo.
                      </>
                    ) : profile.affiliated_org ? (
                      <>
                        This account is verified and is an affiliate of{' '}
                        <button
                          type="button"
                          className="link-inline"
                          style={{ color: 'var(--safe-emerald)', fontWeight: 700, fontSize: 14.5 }}
                          onClick={() => {
                            setShowKycInfo(false);
                            onOpenProfile(profile.affiliated_org!.username);
                          }}
                        >
                          @{profile.affiliated_org.username}
                        </button>{' '}
                        on Boo.
                      </>
                    ) : profile.kyc_status === 'VERIFIED' ? (
                      <>
                        This account is <strong>verified</strong> on Boo.
                      </>
                    ) : profile.kyc_status === 'PENDING' ? (
                      <>@{profile.username} has sent a verification request to Boo Admin and is under review.</>
                    ) : (
                      <>@{profile.username} is not verified yet.</>
                    )}
                  </div>
                </div>

                {profile.affiliated_org && (
                  <div className="row" style={{ alignItems: 'center', gap: 12 }}>
                    <AffiliateBadge org={profile.affiliated_org} size={20} />
                    <div style={{ fontSize: 14.5, lineHeight: 1.45 }}>
                      This account is affiliated with{' '}
                      <button
                        type="button"
                        className="link-inline"
                        style={{ color: 'var(--safe-emerald)', fontWeight: 700, fontSize: 14.5 }}
                        onClick={() => {
                          setShowKycInfo(false);
                          onOpenProfile(profile.affiliated_org!.username);
                        }}
                      >
                        {profile.affiliated_org.display_alias}
                      </button>
                      .
                    </div>
                  </div>
                )}

                {(profile.kyc_status === 'VERIFIED' || profile.org_verified) && (
                  <div className="row" style={{ alignItems: 'center', gap: 12 }}>
                    <Calendar size={19} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
                    <div style={{ fontSize: 14.5, color: 'var(--ink-primary)' }}>
                      Verified since{' '}
                      <strong>
                        {(() => {
                          const vd = new Date(profile.verified_at || profile.created_at);
                          return vd.toLocaleDateString('en-US', {
                            month: 'long',
                            year: 'numeric',
                            ...(vd.getUTCFullYear() < 1 ? { era: 'short' as const } : {}),
                          });
                        })()}
                      </strong>
                      .
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Bio (supports clickable @username mentions with zero notifications) */}
        {profile.bio && (
          <p style={{ margin: '10px 0 0', fontSize: 14.5, lineHeight: 1.5, wordBreak: 'break-word' }}>
            <RichPostText text={profile.bio} onOpenProfile={onOpenProfile} />
          </p>
        )}

        {/* Precise Nigeria Location, Account Created Date, Username Change Count */}
        <div className="profile-meta-list">
          <div className="profile-meta-item">
            <MapPin size={14} color="#0B7A5C" style={{ flexShrink: 0 }} />
            <span>{profile.precise_location || profile.city}</span>
          </div>
          {profile.website_url && (
            <div className="profile-meta-item">
              <Link2 size={14} color="#0B7A5C" style={{ flexShrink: 0 }} />
              <a
                className="profile-website"
                href={/^https?:\/\//i.test(profile.website_url) ? profile.website_url : `https://${profile.website_url}`}
                target="_blank"
                rel="noopener noreferrer nofollow ugc"
                onClick={(e) => e.stopPropagation()}
              >
                {profile.website_url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
              </a>
            </div>
          )}
          <div className="profile-meta-item">
            <Calendar size={14} style={{ flexShrink: 0 }} />
            <span>Joined {joinedFormatted}</span>
          </div>
          <div className="profile-meta-item">
            <button
              id="btn-open-username-history"
              type="button"
              className="uh-meta-btn"
              onClick={() => setShowHistory(true)}
            >
              <History size={14} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
              <span>
                Username changed{' '}
                <strong>
                  {profile.username_change_count} {profile.username_change_count === 1 ? 'time' : 'times'}
                </strong>
              </span>
              <ChevronRight size={14} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            </button>
          </div>
        </div>

        <div className="profile-stats">
          <button
            id="btn-view-following"
            type="button"
            className="link-inline"
            style={{ color: 'var(--ink-primary)', fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 4 }}
            onClick={() => openSubsModal('following')}
          >
            <strong>{profile.following_count ?? 0}</strong>
            <span className="muted">Following</span>
          </button>
          <button
            id="btn-view-followers"
            type="button"
            className="link-inline"
            style={{ color: 'var(--ink-primary)', fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 4 }}
            onClick={() => openSubsModal('followers')}
          >
            <strong>{profile.followers_count ?? 0}</strong>
            <span className="muted">{(profile.followers_count ?? 0) === 1 ? 'Follower' : 'Followers'}</span>
          </button>
        </div>

        {/* Boo mutuals: people you follow who follow this profile */}
        {!isMe && (profile.known_followers_count ?? 0) > 0 && (
          <button
            type="button"
            className="profile-mutuals"
            onClick={() => openSubsModal('followers')}
            aria-label="View followers you know"
          >
            <span className="profile-mutuals-stack">
              {(profile.known_followers || []).map((k) => (
                <span key={`km-${k.id}`} className="profile-mutuals-av">
                  <Avatar name={k.display_alias} avatarUrl={k.avatar_url} size={24} />
                </span>
              ))}
            </span>
            <span className="profile-mutuals-text">
              Followed by{' '}
              {(profile.known_followers || [])
                .slice(0, 2)
                .map((k) => k.display_alias)
                .join(', ')}
              {(profile.known_followers_count ?? 0) > 2
                ? ` and ${(profile.known_followers_count ?? 0) - 2} other${(profile.known_followers_count ?? 0) - 2 === 1 ? '' : 's'} you follow`
                : ' — people you follow'}
            </span>
          </button>
        )}
        {/* Featured Community Card (Max 1 per profile, managed in Settings) */}
        {profile.featured_community && (
          <div style={{ marginTop: 14 }}>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 14 }}>Community</strong>
            </div>
            {profile.featured_community && (
              <div
                className="link-preview-card"
                style={{ marginTop: 0 }}
                onClick={() => onOpenCommunity?.(profile.featured_community!.id)}
              >
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 12,
                    overflow: 'hidden',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-hairline)',
                    flexShrink: 0,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  {profile.featured_community.avatar_url ? (
                    <img
                      src={profile.featured_community.avatar_url}
                      alt={profile.featured_community.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Users size={20} color="#10B981" />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {profile.featured_community.name}
                  </div>
                  {profile.featured_community.description && (
                    <div className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {profile.featured_community.description}
                    </div>
                  )}
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                    {profile.featured_community.member_count.toLocaleString()}{' '}
                    {profile.featured_community.member_count === 1 ? 'member' : 'members'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* X-style Icon Tabs: icon only when inactive, icon + label when active (pins below collapsed header) */}
      <div
        className="underline-tabs static-tabs"
        role="tablist"
        aria-label="Profile content tabs"
        style={{
          position: 'sticky',
          top: headerH - 1,
          zIndex: 27,
          background: 'var(--bg-canvas)',
        }}
      >
        <button
          id="profile-tab-posts"
          type="button"
          aria-label="Posts"
          className={`underline-tab ${effectiveTab === 'posts' ? 'active' : ''}`}
          onClick={() => setSubTab('posts')}
        >
          <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <LayoutGrid size={16} />
            {effectiveTab === 'posts' && <span>Posts</span>}
          </span>
        </button>
        {(profile.affiliates?.length ?? 0) > 0 && (
          <button
            id="profile-tab-affiliates"
            type="button"
            aria-label="Affiliates"
            className={`underline-tab ${effectiveTab === 'affiliates' ? 'active' : ''}`}
            onClick={() => setSubTab('affiliates')}
          >
            <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
              <Building2 size={16} />
              {effectiveTab === 'affiliates' && <span>Affiliates</span>}
            </span>
          </button>
        )}
        <button
          id="profile-tab-replies"
          type="button"
          aria-label="Replies"
          className={`underline-tab ${effectiveTab === 'replies' ? 'active' : ''}`}
          onClick={() => setSubTab('replies')}
        >
          <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <MessageCircle size={16} />
            {effectiveTab === 'replies' && <span>Replies</span>}
          </span>
        </button>
        <button
          id="profile-tab-reposts"
          type="button"
          aria-label="Reposts"
          className={`underline-tab ${effectiveTab === 'reposts' ? 'active' : ''}`}
          onClick={() => setSubTab('reposts')}
        >
          <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <Repeat2 size={17} />
            {effectiveTab === 'reposts' && <span>Reposts</span>}
          </span>
        </button>
        <button
          id="profile-tab-collabs"
          type="button"
          aria-label="Collabs"
          className={`underline-tab ${effectiveTab === 'collabs' ? 'active' : ''}`}
          onClick={() => setSubTab('collabs')}
        >
          <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <Users size={16} />
            {effectiveTab === 'collabs' && <span>Collabs</span>}
          </span>
        </button>
        {isMe && (
          <button
            id="profile-tab-likes"
            type="button"
            aria-label="Likes"
            className={`underline-tab ${effectiveTab === 'likes' ? 'active' : ''}`}
            onClick={() => setSubTab('likes')}
          >
            <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
              <Heart size={16} />
              {effectiveTab === 'likes' && <span>Likes</span>}
            </span>
          </button>
        )}
      </div>

      {(() => {
        const availableTabs: Array<'posts' | 'affiliates' | 'replies' | 'reposts' | 'collabs' | 'likes'> = [
          'posts',
          ...((profile.affiliates?.length ?? 0) > 0 ? (['affiliates'] as const) : []),
          'replies',
          'reposts',
          'collabs',
          ...(isMe ? (['likes'] as const) : []),
        ];
        const tabIdx = Math.max(0, availableTabs.indexOf(effectiveTab));

        const renderPostList = (list: FeedPost[], emptyLabel: string, allowPinnedBadge = false) =>
          list.length === 0 ? (
            <div className="section-pad muted" style={{ textAlign: 'center', padding: 36, fontSize: 13.5 }}>
              No {emptyLabel} yet.
            </div>
          ) : (
            list.map((post) => (
              <div key={post.id}>
                {allowPinnedBadge && post.is_pinned_to_profile && (
                  <div className="muted row" style={{ gap: 6, padding: '8px 16px 0', fontSize: 12, fontWeight: 600 }}>
                    <Pin size={12} /> Pinned
                  </div>
                )}
                <PostCard
                  post={post}
                  currentUserId={currentUser.id}
                  onOpenProfile={onOpenProfile}
                  onOpenPost={onOpenPost}
                  onOpenCommunity={onOpenCommunity}
                  onPinChanged={() => loadProfile(false)}
                  onToast={onToast}
                  onSharePost={onSharePost}
                  onClickHashtag={onClickHashtag}
                  onLike={handleLike}
                  onRepost={handleRepost}
                  onQuotePost={onQuotePost}
                  onBookmark={handleBookmark}
                  onEdit={async (postId, payload) => {
                    try {
                      await apiRequest(`/api/posts/${postId}`, { method: 'PATCH', body: payload });
                      await loadProfile(true);
                      onToast('Post updated.');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to edit post.', true);
                    }
                  }}
                  onDelete={async (postId) => {
                    try {
                      await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
                      await loadProfile(true);
                      onToast('Post deleted.');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to delete post.', true);
                    }
                  }}
                  onReportUser={onReportUser}
                  onRequestSubscribe={onRequestSubscribe}
                />
              </div>
            ))
          );

        return (
          <SwipePager
            activeIndex={tabIdx}
            onChangeIndex={(nextIdx) => {
              const t = availableTabs[nextIdx];
              if (t) setSubTab(t);
            }}
          >
            {availableTabs.map((tKey) => {
              if (tKey === 'posts') return <div key="posts">{renderPostList(data.posts || [], 'posts', true)}</div>;
              if (tKey === 'reposts') return <div key="reposts">{renderPostList(data.reposts || [], 'reposts')}</div>;
              if (tKey === 'collabs') return <div key="collabs">{renderPostList(data.collabs || [], 'collabs')}</div>;
              if (tKey === 'likes') {
                return (
                  <div key="likes">
                    <div
                      className="row muted"
                      style={{
                        gap: 6,
                        padding: '8px 16px',
                        fontSize: 12,
                        background: 'var(--bg-subtle)',
                        borderBottom: '1px solid var(--border-hairline)',
                      }}
                    >
                      <Lock size={12} />
                      <span>Your liked posts are private — only you can see this tab.</span>
                    </div>
                    {renderPostList(data.likes || [], 'likes')}
                  </div>
                );
              }
              if (tKey === 'affiliates') {
                return (
                  <div key="affiliates">
                    {(profile.affiliates || []).map((aff) => (
                      <div
                        key={aff.id}
                        className="list-row clickable"
                        onClick={() => onOpenProfile(aff.username)}
                      >
                        <div className="row-between" style={{ gap: 10, alignItems: 'flex-start' }}>
                          <div className="row" style={{ gap: 11, minWidth: 0, flex: 1, alignItems: 'flex-start' }}>
                            <Avatar name={aff.display_alias} avatarUrl={aff.avatar_url} size={44} />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: 14.5 }}>{aff.display_alias}</strong>
                                <VerifiedBadge size={14} isOrg={Boolean(aff.org_verified)} />
                                <AffiliateBadge
                                  org={{
                                    id: profile.id,
                                    display_alias: profile.org_name || profile.display_alias,
                                    username: profile.username,
                                    avatar_url: profile.avatar_url,
                                  }}
                                  size={14}
                                />
                              </div>
                              <div className="muted" style={{ fontSize: 12.5 }}>@{aff.username}</div>
                              {(aff.role_label || aff.bio) && (
                                <div style={{ fontSize: 13.5, marginTop: 4, color: 'var(--ink-primary)', lineHeight: 1.4 }}>
                                  {aff.role_label || aff.bio}
                                </div>
                              )}
                            </div>
                          </div>
                          {aff.id !== currentUser.id && (
                            <button
                              type="button"
                              className={`btn btn-sm ${aff.is_following ? 'btn-secondary' : 'btn-primary'}`}
                              style={{ flexShrink: 0 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleFollowInList(aff.id);
                              }}
                            >
                              {aff.is_following ? 'Following' : 'Follow'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <div key="replies">
                  {(data.replies || []).length === 0 ? (
                    <div className="section-pad muted" style={{ textAlign: 'center', padding: 36, fontSize: 13.5 }}>
                      No replies yet.
                    </div>
                  ) : (
                    (data.replies || []).map((rep) => (
                      <article
                        key={rep.id}
                        className="feed-item"
                        style={{ cursor: 'pointer' }}
                        onClick={() => onOpenPost(rep.post_id, rep.id)}
                      >
                        <div className="row" style={{ alignItems: 'flex-start', gap: 11 }}>
                          <Avatar name={profile.display_alias} avatarUrl={profile.avatar_url} size={40} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="row-between" style={{ gap: 8 }}>
                              <div className="row" style={{ gap: 5, minWidth: 0, overflow: 'hidden' }}>
                                <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {profile.display_alias}
                                </strong>
                                {(profile.kyc_status === 'VERIFIED' || profile.org_verified) && (
                                  <VerifiedBadge size={13} isOrg={Boolean(profile.org_verified)} />
                                )}
                                {profile.affiliated_org && (
                                  <AffiliateBadge org={profile.affiliated_org} size={13} />
                                )}
                                <span className="muted" style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  @{profile.username}
                                </span>
                              </div>
                              <span className="muted" style={{ fontSize: 12, flexShrink: 0 }}>
                                {formatRelativeTime(rep.created_at)}
                              </span>
                            </div>
                            <div className="row muted" style={{ gap: 4, fontSize: 12.5, marginTop: 1 }}>
                              <CornerDownRight size={12} />
                              <span>
                                Replying to <strong style={{ color: 'var(--safe-emerald)' }}>@{rep.post_author_username}</strong>
                              </span>
                            </div>
                            <p className="post-body" style={{ marginTop: 6 }}>
                              <RichPostText
                                text={rep.content}
                                onOpenProfile={onOpenProfile}
                                onClickHashtag={onClickHashtag}
                              />
                            </p>
                            <div
                              className="card-subtle muted"
                              style={{
                                marginTop: 8,
                                padding: '8px 10px',
                                fontSize: 12.5,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {rep.post_is_deleted ? (
                                <span>This post was deleted by the post author.</span>
                              ) : (
                                <>
                                  <strong>{rep.post_author_alias}:</strong> {rep.post_content || 'Media post'}
                                </>
                              )}
                            </div>
                            <div
                              className="post-actions"
                              style={{ justifyContent: 'space-between', maxWidth: 380 }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button type="button" className="post-action-btn" onClick={() => onOpenPost(rep.post_id, rep.id)}>
                                <MessageCircle size={15} />
                                <span>{rep.replies_count ?? 0}</span>
                              </button>
                              <button
                                type="button"
                                className={`post-action-btn ${rep.liked_by_me ? 'active-like' : ''}`}
                                onClick={() => handleLikeReply(rep.id)}
                              >
                                <Heart size={15} fill={rep.liked_by_me ? 'currentColor' : 'none'} />
                                <span>{rep.likes_count}</span>
                              </button>
                              <button type="button" className="post-action-btn" onClick={() => onOpenPost(rep.post_id, rep.id)}>
                                <BarChart2 size={15} />
                                <span>{formatCompactNumber(rep.views_count ?? 1)}</span>
                              </button>
                              <button
                                type="button"
                                className="post-action-btn"
                                style={rep.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : undefined}
                                onClick={() => handleBookmarkReply(rep.id)}
                              >
                                <Bookmark size={15} fill={rep.bookmarked_by_me ? 'currentColor' : 'none'} />
                              </button>
                              <button type="button" className="post-action-btn" onClick={() => handleShareReply(rep)}>
                                <Share2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              );
            })}
          </SwipePager>
        );
      })()}

      {/* Full-Screen X-Style Edit Profile Page */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit profile"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'var(--bg-canvas)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <form
            onSubmit={handleSaveProfile}
            autoComplete="off"
            style={{
              width: '100%',
              maxWidth: 580,
              margin: '0 auto',
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--bg-canvas)',
            }}
          >
            {/* Top Sticky Header: ← Edit profile | Save */}
            <div
              className="row-between"
              style={{
                flexShrink: 0,
                height: 'calc(56px + var(--safe-top))',
                padding: 'var(--safe-top) 14px 0',
                borderBottom: '1px solid var(--border-hairline)',
                background: 'var(--bg-canvas)',
              }}
            >
              <div className="row" style={{ gap: 14 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Close edit profile"
                  onClick={() => setEditing(false)}
                >
                  <ArrowLeft size={20} />
                </button>
                <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.015em' }}>Edit profile</span>
              </div>
              <button
                id="btn-save-profile"
                type="submit"
                className="btn btn-primary btn-sm"
                style={{
                  borderRadius: 999,
                  height: 34,
                  padding: '0 18px',
                  fontSize: 13.5,
                  fontWeight: 700,
                }}
                disabled={saving || avatarCheck.state === 'scanning' || bannerCheck.state === 'scanning'}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>

            {/* Scrollable Full-Screen Body */}
            <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
              {/* Full-Bleed X-Style Banner with Centered Camera Overlay */}
              <div
                style={{
                  ...getBannerStyle(editBanner),
                  aspectRatio: '3 / 1',
                  position: 'relative',
                  width: '100%',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'rgba(0, 0, 0, 0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 14,
                  }}
                >
                  <button
                    type="button"
                    aria-label="Upload banner photo"
                    onClick={() => bannerInputRef.current?.click()}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'rgba(14, 17, 22, 0.65)',
                      color: '#FFFFFF',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Camera size={20} />
                  </button>
                  {(editBanner.startsWith('data:image/') || editBanner.startsWith('http')) && (
                    <button
                      type="button"
                      aria-label="Adjust banner crop"
                      onClick={() => setCropTarget({ mode: 'banner', src: editBanner })}
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        border: 'none',
                        background: 'rgba(14, 17, 22, 0.65)',
                        color: '#FFFFFF',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <SlidersHorizontal size={18} />
                    </button>
                  )}
                </div>
              </div>

              {/* Overlapping Circular Avatar + Quick Photo Actions */}
              <div style={{ padding: '0 18px' }}>
                <div className="row-between" style={{ alignItems: 'flex-end', marginTop: -42, marginBottom: 14 }}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Change profile photo"
                    onClick={() => avatarInputRef.current?.click()}
                    style={{
                      position: 'relative',
                      width: 84,
                      height: 84,
                      borderRadius: '50%',
                      border: '4px solid var(--bg-canvas)',
                      overflow: 'hidden',
                      cursor: 'pointer',
                      flexShrink: 0,
                      background: 'var(--bg-canvas)',
                    }}
                  >
                    <Avatar name={editAlias || profile.display_alias} avatarUrl={editAvatar} size={76} />
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(0, 0, 0, 0.34)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFFFFF',
                      }}
                    >
                      <Camera size={22} />
                    </div>
                  </div>

                  <div className="row" style={{ gap: 8, paddingBottom: 4 }}>
                    <button
                      id="btn-selfie-avatar"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ borderRadius: 999, height: 32, padding: '0 12px', fontSize: 12.5 }}
                      onClick={() => selfieInputRef.current?.click()}
                    >
                      <Camera size={13} /> Selfie
                    </button>
                    {(editAvatar.startsWith('data:image/') || editAvatar.startsWith('http')) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ borderRadius: 999, height: 32, padding: '0 12px', fontSize: 12.5 }}
                        onClick={() => setCropTarget({ mode: 'avatar', src: editAvatar })}
                      >
                        <SlidersHorizontal size={13} /> Adjust
                      </button>
                    )}
                  </div>
                </div>

                {/* Hidden File Inputs */}
                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleSelectBannerFile}
                />
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleSelectAvatarFile}
                />
                <input
                  ref={selfieInputRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  style={{ display: 'none' }}
                  onChange={handleSelectAvatarFile}
                />

                {/* Authenticity Feedback (only shown when active) */}
                {bannerCheck.state !== 'idle' && (
                  <div className={`authenticity-status ${bannerCheck.state}`} style={{ marginBottom: 12 }}>
                    {bannerCheck.state === 'scanning' && <Loader2 size={14} />}
                    {bannerCheck.state === 'ok' && <CheckCircle2 size={14} />}
                    {bannerCheck.state === 'error' && <AlertTriangle size={14} />}
                    <span>{bannerCheck.text}</span>
                  </div>
                )}
                {avatarCheck.state !== 'idle' && (
                  <div className={`authenticity-status ${avatarCheck.state}`} style={{ marginBottom: 12 }}>
                    {avatarCheck.state === 'scanning' && <Loader2 size={14} />}
                    {avatarCheck.state === 'ok' && <CheckCircle2 size={14} />}
                    {avatarCheck.state === 'error' && <AlertTriangle size={14} />}
                    <span>{avatarCheck.text}</span>
                  </div>
                )}

                {/* Airy X-Style Form Fields */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingBottom: 44 }}>
                  <div className="field" style={{ gap: 6 }}>
                    <div className="row-between">
                      <label htmlFor="edit-alias" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        Name
                      </label>
                      <span className="muted tabular" style={{ fontSize: 12 }}>
                        {editAlias.replace(/:[a-z0-9_+-]{2,32}:/gi, 'X').length}/20
                      </span>
                    </div>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <RichEmojiComposer
                        id="edit-alias"
                        singleLine
                        className="input"
                        maxLength={80}
                        placeholder="Your display name"
                        style={{
                          height: 46,
                          minHeight: 46,
                          fontSize: 15.5,
                          lineHeight: '24px',
                          padding: '10px 44px 10px 14px',
                          borderRadius: 10,
                          width: '100%',
                          display: 'block',
                        }}
                        value={editAlias}
                        onChange={(next) => setEditAlias(next.slice(0, 80))}
                      />
                      <button
                        type="button"
                        aria-label="Add emoji to name"
                        onClick={() => setAliasEmojiOpen(true)}
                        style={{
                          position: 'absolute',
                          right: 8,
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--safe-emerald)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Smile size={18} />
                      </button>
                    </div>
                  </div>

                  <div className="field" style={{ gap: 6 }}>
                    <div className="row-between">
                      <label htmlFor="edit-username" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        Username
                      </label>
                      <span className="muted tabular" style={{ fontSize: 12 }}>
                        {editUsername.length}/15
                      </span>
                    </div>
                    <input
                      id="edit-username"
                      className="input mono"
                      minLength={3}
                      maxLength={15}
                      style={{ height: 46, fontSize: 15, padding: '0 14px', borderRadius: 10 }}
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 15))}
                      required
                    />
                    <span className="muted" style={{ fontSize: 12 }}>
                      Username changes are recorded on your public transparency counter.
                    </span>
                  </div>

                  <div className="field" style={{ gap: 6 }}>
                    <div className="row-between">
                      <label htmlFor="edit-bio" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        Bio
                      </label>
                      <span className="muted tabular" style={{ fontSize: 12 }}>
                        {editBio.length}/300
                      </span>
                    </div>
                    <textarea
                      id="edit-bio"
                      className="textarea"
                      rows={4}
                      maxLength={300}
                      placeholder="Add a bio to your profile"
                      style={{ fontSize: 15, lineHeight: 1.5, padding: '12px 14px', borderRadius: 10 }}
                      value={editBio}
                      onChange={(e) => setEditBio(e.target.value)}
                    />
                  </div>

                  <div className="field" style={{ gap: 6 }}>
                    <label htmlFor="edit-website" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Website
                    </label>
                    <input
                      id="edit-website"
                      className="input"
                      type="url"
                      inputMode="url"
                      autoCapitalize="none"
                      maxLength={200}
                      placeholder="yourwebsite.com"
                      value={editWebsite}
                      onChange={(e) => setEditWebsite(e.target.value)}
                    />
                  </div>

                  {isOrgProfile && (
                    <div className="field" style={{ gap: 8 }}>
                      <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        Profile photo shape
                      </label>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {([
                          ['auto', 'Default'],
                          ['square', 'Rounded square'],
                          ['circle', 'Circle'],
                        ] as const).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            className={`btn btn-sm ${editShape === val ? 'btn-primary' : 'btn-secondary'}`}
                            style={{ flex: 1, whiteSpace: 'nowrap' }}
                            onClick={() => setEditShape(val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="field" style={{ gap: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Location
                    </label>
                    <button
                      type="button"
                      onClick={() => setLocationPickerOpen(true)}
                      className="row-between"
                      style={{
                        width: '100%',
                        gap: 8,
                        height: 46,
                        padding: '0 14px',
                        borderRadius: 10,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-hairline)',
                        fontSize: 15,
                        color: editLocation ? 'var(--ink-primary)' : 'var(--ink-tertiary)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span className="row" style={{ gap: 8, minWidth: 0, overflow: 'hidden' }}>
                        <MapPin size={15} color="var(--safe-emerald)" style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {editLocation || 'Add your location (e.g. New York, Earth)'}
                        </span>
                      </span>
                      <ChevronRight size={16} color="var(--ink-tertiary)" style={{ flexShrink: 0 }} />
                    </button>
                    <span className="muted" style={{ fontSize: 12 }}>
                      Search any place worldwide or type anything you like.
                    </span>
                  </div>
                  {locationPickerOpen &&
                    createPortal(
                      <LocationPickerModal
                        open={locationPickerOpen}
                        initialValue={editLocation}
                        onCancel={() => setLocationPickerOpen(false)}
                        onDone={(loc) => {
                          setEditLocation(loc);
                          setLocationPickerOpen(false);
                        }}
                      />,
                      document.body
                    )}

                  <div
                    className="field"
                    style={{
                      gap: 6,
                      paddingTop: 14,
                      borderTop: '1px solid var(--border-hairline)',
                    }}
                  >
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Banner theme
                    </label>
                    <Dropdown
                      id="dd-edit-banner"
                      value={editBanner.startsWith('banner:') ? editBanner : ''}
                      options={BANNER_DROPDOWN_OPTIONS}
                      onChange={(v) => {
                        setEditBanner(v);
                        setBannerAudit(null);
                        setBannerCheck({ state: 'idle', text: '' });
                      }}
                      placeholder="Choose a preset gradient…"
                    />
                  </div>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Image Crop & Adjustment Studio Modal */}
      {cropTarget && (
        <ImageEditorModal
          src={cropTarget.src}
          mode={cropTarget.mode}
          onCancel={() => setCropTarget(null)}
          onApply={(croppedDataUrl) => {
            if (cropTarget.mode === 'avatar') {
              setEditAvatar(croppedDataUrl);
              setAvatarCheck({ state: 'ok', text: 'Face & framing ready. Tap Save Changes.' });
            } else {
              setEditBanner(croppedDataUrl);
              setBannerCheck({ state: 'ok', text: 'Banner framing ready. Tap Save Changes.' });
            }
            setCropTarget(null);
          }}
        />
      )}
      {/* Floating + New Post button on own & other users' profiles */}
      {!editing && !subsModal && !composeOpen && (
        <button
          id="btn-profile-new-post"
          type="button"
          aria-label={isMe ? 'Create new post' : `Post mentioning @${profile.username}`}
          title={isMe ? 'Create new post' : `Post mentioning @${profile.username}`}
          onClick={() => setComposeOpen(true)}
          style={{
            position: 'fixed',
            bottom: 'calc(74px + env(safe-area-inset-bottom))',
            right: 'max(16px, calc((100vw - 580px) / 2 + 16px))',
            zIndex: 35,
            width: 52,
            height: 52,
            borderRadius: '50%',
            border: 'none',
            background: 'var(--safe-emerald)',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 6px 20px rgba(14, 124, 95, 0.36)',
            cursor: 'pointer',
          }}
        >
          <Plus size={24} strokeWidth={2.4} />
        </button>
      )}

      {composeOpen && (
        <Suspense fallback={null}>
          <ProfileComposeModal
            user={currentUser}
            open={composeOpen}
            initialMention={!isMe && profile?.username ? profile.username : null}
            onClose={() => setComposeOpen(false)}
            onPublished={async () => {
              if (isMe) setSubTab('posts');
              await loadProfile(true);
            }}
            onToast={onToast}
          />
        </Suspense>
      )}

      {mediaPreview && createPortal(
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={mediaPreview.label}
          onClick={() => setMediaPreview(null)}
        >
          <button
            type="button"
            aria-label="Close viewer"
            onClick={(e) => {
              e.stopPropagation();
              setMediaPreview(null);
            }}
            style={{
              position: 'fixed',
              top: 'calc(var(--safe-top, 0px) + 14px)',
              left: 14,
              zIndex: 100,
              width: 38,
              height: 38,
              borderRadius: '50%',
              border: 'none',
              background: 'rgba(255, 255, 255, 0.14)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={20} />
          </button>
          <img
            src={mediaPreview.url}
            alt={mediaPreview.label}
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: mediaPreview.kind === 'avatar' ? 'min(86vw, 380px)' : '100%',
              maxHeight: mediaPreview.kind === 'avatar' ? 'min(86vw, 380px)' : '82dvh',
              width: mediaPreview.kind === 'avatar' ? 'min(86vw, 380px)' : 'auto',
              height: mediaPreview.kind === 'avatar' ? 'min(86vw, 380px)' : 'auto',
              borderRadius: mediaPreview.kind === 'avatar' ? '50%' : 12,
              objectFit: mediaPreview.kind === 'avatar' ? 'cover' : 'contain',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.55)',
            }}
          />
        </div>,
        document.body
      )}

      {postNotifSheetOpen && !isMe && createPortal(
        <div
          onClick={() => setPostNotifSheetOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'rgba(0, 0, 0, 0.58)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 520,
              background: 'var(--bg-canvas)',
              color: 'var(--ink-primary)',
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              padding: '12px 20px calc(26px + var(--safe-bottom, 0px))',
              borderTop: '1px solid var(--border-hairline)',
              boxShadow: '0 -14px 44px rgba(0, 0, 0, 0.28)',
            }}
          >
            <div style={{ width: 40, height: 4, borderRadius: 999, background: 'var(--border-strong, rgba(148,163,184,0.4))', margin: '0 auto 14px' }} />
            <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.2 }}>Don't miss a thing</div>
            <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginTop: 4, marginBottom: 16 }}>
              @{profile.username}
            </div>

            {(
              [
                {
                  mode: 'all_posts' as const,
                  title: 'All Posts',
                  desc: "Get notifications for all of this account's Posts.",
                },
                {
                  mode: 'posts_and_replies' as const,
                  title: 'All Posts & Replies',
                  desc: "Get notifications for this account's Posts & replies.",
                },
                {
                  mode: 'off' as const,
                  title: 'Off',
                  desc: "Turn off notifications for this account's Posts.",
                },
              ]
            ).map((opt) => {
              const currentMode = profile.post_notification_mode || 'off';
              const active = currentMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  disabled={savingPostNotif}
                  onClick={() => handleSetPostNotifMode(opt.mode)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 14,
                    padding: '14px 0',
                    background: 'none',
                    border: 'none',
                    borderTop: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                    textAlign: 'left',
                    cursor: savingPostNotif ? 'wait' : 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{opt.title}</div>
                    <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>{opt.desc}</div>
                  </div>
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      border: active ? '2px solid var(--safe-emerald)' : '2px solid rgba(148, 163, 184, 0.55)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {active && (
                      <span
                        style={{
                          width: 11,
                          height: 11,
                          borderRadius: '50%',
                          background: 'var(--safe-emerald)',
                        }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      )}

      <EmojiPickerModal
        open={aliasEmojiOpen}
        zIndex={2300}
        currentUserId={currentUser.id}
        onClose={() => setAliasEmojiOpen(false)}
        onSelect={(token) => {
          setEditAlias((prev) => {
            const next = `${prev}${token}`;
            return next.length <= 80 ? next : prev;
          });
        }}
        onToast={(msg) => onToast(msg, true)}
      />
    </div>
    </PullToRefresh>
  );
}
