import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  Clock,
  Hash,
  MapPin,
  Search,
  Settings,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary } from '../api';
import { booEngine } from '../engine';
import { Avatar } from './Avatar';
import { CashtagInlineCard } from './CashtagInlineCard';
import { Dropdown } from './Dropdown';
import { MarketSparkline, formatMarketPrice } from './MarketSparkline';
import { PostCard } from './PostCard';
import type { ReportTarget } from './ReportUserModal';
import type { SubscribeTarget } from './SubscribeModal';
import { VerifiedBadge, AffiliateBadge } from './VerifiedBadge';

interface SearchPanelProps {
  initialQuery?: string;
  currentUserId?: string;
  userAvatar?: string;
  userAlias?: string;
  refreshKey?: number;
  onOpenSidebar?: () => void;
  onOpenSettings?: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onQuotePost?: (post: FeedPost) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

interface SuggestionUser {
  org_verified?: boolean;
  affiliated_org?: { id: string; display_alias: string; username: string; avatar_url: string; role_label?: string } | null;
  id: string;
  display_alias: string;
  username: string;
  avatar_url?: string | null;
  kyc_status?: string;
  city?: string;
  precise_location?: string;
  subscribers_count?: number;
}

interface SearchSuggestionsResponse {
  users: SuggestionUser[];
  hashtags: { tag: string; count: number }[];
  locations: string[];
}

type RecentSearchItem =
  | {
      type: 'query';
      value: string;
      timestamp: number;
    }
  | {
      type: 'user';
      id: string;
      username: string;
      display_alias: string;
      avatar_url?: string | null;
      kyc_status?: string;
      timestamp: number;
    };

const RECENT_SEARCHES_KEY = 'aegis_recent_searches_v1';
const MAX_RECENT_SEARCHES = 12;

function loadRecentSearches(): RecentSearchItem[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearches(items: RecentSearchItem[]) {
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage quota errors
  }
}

const NG_LOCATION_OPTIONS = [
  { value: '', label: 'Worldwide' },
  { value: 'New York', label: 'New York, USA' },
  { value: 'London', label: 'London, UK' },
  { value: 'Lagos', label: 'Lagos, Nigeria' },
  { value: 'Abuja', label: 'Abuja, Nigeria' },
  { value: 'Toronto', label: 'Toronto, Canada' },
  { value: 'Dubai', label: 'Dubai, UAE' },
  { value: 'Tokyo', label: 'Tokyo, Japan' },
  { value: 'Paris', label: 'Paris, France' },
  { value: 'Accra', label: 'Accra, Ghana' },
  { value: 'Nairobi', label: 'Nairobi, Kenya' },
];

interface TrendingHashtagItem {
  tag: string;
  count: number;
  views?: number;
  top_location?: string | null;
}

interface TrendingLocationItem {
  location: string;
  count: number;
  views?: number;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function SearchPanel({
  initialQuery = '',
  currentUserId,
  userAvatar = '',
  userAlias = 'Boo',
  refreshKey = 0,
  onOpenSidebar,
  onOpenSettings,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onQuotePost,
  onRequestSubscribe,
  onReportUser,
  onToast,
}: SearchPanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [location, setLocation] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [exploreTab, setExploreTab] = useState<'for-you' | 'trending' | 'nigeria' | 'people'>(() => {
    const saved = sessionStorage.getItem('boo_explore_tab');
    if (saved === 'for-you' || saved === 'trending' || saved === 'nigeria' || saved === 'people') return saved;
    return 'for-you';
  });
  useEffect(() => {
    sessionStorage.setItem('boo_explore_tab', exploreTab);
  }, [exploreTab]);
  const [users, setUsers] = useState<ProfileSummary[]>([]);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [trendingHashtags, setTrendingHashtags] = useState<TrendingHashtagItem[]>([]);
  const [trendingLocations, setTrendingLocations] = useState<TrendingLocationItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [rankedTrendingPosts, setRankedTrendingPosts] = useState<FeedPost[] | null>(null);

  const trendingPosts = useMemo(
    () =>
      [...posts]
        .sort(
          (a, b) =>
            (b.views_count ?? 0) + b.likes_count * 3 - ((a.views_count ?? 0) + a.likes_count * 3)
        )
        .slice(0, 15),
    [posts]
  );

  useEffect(() => {
    let cancelled = false;
    if (posts.length < 5000) {
      setRankedTrendingPosts(null);
      return;
    }
    void booEngine
      .rankFeed(
        posts.map((p) => ({
          id: p.id,
          created_at_ms: p.created_at ? Date.parse(p.created_at) || 0 : 0,
          views_count: p.views_count ?? 0,
          likes_count: p.likes_count ?? 0,
        })),
        { mode: 'trending', limit: 15 }
      )
      .then((indices) => {
        if (cancelled) return;
        const next = indices.map((idx) => posts[idx]).filter(Boolean);
        setRankedTrendingPosts(next.length > 0 ? next : null);
      })
      .catch(() => {
        if (!cancelled) setRankedTrendingPosts(null);
      });
    return () => {
      cancelled = true;
    };
  }, [posts]);

  const displayedTrendingPosts = rankedTrendingPosts ?? trendingPosts;

  // Recent searches & live suggestions state
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>(() => loadRecentSearches());
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionsResponse>({
    users: [],
    hashtags: [],
    locations: [],
  });
  const [marketSuggestions, setMarketSuggestions] = useState<
    { symbol: string; name: string; type: string; exchange?: string; price: number | null; changePct: number | null; sparkline?: number[]; image?: string | null; coinId?: string }[]
  >([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const recordRecentQuery = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const entry: RecentSearchItem = { type: 'query', value: clean, timestamp: Date.now() };
      const next: RecentSearchItem[] = [
        entry,
        ...prev.filter(
          (item) => !(item.type === 'query' && item.value.toLowerCase() === clean.toLowerCase())
        ),
      ].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(next);
      return next;
    });
  };

