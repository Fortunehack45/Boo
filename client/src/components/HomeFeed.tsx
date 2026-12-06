import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiRequest, getCached, setCached, type FeedPost, type ProfileSummary, type User } from '../api';
import { PostCard } from './PostCard';
import { ProfileComposeModal } from './ProfileComposeModal';
import type { ReportTarget } from './ReportUserModal';
import type { SubscribeTarget } from './SubscribeModal';

interface HomeFeedProps {
  user: User;
  profiles?: ProfileSummary[];
  refreshKey?: number;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onQuotePost?: (post: FeedPost) => void;
  onClickHashtag: (tag: string) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function HomeFeed({
  user,
  refreshKey = 0,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onQuotePost,
  onClickHashtag,
  onRequestSubscribe,
  onReportUser,
  onToast,
}: HomeFeedProps) {
  const [feedTab, setFeedTab] = useState<'for_you' | 'following'>(() => {
    const saved = sessionStorage.getItem('aegis_home_tab');
    return saved === 'following' || saved === 'subscribers' ? 'following' : 'for_you';
  });
  const [posts, setPosts] = useState<FeedPost[]>(() => getCached<FeedPost[]>(`feed:${feedTab}`) || []);
  const [loading, setLoading] = useState(() => !getCached<FeedPost[]>(`feed:${feedTab}`));
  const [composeOpen, setComposeOpen] = useState(false);

  useEffect(() => {
    sessionStorage.setItem('aegis_home_tab', feedTab);
  }, [feedTab]);

  const loadFeed = async (tab = feedTab, silent = false) => {
    const cached = getCached<FeedPost[]>(`feed:${tab}`);
    if (cached && !silent) {
      setPosts(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await apiRequest<{ posts: FeedPost[] }>(`/api/feed?tab=${tab}`);
      setPosts(res.posts);
      setCached(`feed:${tab}`, res.posts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load feed.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed(feedTab, false);
  }, [feedTab]);

  useEffect(() => {
    if (refreshKey > 0) loadFeed(feedTab, true);
  }, [refreshKey]);

  const patchPostInFeed = (postId: string, updater: (p: FeedPost) => FeedPost) => {
    setPosts((prev) =>
      prev.map((item) =>
        item.id === postId || item.original_post?.id === postId ? updater(item) : item
      )
    );
  };

  const handleLike = async (postId: string) => {
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.liked_by_me;
      return { ...p, liked_by_me: next, likes_count: Math.max(0, (p.likes_count || 0) + (next ? 1 : -1)) };
    };
    patchPostInFeed(postId, toggle);
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    } catch (err) {
      patchPostInFeed(postId, toggle);
      onToast(err instanceof Error ? err.message : 'Could not update like.', true);
    }
  };

  const handleRepost = async (postId: string) => {
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.reposted_by_me;
      nextState = next;
      return { ...p, reposted_by_me: next, reposts_count: Math.max(0, (p.reposts_count || 0) + (next ? 1 : -1)) };
    };
    patchPostInFeed(postId, toggle);
    onToast(nextState ? 'Reposted to your profile.' : 'Repost removed.');
    try {
      await apiRequest<{ reposted: boolean }>(`/api/posts/${postId}/repost`, { method: 'POST' });
    } catch (err) {
      patchPostInFeed(postId, toggle);
      onToast(err instanceof Error ? err.message : 'Could not repost.', true);
    }
  };

  const handleBookmark = async (postId: string) => {
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.bookmarked_by_me;
      nextState = next;
      return { ...p, bookmarked_by_me: next, bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (next ? 1 : -1)) };
    };
    patchPostInFeed(postId, toggle);
    onToast(nextState ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    } catch (err) {
      patchPostInFeed(postId, toggle);
      onToast(err instanceof Error ? err.message : 'Could not update bookmark.', true);
    }
  };

  return (
    <div>
      {/* Native Underline Tabs: For You | Following */}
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
          id="tab-following"
          type="button"
          role="tab"
          aria-selected={feedTab === 'following'}
          className={`underline-tab ${feedTab === 'following' ? 'active' : ''}`}
          onClick={() => setFeedTab('following')}
        >
          Following
        </button>
      </div>

      {/* Feed List */}
      {loading && posts.length === 0 ? (
        <div aria-busy="true" aria-label="Loading feed">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              style={{
                display: 'flex',
                gap: 12,
                padding: '14px 16px',
                borderBottom: '1px solid var(--border-hairline)',
              }}
            >
              <div className="boo-skeleton" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <div className="boo-skeleton" style={{ width: 92, height: 14, borderRadius: 6 }} />
                    <div className="boo-skeleton" style={{ width: 64, height: 13, borderRadius: 6 }} />
                  </div>
                  <div className="boo-skeleton" style={{ width: 26, height: 12, borderRadius: 6 }} />
                </div>
                <div className="boo-skeleton" style={{ width: '94%', height: 13, borderRadius: 6, marginBottom: 6 }} />
                <div className="boo-skeleton" style={{ width: idx === 1 ? '82%' : '66%', height: 13, borderRadius: 6, marginBottom: 10 }} />
                {idx !== 1 && (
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
      ) : posts.length === 0 ? (
        <div className="section-pad" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ fontWeight: 600 }}>No posts yet</div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
            {feedTab === 'following'
              ? 'Follow people in Search to see their posts here.'
              : 'Share the first post with the community.'}
          </p>
        </div>
      ) : (
        posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            currentUserId={user.id}
            onOpenProfile={onOpenProfile}
            onOpenPost={onOpenPost}
            onSharePost={onSharePost}
            onClickHashtag={onClickHashtag}
            onLike={handleLike}
            onRepost={handleRepost}
            onQuotePost={onQuotePost}
            onBookmark={handleBookmark}
            onEdit={async (postId, payload) => {
              try {
                await apiRequest(`/api/posts/${postId}`, { method: 'PATCH', body: payload });
                await loadFeed(feedTab, true);
                onToast('Post updated.');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to edit post.', true);
              }
            }}
            onDelete={async (postId) => {
              try {
                await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
                await loadFeed(feedTab, true);
                onToast('Post deleted.');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to delete post.', true);
              }
            }}
            onReportUser={onReportUser}
            onRequestSubscribe={onRequestSubscribe}
          />
        ))
      )}

      {/* Floating + New Post FAB matching Profile page */}
      {!composeOpen && (
        <button
          id="btn-home-new-post"
          type="button"
          aria-label="Create new post"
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

      <ProfileComposeModal
        user={user}
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        onPublished={async () => {
          await loadFeed(feedTab, true);
        }}
        onToast={onToast}
      />
    </div>
  );
}
