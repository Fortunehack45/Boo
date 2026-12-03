import { useEffect, useState } from 'react';
import { MapPin, Search, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary } from '../api';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';
import { PostCard } from './PostCard';

interface SearchPanelProps {
  onOpenProfile: (usernameOrId: string) => void;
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

export function SearchPanel({ onOpenProfile, onToast }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [users, setUsers] = useState<ProfileSummary[]>([]);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);

  const runSearch = async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (location) params.set('location', location);
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      const res = await apiRequest<{ users: ProfileSummary[]; posts: FeedPost[] }>(`/api/search?${params.toString()}`);
      setUsers(res.users);
      setPosts(res.posts);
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
            placeholder="Search @username, name, location, or posts…"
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
            <ShieldCheck size={13} /> Verified 18+ Only
          </button>
        </div>
      </div>

      {/* Matching Accounts */}
      <div>
        <div className="section-heading" style={{ padding: '14px 16px 4px', margin: 0 }}>
          Accounts ({users.length})
        </div>
        {!hasLoaded ? (
          <div className="section-pad muted">Searching…</div>
        ) : users.length === 0 ? (
          <div className="section-pad muted" style={{ fontSize: 13.5 }}>No matching profiles found.</div>
        ) : (
          users.map((u) => (
            <div key={u.id} className="list-row">
              <div className="row-between" style={{ alignItems: 'flex-start', gap: 10 }}>
                <div className="row" style={{ gap: 11, alignItems: 'flex-start', minWidth: 0, overflow: 'hidden' }}>
                  <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={42} onClick={() => onOpenProfile(u.username)} />
                  <div style={{ minWidth: 0, overflow: 'hidden' }}>
                    <div className="row" style={{ gap: 5 }}>
                      <button
                        type="button"
                        className="author-name-btn"
                        style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        onClick={() => onOpenProfile(u.username)}
                      >
                        {u.display_alias}
                      </button>
                      {u.kyc_status === 'VERIFIED' && <ShieldCheck size={14} color="#0B7A5C" style={{ flexShrink: 0 }} />}
                    </div>
                    <div className="muted" style={{ fontSize: 12.5 }}>@{u.username}</div>
                    <div className="row muted" style={{ gap: 4, fontSize: 12, marginTop: 3 }}>
                      <MapPin size={11} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {u.precise_location || u.city}
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      <strong>{u.subscribers_count ?? 0}</strong> subscribers · {u.username_change_count} username {u.username_change_count === 1 ? 'change' : 'changes'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  style={{ flexShrink: 0 }}
                  className={`btn btn-sm ${u.is_subscribed ? 'btn-secondary' : 'btn-primary'}`}
                  onClick={() => handleToggleSubscribe(u.id)}
                >
                  {u.is_subscribed ? <><UserCheck size={13} /> Subscribed</> : <><UserPlus size={13} /> Subscribe</>}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Matching Posts */}
      {posts.length > 0 && (
        <div>
          <div className="section-heading" style={{ padding: '16px 16px 4px', margin: 0 }}>
            Posts ({posts.length})
          </div>
          {posts.map((p) => (
            <PostCard key={p.id} post={p} onOpenProfile={onOpenProfile} onLike={handleLike} onRepost={handleRepost} />
          ))}
        </div>
      )}
    </div>
  );
}