  const recordRecentUser = (u: {
    id: string;
    username: string;
    display_alias: string;
    avatar_url?: string | null;
    kyc_status?: string;
  }) => {
    setRecentSearches((prev) => {
      const entry: RecentSearchItem = {
        type: 'user',
        id: u.id,
        username: u.username,
        display_alias: u.display_alias,
        avatar_url: u.avatar_url || undefined,
        kyc_status: u.kyc_status,
        timestamp: Date.now(),
      };
      const next: RecentSearchItem[] = [
        entry,
        ...prev.filter((item) => !(item.type === 'user' && item.username === u.username)),
      ].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(next);
      return next;
    });
  };

  const removeRecentItem = (idx: number) => {
    setRecentSearches((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      saveRecentSearches(next);
      return next;
    });
  };

  const clearAllRecent = () => {
    setRecentSearches([]);
    saveRecentSearches([]);
  };

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      recordRecentQuery(initialQuery);
      setIsSearchFocused(false);
    }
  }, [initialQuery]);

  const runSearch = async (overrideQuery?: string) => {
    try {
      const activeQ = (overrideQuery !== undefined ? overrideQuery : query).trim();
      const params = new URLSearchParams();
      if (activeQ) params.set('q', activeQ);
      if (location) params.set('location', location);
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      const res = await apiRequest<{
        users: ProfileSummary[];
        posts: FeedPost[];
        trendingHashtags?: TrendingHashtagItem[];
        trendingLocations?: TrendingLocationItem[];
      }>(`/api/search?${params.toString()}`);
      setUsers(res.users);
      setPosts(res.posts);
      setTrendingHashtags(res.trendingHashtags || []);
      setTrendingLocations(res.trendingLocations || []);
      setHasLoaded(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Search failed.', true);
    }
  };

  const firstLoadRef = useRef(true);
  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      runSearch();
      return;
    }
    const t = window.setTimeout(() => runSearch(), 180);
    return () => window.clearTimeout(t);
  }, [query, location, verifiedOnly]);

  // Fetch live typeahead suggestions while search bar is active
  useEffect(() => {
    if (!isSearchFocused) return;
    let cancelled = false;
    setLoadingSuggestions(true);
    const t = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        const isCashtagQuery = query.trim().startsWith('$');
        const [res, mktRes] = await Promise.all([
          apiRequest<SearchSuggestionsResponse>(`/api/search/suggestions?${params.toString()}`),
          isCashtagQuery
            ? apiRequest<{ items?: typeof marketSuggestions }>(
                `/api/markets/search?q=${encodeURIComponent(query.trim().slice(1))}`
              ).catch(() => ({ items: [] }))
            : Promise.resolve({ items: [] }),
        ]);
        if (!cancelled) {
          setSuggestions({
            users: res.users || [],
            hashtags: res.hashtags || [],
            locations: res.locations || [],
          });
          setMarketSuggestions(mktRes.items || []);
        }
      } catch {
        // Silently ignore transient suggestion errors
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, 110);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query, isSearchFocused]);

  const commitQuerySearch = (nextQuery: string) => {
    const clean = nextQuery.trim();
    setQuery(clean);
    if (clean) recordRecentQuery(clean);
    setIsSearchFocused(false);
    inputRef.current?.blur();
  };

  const handleOpenUserFromSearch = (u: {
    id: string;
    username: string;
    display_alias: string;
    avatar_url?: string | null;
    kyc_status?: string;
  }) => {
    recordRecentUser(u);
    setIsSearchFocused(false);
    onOpenProfile(u.username);
  };

  useEffect(() => {
    if (refreshKey > 0) runSearch();
  }, [refreshKey]);

  const handleToggleFollow = async (userId: string) => {
    const prev = users.find((u) => u.id === userId);
    if (!prev) return;
    const nextFollowing = !prev.is_following;
    setUsers((list) => list.map((u) => (u.id === userId ? { ...u, is_following: nextFollowing } : u)));
    try {
      const res = await apiRequest<{ following: boolean }>(`/api/users/${userId}/follow`, { method: 'POST' });
      setUsers((list) => list.map((u) => (u.id === userId ? { ...u, is_following: res.following } : u)));
    } catch (err) {
      setUsers((list) => list.map((u) => (u.id === userId ? { ...u, is_following: prev.is_following } : u)));
      onToast(err instanceof Error ? err.message : 'Unable to update follow.', true);
    }
  };

  const patchPost = (postId: string, fn: (p: FeedPost) => FeedPost) => {
    setPosts((prev) => prev.map((p) => (p.id === postId || p.original_post_id === postId ? fn(p) : p)));
  };

  const handleLike = async (postId: string) => {
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.liked_by_me;
      return { ...p, liked_by_me: next, likes_count: Math.max(0, (p.likes_count || 0) + (next ? 1 : -1)) };
    };
    patchPost(postId, toggle);
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    } catch {
      patchPost(postId, toggle);
    }
  };

  const handleRepost = async (postId: string) => {
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.reposted_by_me;
      return { ...p, reposted_by_me: next, reposts_count: Math.max(0, (p.reposts_count || 0) + (next ? 1 : -1)) };
    };
    patchPost(postId, toggle);
    try {
      await apiRequest(`/api/posts/${postId}/repost`, { method: 'POST' });
    } catch {
      patchPost(postId, toggle);
    }
  };

  const handleBookmark = async (postId: string) => {
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.bookmarked_by_me;
      nextState = next;
      return { ...p, bookmarked_by_me: next, bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (next ? 1 : -1)) };
    };
    patchPost(postId, toggle);
    onToast(nextState ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    } catch {
      patchPost(postId, toggle);
    }
  };

  const handleHashtagClick = (tag: string) => {
    commitQuerySearch(`#${tag}`);
  };

  const trimmedQuery = query.trim();

  return (
    <div>
      {/* X-style Sticky Search Header */}
      <div
        className="section-pad"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: 'var(--bg-canvas)',
          paddingTop: 'calc(var(--safe-top, 0px) + 8px)',
          paddingBottom: 10,
          borderBottom: '1px solid var(--border-hairline)',
          gap: 10,
        }}
      >
        <div className="row" style={{ gap: 10, width: '100%', alignItems: 'center' }}>
          {onOpenSidebar && !isSearchFocused && (
            <button
              type="button"
              className="header-avatar-btn"
              aria-label="Open menu"
              onClick={onOpenSidebar}
              style={{ flexShrink: 0 }}
            >
              <Avatar name={userAlias} avatarUrl={userAvatar} size={32} />
            </button>
          )}
          <div
            className="row"
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              background: 'var(--bg-subtle)',
              border: `1px solid ${isSearchFocused ? 'var(--ink-primary)' : 'var(--border-hairline)'}`,
              borderRadius: 'var(--radius-pill)',
              padding: '0 10px 0 12px',
              height: 38,
              transition: 'border-color 140ms ease',
            }}
          >
            <Search size={16} color="#868C98" style={{ flexShrink: 0 }} />
            <input
              ref={inputRef}
              id="input-search-query"
              type="text"
              autoComplete="off"
              enterKeyHint="search"
              placeholder="Search Boo"
              value={query}
              onFocus={() => setIsSearchFocused(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!isSearchFocused) setIsSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitQuerySearch(query);
                } else if (e.key === 'Escape') {
                  setIsSearchFocused(false);
                  inputRef.current?.blur();
                }
              }}
              style={{
                flex: 1,
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: 15,
                color: 'var(--ink-primary)',
                minWidth: 0,
              }}
            />
            {query.length > 0 && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setIsSearchFocused(true);
                  inputRef.current?.focus();
                }}
                style={{
                  border: 'none',
                  background: 'var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {isSearchFocused ? (
            <button
              type="button"
              onClick={() => {
                setIsSearchFocused(false);
                inputRef.current?.blur();
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-primary)',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                padding: '6px 4px',
                flexShrink: 0,
              }}
            >
              Cancel
            </button>
          ) : onOpenSettings ? (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Settings"
              onClick={onOpenSettings}
              style={{ width: 34, height: 34, flexShrink: 0, color: 'var(--ink-primary)' }}
            >
              <Settings size={19} />
            </button>
          ) : null}
        </div>

        {/* Filters (shown when actively searching or filtering) */}
        {!isSearchFocused && (trimmedQuery.length > 0 || Boolean(location) || verifiedOnly) && (
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <Dropdown
              id="dd-search-location"
              value={location}
              options={NG_LOCATION_OPTIONS}
              onChange={setLocation}
              compact
              inline
              ariaLabel="Filter by location"
            />
            <button
              id="btn-verified-only"
              type="button"
              className={`btn btn-sm ${verifiedOnly ? 'btn-safe' : 'btn-secondary'}`}
              onClick={() => setVerifiedOnly((v) => !v)}
            >
              <VerifiedBadge size={14} /> Verified
            </button>
          </div>
        )}
      </div>

      {/* X-style Explore Tabs (when not focused and no active search query/filter) */}
      {!isSearchFocused && trimmedQuery.length === 0 && !location && !verifiedOnly && (
        <div className="underline-tabs static-tabs" role="tablist" aria-label="Explore tabs">
          <button
            id="explore-tab-for-you"
            type="button"
            className={`underline-tab ${exploreTab === 'for-you' ? 'active' : ''}`}
            onClick={() => setExploreTab('for-you')}
          >
            For you
          </button>
          <button
            id="explore-tab-trending"
            type="button"
            className={`underline-tab ${exploreTab === 'trending' ? 'active' : ''}`}
            onClick={() => setExploreTab('trending')}
          >
            Trending
          </button>
          <button
            id="explore-tab-nigeria"
            type="button"
            className={`underline-tab ${exploreTab === 'nigeria' ? 'active' : ''}`}
            onClick={() => setExploreTab('nigeria')}
          >
            Worldwide
          </button>
          <button
            id="explore-tab-people"
            type="button"
            className={`underline-tab ${exploreTab === 'people' ? 'active' : ''}`}
            onClick={() => setExploreTab('people')}
          >
            People
          </button>
        </div>
      )}

      {/* Focused View: Recent Searches & Live Suggestions */}
      {isSearchFocused ? (
        <div className="stack" style={{ gap: 0 }}>
          {trimmedQuery.length === 0 ? (
            <>
              {/* Recent Searches */}
              {recentSearches.length > 0 && (
                <div>
                  <div
                    className="row-between"
                    style={{
                      padding: '12px 16px 8px',
                      borderBottom: '1px solid var(--border-hairline)',
                    }}
                  >
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                      Recent
                    </span>
                    <button
                      type="button"
                      onClick={clearAllRecent}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--safe-green)',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Clear all
                    </button>
                  </div>
                  {recentSearches.map((item, idx) =>
                    item.type === 'user' ? (
                      <div
                        key={`recent-user-${item.username}-${idx}`}
                        className="list-row clickable"
                        onClick={() => handleOpenUserFromSearch(item)}
                      >
                        <div className="row-between" style={{ gap: 10 }}>
                          <div className="row" style={{ gap: 11, minWidth: 0, flex: 1 }}>
                            <Avatar name={item.display_alias} avatarUrl={item.avatar_url || undefined} size={38} />
                            <div style={{ minWidth: 0 }}>
                              <div className="row" style={{ gap: 4 }}>
                                <strong
                                  style={{
                                    fontSize: 14,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {item.display_alias}
                                </strong>
                                {item.kyc_status === 'VERIFIED' && (
                                  <VerifiedBadge size={14} />
                                )}
                              </div>
                              <div className="muted" style={{ fontSize: 12.5 }}>
                                @{item.username}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${item.display_alias} from recent searches`}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentItem(idx);
                            }}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--ink-tertiary)',
                              padding: 6,
                              cursor: 'pointer',
                              display: 'inline-flex',
                            }}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        key={`recent-query-${item.value}-${idx}`}
                        className="list-row clickable"
                        onClick={() => commitQuerySearch(item.value)}
                      >
                        <div className="row-between" style={{ gap: 10 }}>
                          <div className="row" style={{ gap: 12, minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: '50%',
                                background: 'var(--bg-subtle)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--ink-secondary)',
                                flexShrink: 0,
                              }}
                            >
                              {item.value.startsWith('#') ? <Hash size={15} /> : <Clock size={15} />}
                            </div>
                            <span
                              style={{
                                fontSize: 14.5,
                                color: 'var(--ink-primary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.value}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${item.value} from recent searches`}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentItem(idx);
                            }}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--ink-tertiary)',
                              padding: 6,
                              cursor: 'pointer',
                              display: 'inline-flex',
                            }}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Trending Hashtags Suggestions */}
              {suggestions.hashtags.length > 0 && (
                <div>
                  <div className="list-section-label">Trending topics</div>
                  {suggestions.hashtags.map((h) => (
                    <div
                      key={`sug-trend-${h.tag}`}
                      className="list-row clickable"
                      onClick={() => commitQuerySearch(`#${h.tag}`)}
                    >
                      <div className="row-between" style={{ gap: 10 }}>
                        <div className="row" style={{ gap: 12, minWidth: 0 }}>
                          <div
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: '50%',
                              background: 'var(--bg-subtle)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--safe-green)',
                              flexShrink: 0,
                            }}
                          >
                            <TrendingUp size={15} />
                          </div>
                          <div>
                            <div style={{ fontSize: 14.5, fontWeight: 600 }}>#{h.tag}</div>
                            <div className="muted" style={{ fontSize: 12 }}>
                              {h.count} {h.count === 1 ? 'post' : 'posts'}
                            </div>
                          </div>
                        </div>
                        <ArrowUpLeft size={15} color="#868C98" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Suggested Accounts */}
              {suggestions.users.length > 0 && (
                <div>
                  <div className="list-section-label">Suggested accounts</div>
                  {suggestions.users.map((u) => (
                    <div
                      key={`sug-empty-user-${u.id}`}
                      className="list-row clickable"
                      onClick={() => handleOpenUserFromSearch(u)}
                    >
                      <div className="row" style={{ gap: 11, minWidth: 0 }}>
                        <Avatar name={u.display_alias} avatarUrl={u.avatar_url || undefined} size={38} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="row" style={{ gap: 4 }}>
                            <strong
                              style={{
                                fontSize: 14,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {u.display_alias}
                            </strong>
                            {u.kyc_status === 'VERIFIED' && (
                              <><VerifiedBadge size={14} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={14} />}</>
                            )}
                          </div>
                          <div className="muted" style={{ fontSize: 12.5 }}>
                            @{u.username}
                            {u.precise_location || u.city ? ` · ${u.precise_location || u.city}` : ''}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {recentSearches.length === 0 &&
                suggestions.hashtags.length === 0 &&
                suggestions.users.length === 0 &&
                !loadingSuggestions && (
                  <div className="section-pad muted" style={{ fontSize: 13.5, textAlign: 'center' }}>
                    Try searching for people, #hashtags, or locations worldwide.
                  </div>
                )}
            </>
          ) : (
            <>
              {/* Direct "Search for ..." row */}
              <div
                className="list-row clickable"
                onClick={() => commitQuerySearch(trimmedQuery)}
              >
                <div className="row-between" style={{ gap: 10 }}>
                  <div className="row" style={{ gap: 12, minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        background: 'var(--bg-subtle)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--ink-primary)',
                        flexShrink: 0,
                      }}
                    >
                      <Search size={15} />
                    </div>
                    <span
                      style={{
                        fontSize: 14.5,
                        color: 'var(--ink-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Search for <strong>“{trimmedQuery}”</strong>
                    </span>
                  </div>
                  <ArrowUpLeft size={15} color="#868C98" />
                </div>
              </div>

              {/* Matching Stocks & Crypto Cashtags */}
              {marketSuggestions.length > 0 && (
                <div>
                  <div className="list-section-label">Stocks &amp; Crypto</div>
                  {marketSuggestions.map((m, idx) => {
                    const up = (m.changePct ?? 0) >= 0;
                    return (
                      <div
                        key={`sug-mkt-${m.type}-${m.symbol}-${idx}`}
                        className="list-row clickable"
                        onClick={() => commitQuerySearch(`$${m.symbol}`)}
                      >
                        <div className="row-between" style={{ gap: 10 }}>
                          <div className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                            {m.image ? (
                              <img src={m.image} alt={m.symbol} style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                            ) : (
                              <div
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: '50%',
                                  background: 'var(--bg-subtle)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#10B981',
                                  flexShrink: 0,
                                }}
                              >
                                <TrendingUp size={15} />
                              </div>
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink-primary)' }}>{m.name}</div>
                              <div className="muted" style={{ fontSize: 12 }}>
                                ${m.symbol} · {(m.exchange || m.type).toUpperCase()}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                            {m.sparkline && m.sparkline.length >= 2 && (
                              <MarketSparkline values={m.sparkline} positive={up} width={44} height={18} />
                            )}
                            <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                                {m.price != null ? `$${formatMarketPrice(m.price)}` : '—'}
                              </div>
                              {m.changePct != null && (
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: up ? '#10B981' : '#EF4444' }}>
                                  {up ? '+' : ''}
                                  {m.changePct.toFixed(2)}%
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Matching Hashtag Suggestions */}
              {suggestions.hashtags.map((h) => (
                <div
                  key={`sug-tag-${h.tag}`}
                  className="list-row clickable"
                  onClick={() => commitQuerySearch(`#${h.tag}`)}
                >
                  <div className="row-between" style={{ gap: 10 }}>
                    <div className="row" style={{ gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background: 'var(--bg-subtle)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--safe-green)',
                          flexShrink: 0,
                        }}
                      >
                        <Hash size={15} />
                      </div>
                      <div>
                        <div style={{ fontSize: 14.5, fontWeight: 600 }}>#{h.tag}</div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {h.count} {h.count === 1 ? 'post' : 'posts'}
                        </div>
                      </div>
                    </div>
                    <ArrowUpLeft size={15} color="#868C98" />
                  </div>
                </div>
              ))}

              {/* Matching Location Suggestions */}
              {suggestions.locations.map((loc) => (
                <div
                  key={`sug-loc-${loc}`}
                  className="list-row clickable"
                  onClick={() => commitQuerySearch(loc)}
                >
                  <div className="row-between" style={{ gap: 10 }}>
                    <div className="row" style={{ gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background: 'var(--bg-subtle)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--ink-secondary)',
                          flexShrink: 0,
                        }}
                      >
                        <MapPin size={15} />
                      </div>
                      <span style={{ fontSize: 14.5 }}>{loc}</span>
                    </div>
                    <ArrowUpLeft size={15} color="#868C98" />
                  </div>
                </div>
              ))}

              {/* Matching People Suggestions */}
              {suggestions.users.length > 0 && (
                <div>
                  <div className="list-section-label">People</div>
                  {suggestions.users.map((u) => (
                    <div
                      key={`sug-user-${u.id}`}
                      className="list-row clickable"
                      onClick={() => handleOpenUserFromSearch(u)}
                    >
                      <div className="row" style={{ gap: 11, minWidth: 0 }}>
                        <Avatar name={u.display_alias} avatarUrl={u.avatar_url || undefined} size={38} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="row" style={{ gap: 4 }}>
                            <strong
                              style={{
                                fontSize: 14,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {u.display_alias}
                            </strong>
                            {u.kyc_status === 'VERIFIED' && (
                              <><VerifiedBadge size={14} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={14} />}</>
                            )}
                          </div>
                          <div className="muted" style={{ fontSize: 12.5 }}>
                            @{u.username}
                            {u.precise_location || u.city ? ` · ${u.precise_location || u.city}` : ''}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {loadingSuggestions &&
                suggestions.users.length === 0 &&
                suggestions.hashtags.length === 0 &&
                suggestions.locations.length === 0 && (
                  <div className="section-pad muted" style={{ fontSize: 13 }}>
                    Looking up suggestions…
                  </div>
                )}
            </>
          )}
        </div>
      ) : trimmedQuery.length === 0 && !location && !verifiedOnly ? (
        <>
          {/* EXPLORE: FOR YOU */}
          {exploreTab === 'for-you' && (
            <>
              {trendingHashtags.length > 0 && (
                <div>
                  <div className="list-section-label">Trends for you</div>
                  {trendingHashtags.slice(0, 5).map((h, idx) => (
                    <div
                      key={`fy-trend-${h.tag}`}
                      className="list-row clickable"
                      onClick={() => handleHashtagClick(h.tag)}
                    >
                      <div className="row-between" style={{ gap: 10, alignItems: 'flex-start' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {idx + 1} · {h.top_location ? `Trending in ${h.top_location.split(',')[0]}` : 'Trending worldwide'}
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2, color: 'var(--ink-primary)' }}>
                            #{h.tag}
                          </div>
                          <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                            {formatCompactCount(h.count)} {h.count === 1 ? 'post' : 'posts'}
                            {h.views ? ` · ${formatCompactCount(h.views)} views` : ''}
                          </div>
                        </div>
                        <TrendingUp size={15} color="var(--ink-muted)" style={{ marginTop: 4, flexShrink: 0 }} />
                      </div>
                    </div>
                  ))}
                  {trendingHashtags.length > 5 && (
                    <div
                      className="list-row clickable"
                      style={{ color: 'var(--safe-emerald)', fontSize: 13.5, fontWeight: 600 }}
                      onClick={() => setExploreTab('trending')}
                    >
                      Show more trends
                    </div>
                  )}
                </div>
              )}

              {users.filter((u) => u.id !== currentUserId && u.role !== 'client' && !u.is_following).length > 0 && (
                <div>
                  <div className="row-between" style={{ padding: '12px 16px 8px' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ink-muted)' }}>
                      Who to follow
                    </span>
                    <button
                      type="button"
                      className="link-inline"
                      style={{ fontSize: 12.5, fontWeight: 600 }}
                      onClick={() => setExploreTab('people')}
                    >
                      See all
                    </button>
                  </div>
                  {users.filter((u) => u.id !== currentUserId && u.role !== 'client' && !u.is_following).slice(0, 3).map((u) => (
                    <div
                      key={`fy-user-${u.id}`}
                      className="list-row clickable"
                      onClick={() => handleOpenUserFromSearch(u)}
                    >
                      <div className="row-between" style={{ gap: 10 }}>
                        <div className="row" style={{ gap: 11, minWidth: 0, flex: 1 }}>
                          <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={42} />
                          <div style={{ minWidth: 0 }}>
                            <div className="row" style={{ gap: 5 }}>
                              <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {u.display_alias}
                              </strong>
                              {u.kyc_status === 'VERIFIED' && <><VerifiedBadge size={15} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={15} />}</>}
                            </div>
                            <div className="muted" style={{ fontSize: 12.5 }}>
                              @{u.username} · {formatCompactCount(u.followers_count ?? 0)} {(u.followers_count ?? 0) === 1 ? 'follower' : 'followers'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-sm ${u.is_following ? 'btn-secondary' : 'btn-primary'}`}
                          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFollow(u.id);
                          }}
                        >
                          {u.is_following ? 'Following' : u.follows_me ? 'Follow back' : 'Follow'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="list-section-label">Popular posts</div>
              {posts.length === 0 && hasLoaded ? (
                <div className="section-pad muted" style={{ fontSize: 13.5 }}>No posts yet.</div>
              ) : (
                posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    onOpenProfile={onOpenProfile}
                    onOpenPost={onOpenPost}
                    onSharePost={onSharePost}
                    onClickHashtag={handleHashtagClick}
                    onLike={handleLike}
                    onRepost={handleRepost}
                    onBookmark={handleBookmark}
                  />
                ))
              )}
            </>
          )}

          {/* EXPLORE: TRENDING */}
          {!hasLoaded && (
            <div aria-busy="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={`sk-${i}`} className="list-row" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ width: '45%', height: 12, borderRadius: 6, background: 'var(--bg-subtle)', marginBottom: 8 }} />
                    <div style={{ width: '80%', height: 10, borderRadius: 6, background: 'var(--bg-subtle)' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {exploreTab === 'trending' && (
            <div>
              <div className="list-section-label">Worldwide trends</div>
              {trendingHashtags.length === 0 && hasLoaded ? (
                <div className="section-pad muted" style={{ fontSize: 13.5 }}>
                  No trending hashtags yet — include #hashtags in posts to start a trend.
                </div>
              ) : (
                trendingHashtags.map((h, idx) => (
                  <div
                    key={`trend-${h.tag}`}
                    className="list-row clickable"
                    onClick={() => handleHashtagClick(h.tag)}
                  >
                    <div className="row-between" style={{ gap: 10, alignItems: 'flex-start' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {idx + 1} · {h.top_location ? `Trending in ${h.top_location.split(',')[0]}` : 'Trending worldwide'}
                        </div>
                        <div style={{ fontSize: 15.5, fontWeight: 700, marginTop: 2, color: 'var(--ink-primary)' }}>
                          #{h.tag}
                        </div>
                        <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                          {formatCompactCount(h.count)} {h.count === 1 ? 'post' : 'posts'}
                          {h.views ? ` · ${formatCompactCount(h.views)} views` : ''}
                        </div>
                      </div>
                      <TrendingUp size={16} color="var(--safe-emerald)" style={{ marginTop: 4, flexShrink: 0 }} />
                    </div>
                  </div>
                ))
              )}

              {posts.length > 0 && (
                <>
                  <div className="list-section-label">Trending posts</div>
                  {displayedTrendingPosts.map((post) => (
                      <PostCard
                        key={`trend-post-${post.id}`}
                        post={post}
                        onOpenProfile={onOpenProfile}
                        onOpenPost={onOpenPost}
                        onSharePost={onSharePost}
                        onClickHashtag={handleHashtagClick}
                        onLike={handleLike}
                        onRepost={handleRepost}
                        onBookmark={handleBookmark}
                      />
                    ))}
                </>
              )}

              {trendingLocations.length > 0 && (
                <>
                  <div className="list-section-label">Trending places</div>
                  {trendingLocations.map((loc, idx) => (
                    <div
                      key={`trend-loc-${loc.location}`}
                      className="list-row clickable"
                      onClick={() => commitQuerySearch(loc.location)}
                    >
                      <div className="row-between" style={{ gap: 10, alignItems: 'flex-start' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {idx + 1} · Location · Worldwide
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2, color: 'var(--ink-primary)' }}>
                            {loc.location}
                          </div>
                          <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                            {formatCompactCount(loc.count)} {loc.count === 1 ? 'post' : 'posts'}
                            {loc.views ? ` · ${formatCompactCount(loc.views)} views` : ''}
                          </div>
                        </div>
                        <MapPin size={15} color="var(--ink-muted)" style={{ marginTop: 4, flexShrink: 0 }} />
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* EXPLORE: NIGERIA */}
          {exploreTab === 'nigeria' && (
            <div>
              <div
                className="section-pad"
                style={{
                  borderBottom: '1px solid var(--border-hairline)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'nowrap',
                }}
              >
                <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                  <Dropdown
                    id="dd-explore-location"
                    value={location}
                    options={NG_LOCATION_OPTIONS}
                    onChange={setLocation}
                    compact
                    inline
                    ariaLabel="Filter by location"
                  />
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${verifiedOnly ? 'btn-safe' : 'btn-secondary'}`}
                  style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                  onClick={() => setVerifiedOnly((v) => !v)}
                >
                  <VerifiedBadge size={14} /> Verified
                </button>
              </div>

              {trendingLocations.length > 0 && (
                <>
                  <div className="list-section-label">Active areas</div>
                  {trendingLocations.map((loc) => (
                    <div
                      key={`ng-loc-${loc.location}`}
                      className="list-row clickable"
                      onClick={() => commitQuerySearch(loc.location)}
                    >
                      <div className="row-between" style={{ gap: 10 }}>
                        <div className="row" style={{ gap: 10, minWidth: 0 }}>
                          <MapPin size={16} color="var(--safe-emerald)" style={{ flexShrink: 0 }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 14.5, fontWeight: 600 }}>{loc.location}</div>
                            <div className="muted" style={{ fontSize: 12 }}>
                              {formatCompactCount(loc.count)} {loc.count === 1 ? 'post' : 'posts'}
                              {loc.views ? ` · ${formatCompactCount(loc.views)} views` : ''}
                            </div>
                          </div>
                        </div>
                        <ArrowUpLeft size={15} color="#868C98" />
                      </div>
                    </div>
                  ))}
                </>
              )}

              <div className="list-section-label">Latest worldwide</div>
              {posts.map((post) => (
                <PostCard
                  key={`ng-post-${post.id}`}
                  post={post}
                  onOpenProfile={onOpenProfile}
                  onOpenPost={onOpenPost}
                  onSharePost={onSharePost}
                  onClickHashtag={handleHashtagClick}
                  onLike={handleLike}
                  onRepost={handleRepost}
                  onQuotePost={onQuotePost}
                  onBookmark={handleBookmark}
                  currentUserId={currentUserId}
                  onEdit={async (postId, payload) => {
                    try {
                      await apiRequest(`/api/posts/${postId}`, { method: 'PATCH', body: payload });
                      await runSearch();
                      onToast('Post updated.');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to edit post.', true);
                    }
                  }}
                  onDelete={async (postId) => {
                    try {
                      await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
                      await runSearch();
                      onToast('Post deleted.');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to delete post.', true);
                    }
                  }}
                  onReportUser={onReportUser}
                  onRequestSubscribe={onRequestSubscribe}
                />
              ))}
            </div>
          )}

          {/* EXPLORE: PEOPLE */}
          {exploreTab === 'people' && (
            <div>
              <div className="section-pad" style={{ borderBottom: '1px solid var(--border-hairline)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'nowrap' }}>
                <span className="muted" style={{ fontSize: 13 }}>Discover verified members</span>
                <button
                  type="button"
                  className={`btn btn-sm ${verifiedOnly ? 'btn-safe' : 'btn-secondary'}`}
                  onClick={() => setVerifiedOnly((v) => !v)}
                >
                  <VerifiedBadge size={14} /> Verified
                </button>
              </div>
              {users.length === 0 && hasLoaded ? (
                <div className="section-pad muted" style={{ fontSize: 13.5 }}>No accounts found.</div>
              ) : (
                users.map((u) => (
                  <div
                    key={`exp-user-${u.id}`}
                    className="list-row clickable"
                    onClick={() => handleOpenUserFromSearch(u)}
                  >
                    <div className="row-between" style={{ gap: 10 }}>
                      <div className="row" style={{ gap: 11, minWidth: 0, flex: 1 }}>
                        <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={42} />
                        <div style={{ minWidth: 0 }}>
                          <div className="row" style={{ gap: 5 }}>
                            <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.display_alias}
                            </strong>
                            {u.kyc_status === 'VERIFIED' && <><VerifiedBadge size={15} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={15} />}</>}
                          </div>
                          <div className="muted" style={{ fontSize: 12.5 }}>
                            @{u.username} · {formatCompactCount(u.followers_count ?? 0)} {(u.followers_count ?? 0) === 1 ? 'follower' : 'followers'}
                          </div>
                          <div className="row muted" style={{ gap: 4, fontSize: 12, marginTop: 2 }}>
                            <MapPin size={11} style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.precise_location || u.city}
                            </span>
                          </div>
                        </div>
                      </div>
                      {u.id !== currentUserId && (
                        <button
                          type="button"
                          className={`btn btn-sm ${u.is_following ? 'btn-secondary' : 'btn-primary'}`}
                          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFollow(u.id);
                          }}
                        >
                          {u.is_following ? 'Following' : u.follows_me ? 'Follow back' : 'Follow'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Live Market Chart Card for $TICKER searches (X-style) */}
          {/^\$[a-zA-Z]{1,10}$/.test(trimmedQuery) && (
            <CashtagInlineCard
              symbol={trimmedQuery}
              onPostChart={(sym) =>
                window.dispatchEvent(new CustomEvent('boo:compose-chart', { detail: { symbol: sym } }))
              }
            />
          )}

          {/* Active Search Results: Matching People */}
          {!trimmedQuery.startsWith('#') && !trimmedQuery.startsWith('$') && (
            <>
              <div className="list-section-label">People ({users.length})</div>
              {users.length === 0 && hasLoaded ? (
                <div className="section-pad muted" style={{ fontSize: 13.5, borderBottom: '1px solid var(--border-hairline)' }}>
                  No people matched that filter.
                </div>
              ) : (
                users.map((u) => (
                  <div
                    key={u.id}
                    className="list-row clickable"
                    onClick={() => handleOpenUserFromSearch(u)}
                  >
                    <div className="row-between" style={{ gap: 10 }}>
                      <div className="row" style={{ gap: 11, minWidth: 0, flex: 1 }}>
                        <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={42} />
                        <div style={{ minWidth: 0 }}>
                          <div className="row" style={{ gap: 5 }}>
                            <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.display_alias}
                            </strong>
                            {u.kyc_status === 'VERIFIED' && <><VerifiedBadge size={15} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={15} />}</>}
                          </div>
                          <div className="muted" style={{ fontSize: 12.5 }}>
                            @{u.username} · {formatCompactCount(u.followers_count ?? 0)} {(u.followers_count ?? 0) === 1 ? 'follower' : 'followers'}
                          </div>
                          <div className="row muted" style={{ gap: 4, fontSize: 12, marginTop: 2 }}>
                            <MapPin size={11} style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.precise_location || u.city}
                            </span>
                          </div>
                        </div>
                      </div>
                      {u.id !== currentUserId && (
                        <button
                          type="button"
                          className={`btn btn-sm ${u.is_following ? 'btn-secondary' : 'btn-primary'}`}
                          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFollow(u.id);
                          }}
                        >
                          {u.is_following ? 'Following' : u.follows_me ? 'Follow back' : 'Follow'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {/* Active Search Results: Matching Posts */}
          <div className="list-section-label">
            {trimmedQuery.startsWith('#') ? `Posts tagged ${trimmedQuery} (${posts.length})` : `Posts (${posts.length})`}
          </div>
          {posts.length === 0 && hasLoaded ? (
            <div className="section-pad muted" style={{ fontSize: 13.5 }}>No matching posts found.</div>
          ) : (
            posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onOpenProfile={onOpenProfile}
                onOpenPost={onOpenPost}
                onSharePost={onSharePost}
                onClickHashtag={handleHashtagClick}
                onLike={handleLike}
                onRepost={handleRepost}
                onBookmark={handleBookmark}
              />
            ))
          )}
        </>
      )}
    </div>
  );
}

