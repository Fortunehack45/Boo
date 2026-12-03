import { useEffect, useState } from 'react';
import { MapPin, Users } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary, type User } from '../api';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';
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

  const [content, setContent] = useState('');
  const [collabUserId, setCollabUserId] = useState('');
  const locationTag = user.precise_location || user.city;
  const [hideLocation, setHideLocation] = useState(user.show_location_on_posts === 0);
  const [showCollabSelect, setShowCollabSelect] = useState(false);
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    setHideLocation(user.show_location_on_posts === 0);
  }, [user.show_location_on_posts]);

  const loadFeed = async (tab = feedTab, silent = false) => {
    if (!silent) setLoading(true);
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
    loadFeed(feedTab, false);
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
          hideLocation,
        },
      });
      setContent('');
      setCollabUserId('');
      setShowCollabSelect(false);
      await loadFeed(feedTab, true);
      onToast(collabUserId ? 'Collab post published.' : 'Post published.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post.', true);
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (postId: string) => {
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
      await loadFeed(feedTab, true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update like.', true);
    }
  };

  const handleRepost = async (postId: string) => {
    try {
      const res = await apiRequest<{ reposted: boolean }>(`/api/posts/${postId}/repost`, { method: 'POST' });
      await loadFeed(feedTab, true);
      onToast(res.reposted ? 'Reposted to your profile.' : 'Repost removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not repost.', true);
    }
  };

  const collabOptions = [
    { value: '', label: 'Standard Post (No Collaborator)' },
    ...profiles.map((p) => ({
      value: p.id,
      label: p.display_alias,
      sublabel: `@${p.username} · ${p.city}`,
    })),
  ];

  return (
    <div>
      {/* Native Underline Tabs: For You | Subscribers */}
      <div className="underline-tabs" role="tablist" aria-label="Feed filter">
        <button
          id="tab-for-you"
          type="button"
          role="tab"
          aria-selected={feedTab === 'for_you'}
          className={`underline-tab ${feedTab === 'for_you' ? 'active' : ''}`}
          onClick={() => setFeedTab('for_you')}
        >
          For You
        </button>
        <button
          id="tab-subscribers"
          type="button"
          role="tab"
          aria-selected={feedTab === 'subscribers'}
          className={`underline-tab ${feedTab === 'subscribers' ? 'active' : ''}`}
          onClick={() => setFeedTab('subscribers')}
        >
          Subscribers
        </button>
      </div>

      {/* Edge-to-Edge Composer */}
      <form className="composer-box" onSubmit={handlePublish}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
          <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={40} onClick={() => onOpenProfile(user.username)} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <textarea
              id="input-post-content"
              className="composer-textarea"
              rows={2}
              maxLength={500}
              placeholder="What's happening?"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />

            {showCollabSelect && (
              <div style={{ margin: '8px 0 10px' }}>
                <Dropdown
                  id="dd-collab-select"
                  value={collabUserId}
                  options={collabOptions}
                  onChange={setCollabUserId}
                  placeholder="Tag a verified collaborator…"
                />
              </div>
            )}

            <div className="row-between" style={{ marginTop: 8, paddingTop: 10, borderTop: '1px solid var(--border-hairline)' }}>
              <div className="row" style={{ gap: 6, minWidth: 0, overflow: 'hidden' }}>
                <button
                  id="btn-toggle-collab"
                  type="button"
                  className={`btn btn-sm ${showCollabSelect ? 'btn-safe' : 'btn-secondary'}`}
                  onClick={() => setShowCollabSelect((v) => !v)}
                >
                  <Users size={13} /> Collab
                </button>
                <button
                  id="btn-toggle-post-location"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{
                    fontSize: 12,
                    color: hideLocation ? 'var(--ink-muted)' : 'var(--safe-emerald)',
                    maxWidth: 185,
                    overflow: 'hidden',
                  }}
                  title="Toggle showing your detected location on this post"
                  onClick={() => setHideLocation((v) => !v)}
                >
                  <MapPin size={12} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {hideLocation ? 'Location hidden' : locationTag}
                  </span>
                </button>
              </div>
              <button id="btn-publish-post" type="submit" className="btn btn-primary btn-sm" disabled={posting || !content.trim()}>
                {posting ? 'Posting…' : 'Post'}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Feed List */}
      {loading && posts.length === 0 ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          Loading {feedTab === 'for_you' ? 'For You' : 'Subscribers'}…
        </div>
      ) : posts.length === 0 ? (
        <div className="section-pad" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ fontWeight: 600 }}>No posts yet</div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
            {feedTab === 'subscribers'
              ? 'Subscribe to verified members in Search to see their updates here.'
              : 'Share the first post with the community.'}
          </p>
        </div>
      ) : (
        posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onOpenProfile={onOpenProfile}
            onLike={handleLike}
            onRepost={handleRepost}
          />
        ))
      )}
    </div>
  );
}
