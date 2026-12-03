import { useEffect, useState } from 'react';
import { Bookmark, Lock } from 'lucide-react';
import { apiRequest, type FeedPost } from '../api';
import { PostCard } from './PostCard';

interface BookmarksPanelProps {
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag: (tag: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function BookmarksPanel({
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onClickHashtag,
  onToast,
}: BookmarksPanelProps) {
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBookmarks = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ posts: FeedPost[] }>('/api/bookmarks');
      setPosts(res.posts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load saved posts.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBookmarks(false);
  }, []);

  const handleLike = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    await loadBookmarks(true);
  };

  const handleRepost = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/repost`, { method: 'POST' });
    await loadBookmarks(true);
  };

  const handleBookmark = async (postId: string) => {
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    await loadBookmarks(true);
    onToast(res.bookmarked ? 'Post saved to Bookmarks.' : 'Removed from Bookmarks.');
  };

  return (
    <div>
      <div className="row-between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
        <div>
          <h1 className="page-title">Bookmarks</h1>
          <div className="row muted" style={{ gap: 5, fontSize: 12.5, marginTop: 2 }}>
            <Lock size={12} /> Only visible to you
          </div>
        </div>
        <span className="muted tabular" style={{ fontSize: 12.5 }}>
          {posts.length} saved
        </span>
      </div>

      {loading && posts.length === 0 ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          Loading saved posts…
        </div>
      ) : posts.length === 0 ? (
        <div className="section-pad" style={{ textAlign: 'center', padding: 42 }}>
          <Bookmark size={28} color="var(--ink-muted)" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 600 }}>No saved posts yet</div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
            Tap the bookmark icon on any post to save it privately here.
          </p>
        </div>
      ) : (
        posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onOpenProfile={onOpenProfile}
            onOpenPost={onOpenPost}
            onSharePost={onSharePost}
            onClickHashtag={onClickHashtag}
            onLike={handleLike}
            onRepost={handleRepost}
            onBookmark={handleBookmark}
          />
        ))
      )}
    </div>
  );
}
