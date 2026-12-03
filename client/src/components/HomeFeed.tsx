import { useEffect, useState } from 'react';
import { MapPin, Send, Users } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary, type User } from '../api';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

interface HomeFeedProps {
  user: User;
  profiles: ProfileSummary[];
  onOpenProfile: (usernameOrId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function HomeFeed({ user, profiles, onOpenProfile, onToast }: HomeFeedProps) {
  const [feedTab, setFeedTab] = useState<'for_you' | 'subscribers'>('for_you');
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);

  // Composer state
  const [content, setContent] = useState('');
  const [collabUserId, setCollabUserId] = useState('');
  const locationTag = user.precise_location || user.city;
  const [showCollabSelect, setShowCollabSelect] = useState(false);
  const [posting, setPosting] = useState(false);

  const loadFeed = async (tab = feedTab) => {
    setLoading(true);
    try {
      const res = await apiRequest<{ posts: FeedPost[] }>(`/api/feed?tab=${tab}`);
      setPosts(res.posts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load feed.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed(feedTab);
  }, [feedTab]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setPosting(true);
    try {
      await apiRequest('/api/posts', {
        method: 'POST',
        body: {
          content: content.trim(),
          collabUserId: showCollabSelect && collabUserId ? collabUserId : null,
          locationTag: locationTag.trim(),
        },
      });
      setContent('');
      setCollabUserId('');
      setShowCollabSelect(false);
      await loadFeed(feedTab);
      onToast(collabUserId ? 'Collab post published!' : 'Post published.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post.', true);
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (postId: string) => {
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
      await loadFeed(feedTab);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update like.', true);
    }
  };

  const handleRepost = async (postId: string) => {
    try {
      const res = await apiRequest<{ reposted: boolean }>(`/api/posts/${postId}/repost`, { method: 'POST' });
      await loadFeed(feedTab);
      onToast(res.reposted ? 'Reposted to your profile.' : 'Repost removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not repost.', true);
    }
  };

  return (
    <div className="form-stack" style={{ gap: 14 }}>
      {/* For You / Subscribers Segmented Switch */}
      <div className="seg-tabs" role="tablist" aria-label="Feed filter">
        <button
          id="tab-for-you"
          type="button"
          role="tab"
          aria-selected={feedTab === 'for_you'}
          className={`seg-tab ${feedTab === 'for_you' ? 'active' : ''}`}
          onClick={() => setFeedTab('for_you')}
        >
          For You
        </button>
        <button
          id="tab-subscribers"
          type="button"
          role="tab"
          aria-selected={feedTab === 'subscribers'}
          className={`seg-tab ${feedTab === 'subscribers' ? 'active' : ''}`}
          onClick={() => setFeedTab('subscribers')}
        >
          Subscribers
        </button>
      </div>

      {/* Compose Post / Collab */}
      <form className="card form-stack" onSubmit={handlePublish} style={{ padding: 14, gap: 10 }}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
          <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={38} onClick={() => onOpenProfile(user.username)} />
          <textarea
            id="input-post-content"
            className="textarea"
            rows={2}
            maxLength={500}
            placeholder="Share an update, availability, or safety tip…"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            style={{ border: 'none', padding: '4px 0', resize: 'none', boxShadow: 'none' }}
          />
        </div>

        {showCollabSelect && (
          <div className="field">
            <label htmlFor="select-collab">Tag Verified Collaborator</label>
            <select
              id="select-collab"
              className="select"
              value={collabUserId}
              onChange={(e) => setCollabUserId(e.target.value)}
            >
              <option value="">None (Standard Post)</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_alias} (@{p.username}) · {p.city}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="row-between" style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 10 }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button
              id="btn-toggle-collab"
              type="button"
              className={`btn btn-sm ${showCollabSelect ? 'btn-safe' : 'btn-secondary'}`}
              onClick={() => setShowCollabSelect((v) => !v)}
            >
              <Users size={13} /> Collab
            </button>
            <span className="badge badge-neutral" style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <MapPin size={11} /> {locationTag || user.city}
            </span>
          </div>
          <button id="btn-publish-post" type="submit" className="btn btn-primary btn-sm" disabled={posting || !content.trim()}>
            <Send size={13} /> {posting ? 'Posting…' : 'Post'}
          </button>
        </div>
      </form>

      {/* Feed List */}
      {loading ? (
        <div className="card-subtle muted" style={{ textAlign: 'center', padding: 24 }}>
          Loading {feedTab === 'for_you' ? 'For You' : 'Subscribers'} feed…
        </div>
      ) : posts.length === 0 ? (
        <div className="card-subtle" style={{ textAlign: 'center', padding: 24 }}>
          <div style={{ fontWeight: 600 }}>No posts here yet</div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
            {feedTab === 'subscribers'
              ? 'Subscribe to verified members in Search to see their posts here.'
              : 'Be the first to share an update.'}
          </p>
        </div>
      ) : (
        <div className="form-stack" style={{ gap: 10 }}>
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              onOpenProfile={onOpenProfile}
              onLike={handleLike}
              onRepost={handleRepost}
            />
          ))}
        </div>
      )}
    </div>
  );
}
