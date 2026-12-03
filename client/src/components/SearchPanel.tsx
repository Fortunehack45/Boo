import { useEffect, useState } from 'react';
import { Hash, MapPin, Search, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary } from '../api';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';
import { PostCard } from './PostCard';

interface SearchPanelProps {
  initialQuery?: string;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const NG_LOCATION_OPTIONS = [
  { value: '', label: 'All Nigeria' },
  { value: 'Lagos', label: 'Lagos State' },
  { value: 'Victoria Island', label: 'Victoria Island, Lagos' },
  { value: 'Lekki', label: 'Lekki, Lagos' },
  { value: 'Ikoyi', label: 'Ikoyi, Lagos' },
  { value: 'Abuja', label: 'Abuja FCT' },
  { value: 'Wuse II', label: 'Wuse II, Abuja' },
  { value: 'Port Harcourt', label: 'Port Harcourt, Rivers' },
];

export function SearchPanel({
  initialQuery = '',
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onToast,
}: SearchPanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [location, setLocation] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [users, setUsers] = useState<ProfileSummary[]>([]);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [trendingHashtags, setTrendingHashtags] = useState<{ tag: string; count: number }[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const runSearch = async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (location) params.set('location', location);
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      const res = await apiRequest<{
        users: ProfileSummary[];
        posts: FeedPost[];
        trendingHashtags?: { tag: string; count: number }[];
      }>(`/api/search?${params.toString()}`);
      setUsers(res.users);
      setPosts(res.posts);
      setTrendingHashtags(res.trendingHashtags || []);
      setHasLoaded(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Search failed.', true);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(runSearch, 180);
    return () => window.clearTimeout(t);
  }, [query, location, verifiedOnly]);

  const handleToggleSubscribe = async (userId: string) => {
    try {
      await apiRequest(`/api/users/${userId}/subscribe`, { method: 'POST' });
      await runSearch();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update subscription.', true);
    }
  };

  const handleLike = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    await runSearch();
  };

  const handleRepost = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/repost`, { method: 'POST' });
    await runSearch();
  };

  const handleBookmark = async (postId: string) => {
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    await runSearch();
    onToast(res.bookmarked ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
  };

  const handleHashtagClick = (tag: string) => {
    setQuery(`#${tag}`);
  };

  return (
    <div>
      {/* Sticky Search Header */}
      <div className="section-pad" style={{ borderBottom: '1px solid var(--border-hairline)', gap: 10 }}>
        <div
          className="row"
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            borderRadius: 'var(--radius-pill)',
            padding: '0 14px',
            height: 42,
          }}
        >
          <Search size={16} color="#868C98" style={{ flexShrink: 0 }} />
          <input
            id="input-search-query"
            type="text"
            autoComplete="off"
            placeholder="Search @username, #hashtag, location, or posts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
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

        <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <Dropdown
            id="dd-search-location"
            value={location}
            options={NG_LOCATION_OPTIONS}
            onChange={setLocation}
            compact
            inline
            ariaLabel="Filter by Nigerian location"
          />
          <button
            id="btn-verified-only"
            type="button"
            className={`btn btn-sm ${verifiedOnly ? 'btn-safe' : 'btn-secondary'}`}
            onClick={() => setVerifiedOnly((v) => !v)}
          >
            <ShieldCheck size={14} /> Verified 18+
          </button>
        </div>

        {trendingHashtags.length > 0 && (
          <div className="row-wrap" style={{ gap: 6, marginTop: 2 }}>
            {trendingHashtags.map((h) => (
              <button
                key={h.tag}
                type="button"
                className={`btn btn-sm ${query.toLowerCase() === `#${h.tag}` ? 'btn-safe' : 'btn-secondary'}`}
                style={{ height: 28, fontSize: 12, padding: '0 10px' }}
                onClick={() => handleHashtagClick(h.tag)}
              >
                <Hash size={11} />
                {h.tag} ({h.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Matching People */}
      {!query.trim().startsWith('#') && (
        <>
          <div className="list-section-label">People ({users.length})</div>
          {users.length === 0 && hasLoaded ? (
            <div className="section-pad muted" style={{ fontSize: 13.5, borderBottom: '1px solid var(--border-hairline)' }}>
              No people matched that filter.
            </div>
          ) : (
            users.map((u) => (
              <div key={u.id} className="list-row clickable" onClick={() => onOpenProfile(u.username)}>
                <div className="row-between" style={{ gap: 10 }}>
                  <div className="row" style={{ gap: 11, minWidth: 0, flex: 1 }}>
                    <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={42} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <strong style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.display_alias}
                        </strong>
                        {u.kyc_status === 'VERIFIED' && <ShieldCheck size={14} color="#0E7C5F" style={{ flexShrink: 0 }} />}
                      </div>
                      <div className="muted" style={{ fontSize: 12.5 }}>
                        @{u.username} · {u.subscribers_count} {u.subscribers_count === 1 ? 'subscriber' : 'subscribers'}
                      </div>
                      <div className="row muted" style={{ gap: 4, fontSize: 12, marginTop: 2 }}>
                        <MapPin size={11} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.precise_location || u.city}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${u.is_subscribed ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleSubscribe(u.id);
                    }}
                  >
                    {u.is_subscribed ? <><UserCheck size={13} /> Subscribed</> : <><UserPlus size={13} /> Subscribe</>}
                  </button>
                </div>
              </div>
            ))
          )}
        </>
      )}

      {/* Matching Posts */}
      <div className="list-section-label">
        {query.trim().startsWith('#') ? `Posts tagged ${query.trim()} (${posts.length})` : `Posts (${posts.length})`}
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
    </div>
  );
}
