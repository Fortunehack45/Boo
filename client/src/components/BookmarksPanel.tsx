import { useEffect, useState } from 'react';
import { BarChart2, Bookmark, CornerDownRight, Heart, Lock } from 'lucide-react';
import { VerifiedBadge, AffiliateBadge } from './VerifiedBadge';
import { apiRequest, formatCompactNumber, formatRelativeTime, type FeedPost, type PostComment } from '../api';
import { Avatar } from './Avatar';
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
  const [subTab, setSubTab] = useState<'posts' | 'replies'>('posts');
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [savedReplies, setSavedReplies] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBookmarks = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ posts: FeedPost[]; comments?: PostComment[] }>('/api/bookmarks');
      setPosts(res.posts);
      setSavedReplies(res.comments || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load saved items.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBookmarks(false);
  }, []);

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
    let nextState = false;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.bookmarked_by_me;
      nextState = next;
      return { ...p, bookmarked_by_me: next, bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (next ? 1 : -1)) };
    };
    patchPost(postId, toggle);
    onToast(nextState ? 'Post saved to Bookmarks.' : 'Removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    } catch {
      patchPost(postId, toggle);
    }
  };

  const handleUnbookmarkReply = async (commentId: string) => {
    await apiRequest(`/api/comments/${commentId}/bookmark`, { method: 'POST' });
    await loadBookmarks(true);
    onToast('Reply removed from Bookmarks.');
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
          {posts.length + savedReplies.length} saved
        </span>
      </div>

      <div className="underline-tabs static-tabs" role="tablist" aria-label="Bookmark tabs">
        <button
          type="button"
          className={`underline-tab ${subTab === 'posts' ? 'active' : ''}`}
          onClick={() => setSubTab('posts')}
        >
          Posts ({posts.length})
        </button>
        <button
          type="button"
          className={`underline-tab ${subTab === 'replies' ? 'active' : ''}`}
          onClick={() => setSubTab('replies')}
        >
          Replies ({savedReplies.length})
        </button>
      </div>

      {loading && posts.length === 0 && savedReplies.length === 0 ? (
        <div aria-busy="true" aria-label="Loading saved items">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} style={{ display: 'flex', gap: 12, padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
              <div className="boo-skeleton" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                  <div className="boo-skeleton" style={{ width: 88, height: 14, borderRadius: 6 }} />
                  <div className="boo-skeleton" style={{ width: 64, height: 13, borderRadius: 6 }} />
                </div>
                <div className="boo-skeleton" style={{ width: '90%', height: 13, borderRadius: 6, marginBottom: 6 }} />
                <div className="boo-skeleton" style={{ width: '64%', height: 13, borderRadius: 6, marginBottom: 10 }} />
                {(idx === 0 || idx === 3) && <div className="boo-skeleton" style={{ width: '100%', height: 160, borderRadius: 14 }} />}
              </div>
            </div>
          ))}
        </div>
      ) : subTab === 'posts' ? (
        posts.length === 0 ? (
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
        )
      ) : savedReplies.length === 0 ? (
        <div className="section-pad" style={{ textAlign: 'center', padding: 42 }}>
          <Bookmark size={28} color="var(--ink-muted)" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 600 }}>No saved replies yet</div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
            Tap the bookmark icon on any comment or reply to save it privately here.
          </p>
        </div>
      ) : (
        savedReplies.map((c) => (
          <article
            key={c.id}
            className="feed-item"
            style={{ cursor: 'pointer' }}
            onClick={() => onOpenPost(c.post_id)}
          >
            <div className="row" style={{ alignItems: 'flex-start', gap: 11 }}>
              <Avatar
                name={c.author_alias}
                avatarUrl={c.author_avatar}
                size={38}
                onClick={() => onOpenProfile(c.author_username)}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row-between" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 5, minWidth: 0 }}>
                    <strong style={{ fontSize: 14 }}>{c.author_alias}</strong>
                    {c.author_kyc === 'VERIFIED' && <VerifiedBadge size={13} isOrg={Boolean(c.author_org_verified)} />}{c.author_affiliated_org && <AffiliateBadge org={c.author_affiliated_org} size={13} />}
                    <span className="muted" style={{ fontSize: 12.5 }}>@{c.author_username}</span>
                  </div>
                  <span className="muted" style={{ fontSize: 12 }}>{formatRelativeTime(c.created_at)}</span>
                </div>
                {c.post_author_username && (
                  <div className="row muted" style={{ gap: 4, fontSize: 12, marginTop: 2 }}>
                    <CornerDownRight size={12} /> Replying to @{c.post_author_username}
                  </div>
                )}
                <p className="post-body" style={{ marginTop: 5 }}>{c.content}</p>
                <div className="row-between muted" style={{ marginTop: 8, fontSize: 12 }} onClick={(e) => e.stopPropagation()}>
                  <div className="row" style={{ gap: 14 }}>
                    <span className="row" style={{ gap: 4 }}><Heart size={13} /> {c.likes_count}</span>
                    <span className="row" style={{ gap: 4 }}><BarChart2 size={13} /> {formatCompactNumber(c.views_count ?? 1)}</span>
                  </div>
                  <button
                    type="button"
                    className="post-action-btn"
                    style={{ color: 'var(--safe-emerald)' }}
                    aria-label="Remove saved reply"
                    onClick={() => handleUnbookmarkReply(c.id)}
                  >
                    <Bookmark size={14} fill="currentColor" />
                  </button>
                </div>
              </div>
            </div>
          </article>
        ))
      )}
    </div>
  );
}
