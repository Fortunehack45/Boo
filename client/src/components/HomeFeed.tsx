import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary, type User } from '../api';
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
  const [feedTab, setFeedTab] = useState<'for_you' | 'subscribers'>(() =>
    sessionStorage.getItem('aegis_home_tab') === 'subscribers' ? 'subscribers' : 'for_you'
  );
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [composeOpen, setComposeOpen] = useState(false);

  useEffect(() => {
    sessionStorage.setItem('aegis_home_tab', feedTab);
  }, [feedTab]);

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

  useEffect(() => {
    if (refreshKey > 0) loadFeed(feedTab, true);
  }, [refreshKey]);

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

  const handleBookmark = async (postId: string) => {
    try {
      const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
      await loadFeed(feedTab, true);
      onToast(res.bookmarked ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update bookmark.', true);
    }
  };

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
