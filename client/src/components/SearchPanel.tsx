import { useEffect, useState } from 'react';
import { MapPin, Search, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary } from '../api';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

interface SearchPanelProps {
  onOpenProfile: (usernameOrId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const NG_LOCATIONS = ['', 'Lagos', 'Victoria Island', 'Lekki', 'Ikoyi', 'Abuja', 'Wuse II', 'Port Harcourt'];

export function SearchPanel({ onOpenProfile, onToast }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [users, setUsers] = useState<ProfileSummary[]>([]);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(false);

  const runSearch = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (location) params.set('location', location);
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      const res = await apiRequest<{ users: ProfileSummary[]; posts: FeedPost[] }>(`/api/search?${params.toString()}`);
      setUsers(res.users);
      setPosts(res.posts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Search failed.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(runSearch, 200);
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
    <div className="form-stack" style={{ gap: 14 }}>
      <div>
        <h1 className="page-title">Search Nigeria</h1>
        <p className="muted" style={{ margin: '2px 0 0', fontSize: 13.5 }}>
          Find verified profiles by name, @username, or precise Nigerian location.
        </p>
      </div>

      <div className="card form-stack" style={{ padding: 13, gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <Search size={17} color="#7C828F" />
          <input
            id="input-search-query"
            className="input"
            placeholder="Search @username, name, bio, or posts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ border: 'none', padding: '4px 0', boxShadow: 'none' }}
          />
        </div>
        <div className="row-between" style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 10, flexWrap: 'wrap' }}>
          <select
            id="select-search-location"
            className="select"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            style={{ width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
          >
            {NG_LOCATIONS.map((loc) => (
              <option key={loc || 'all'} value={loc}>
                {loc ? loc : 'All Nigeria Locations'}
              </option>
            ))}
          </select>
          <label className="row" style={{ gap: 6, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
            <input
              id="check-verified-only"
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => setVerifiedOnly(e.target.checked)}
            />
            Verified 18+ Only
          </label>
        </div>
      </div>

      <div>
        <div className="section-heading">Accounts ({users.length})</div>
        {loading && users.length === 0 ? (
          <div className="card-subtle muted">Searching…</div>
        ) : users.length === 0 ? (
          <div className="card-subtle muted" style={{ fontSize: 13 }}>No matching profiles found.</div>
        ) : (
          <div className="form-stack" style={{ gap: 8 }}>
            {users.map((u) => (
              <div key={u.id} className="card" style={{ padding: 12 }}>
                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <div className="row" style={{ gap: 10, alignItems: 'flex-start', minWidth: 0 }}>
                    <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={42} onClick={() => onOpenProfile(u.username)} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <button type="button" className="author-name-btn" onClick={() => onOpenProfile(u.username)}>
                          {u.display_alias}
                        </button>
                        {u.kyc_status === 'VERIFIED' && <ShieldCheck size={14} color="#0F6E52" />}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>@{u.username}</div>
                      <div className="row muted" style={{ gap: 4, fontSize: 12, marginTop: 3 }}>
                        <MapPin size={11} /> {u.precise_location || u.city}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                        <strong>{u.subscribers_count ?? 0}</strong> subscribers · Username changed {u.username_change_count}×
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${u.is_subscribed ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={() => handleToggleSubscribe(u.id)}
                  >
                    {u.is_subscribed ? <><UserCheck size={13} /> Subscribed</> : <><UserPlus size={13} /> Subscribe</>}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {posts.length > 0 && (
        <div>
          <div className="section-heading">Matching Posts ({posts.length})</div>
          <div className="form-stack" style={{ gap: 10 }}>
            {posts.map((p) => (
              <PostCard key={p.id} post={p} onOpenProfile={onOpenProfile} onLike={handleLike} onRepost={handleRepost} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
