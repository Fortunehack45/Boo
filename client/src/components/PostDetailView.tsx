import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, AtSign, BarChart2, Bookmark, Heart, MapPin, MessageCircle, Repeat2, Share2, ShieldCheck, Users } from 'lucide-react';
import {
  apiRequest,
  formatCompactNumber,
  formatRelativeTime,
  type FeedPost,
  type PostComment,
  type User,
} from '../api';
import { Avatar } from './Avatar';
import { PostMediaGrid } from './PostMediaGrid';
import { RichPostText } from './RichPostText';

interface CommentTreeNode extends PostComment {
  children: CommentTreeNode[];
}

function buildCommentTree(flat: PostComment[]): CommentTreeNode[] {
  const map = new Map<string, CommentTreeNode>();
  const roots: CommentTreeNode[] = [];
  for (const c of flat) map.set(c.id, { ...c, children: [] });
  for (const c of flat) {
    const node = map.get(c.id)!;
    if (c.parent_comment_id && map.has(c.parent_comment_id)) {
      map.get(c.parent_comment_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

interface XReplyRowProps {
  node: CommentTreeNode;
  parentUsername: string;
  depth: number;
  replyingToId: string | null;
  onStartReply: (id: string | null) => void;
  onSubmitReply: (parentId: string, text: string) => Promise<void>;
  onLikeComment: (id: string) => Promise<void>;
  onBookmarkComment: (id: string) => Promise<void>;
  onShareComment: (node: CommentTreeNode) => void;
  onOpenProfile: (usernameOrId: string) => void;
  onClickHashtag?: (tag: string) => void;
}

function XReplyRow({
  node,
  parentUsername,
  depth,
  replyingToId,
  onStartReply,
  onSubmitReply,
  onLikeComment,
  onBookmarkComment,
  onShareComment,
  onOpenProfile,
  onClickHashtag,
}: XReplyRowProps) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const hasChildren = node.children.length > 0;
  const isReplying = replyingToId === node.id;

  const submit = async () => {
    if (!draft.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmitReply(node.id, draft.trim());
      setDraft('');
      onStartReply(null);
      setCollapsed(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ borderBottom: depth === 0 ? '1px solid var(--border-hairline)' : 'none' }}>
      <div
        style={{
          display: 'flex',
          gap: 11,
          padding: depth === 0 ? '14px 16px' : '10px 16px 8px 0',
          paddingLeft: depth === 0 ? 16 : Math.min(depth, 4) * 20 + 16,
        }}
      >
        {/* Left Avatar + X-style vertical thread line when replies exist */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
          <Avatar
            name={node.author_alias}
            avatarUrl={node.author_avatar}
            size={depth === 0 ? 40 : 34}
            onClick={() => onOpenProfile(node.author_username)}
          />
          {hasChildren && !collapsed && (
            <div style={{ width: 2, flex: 1, minHeight: 18, background: 'var(--border-hairline)', marginTop: 6, borderRadius: 2 }} />
          )}
        </div>

        {/* Right Content */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row-between" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 5, minWidth: 0, overflow: 'hidden' }}>
              <button
                type="button"
                className="author-name-btn"
                style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                onClick={() => onOpenProfile(node.author_username)}
              >
                {node.author_alias}
              </button>
              {node.author_kyc === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" style={{ flexShrink: 0 }} />}
              <span className="muted" style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                @{node.author_username}
              </span>
            </div>
            <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
              {formatRelativeTime(node.created_at)}
            </span>
          </div>

          <div className="muted" style={{ fontSize: 12.5, marginTop: 1 }}>
            Replying to{' '}
            <button
              type="button"
              className="link-inline"
              style={{ color: '#1D9BF0', fontSize: 12.5 }}
              onClick={() => onOpenProfile(parentUsername)}
            >
              @{parentUsername}
            </button>
          </div>

          <p className="post-body" style={{ margin: '6px 0 6px', fontSize: 14.5 }}>
            <RichPostText
              text={node.content}
              onOpenProfile={onOpenProfile}
              onClickHashtag={onClickHashtag}
            />
          </p>

          {/* Full X/Twitter-style Action Bar: Reply · Like · Views · Bookmark · Share */}
          <div className="post-actions" style={{ justifyContent: 'space-between', maxWidth: 380 }}>
            <button
              type="button"
              className={`post-action-btn ${isReplying ? 'active-comment' : ''}`}
              aria-label="Reply"
              onClick={() => onStartReply(isReplying ? null : node.id)}
            >
              <MessageCircle size={15} />
              <span>{node.children.length}</span>
            </button>
            <button
              type="button"
              className={`post-action-btn ${node.liked_by_me ? 'active-like' : ''}`}
              aria-label="Like reply"
              onClick={() => onLikeComment(node.id)}
            >
              <Heart size={15} fill={node.liked_by_me ? 'currentColor' : 'none'} />
              <span>{node.likes_count}</span>
            </button>
            <span className="post-action-btn" style={{ cursor: 'default' }} aria-label="Views">
              <BarChart2 size={15} />
              <span>{formatCompactNumber(node.views_count ?? 1)}</span>
            </span>
            <button
              type="button"
              className="post-action-btn"
              aria-label={node.bookmarked_by_me ? 'Remove reply bookmark' : 'Bookmark reply'}
              style={node.bookmarked_by_me ? { color: '#1D9BF0' } : undefined}
              onClick={() => onBookmarkComment(node.id)}
            >
              <Bookmark size={15} fill={node.bookmarked_by_me ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              className="post-action-btn"
              aria-label="Share reply"
              onClick={() => onShareComment(node)}
            >
              <Share2 size={14} />
            </button>
          </div>

          {hasChildren && (
            <button
              type="button"
              className="link-inline"
              style={{ fontSize: 12, color: '#1D9BF0', marginTop: 4 }}
              onClick={() => setCollapsed((v) => !v)}
            >
              {collapsed ? `Show ${node.children.length} ${node.children.length === 1 ? 'reply' : 'replies'}` : 'Hide thread'}
            </button>
          )}

          {isReplying && (
            <div className="comment-form" style={{ marginTop: 8, marginBottom: 4, alignItems: 'center' }}>
              <textarea
                className="chat-textarea"
                rows={1}
                style={{ minHeight: 38, padding: '8px 14px', fontSize: 16 }}
                placeholder={`Reply to @${node.author_username}…`}
                autoComplete="off"
                enterKeyHint="send"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                autoFocus
              />
              <button type="button" className="btn btn-primary btn-sm" style={{ borderRadius: 999 }} disabled={busy || !draft.trim()} onClick={submit}>
                Reply
              </button>
            </div>
          )}
        </div>
      </div>

      {hasChildren && !collapsed && (
        <div>
          {node.children.map((child) => (
            <XReplyRow
              key={child.id}
              node={child}
              parentUsername={node.author_username}
              depth={depth + 1}
              replyingToId={replyingToId}
              onStartReply={onStartReply}
              onSubmitReply={onSubmitReply}
              onLikeComment={onLikeComment}
              onBookmarkComment={onBookmarkComment}
              onShareComment={onShareComment}
              onOpenProfile={onOpenProfile}
              onClickHashtag={onClickHashtag}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface PostDetailViewProps {
  postId: string;
  currentUser: User;
  onBack: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag?: (tag: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function PostDetailView({
  postId,
  currentUser,
  onBack,
  onOpenProfile,
  onSharePost,
  onClickHashtag,
  onToast,
}: PostDetailViewProps) {
  const [post, setPost] = useState<FeedPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyDraft, setReplyDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);

  const loadAll = async (countView = false) => {
    try {
      const [pRes, cRes] = await Promise.all([
        countView
          ? apiRequest<{ post: FeedPost }>(`/api/posts/${postId}`)
          : apiRequest<{ post: FeedPost }>(`/api/posts/${postId}`),
        apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`),
      ]);
      setPost(pRes.post);
      setComments(cRes.comments);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load post.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    loadAll(true);
  }, [postId]);

  const tree = useMemo(() => buildCommentTree(comments), [comments]);

  const handleReplyTop = async () => {
    if (!replyDraft.trim() || submitting) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/posts/${postId}/comments`, {
        method: 'POST',
        body: { content: replyDraft.trim(), parentCommentId: null },
      });
      setReplyDraft('');
      const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
      setComments(cRes.comments);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post reply.', true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleNestedReply = async (parentId: string, text: string) => {
    await apiRequest(`/api/posts/${postId}/comments`, {
      method: 'POST',
      body: { content: text, parentCommentId: parentId },
    });
    const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
    setComments(cRes.comments);
  };

  const handleLikeComment = async (commentId: string) => {
    await apiRequest(`/api/comments/${commentId}/like`, { method: 'POST' });
    const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
    setComments(cRes.comments);
  };

  const handleBookmarkComment = async (commentId: string) => {
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/comments/${commentId}/bookmark`, { method: 'POST' });
    const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
    setComments(cRes.comments);
    onToast(res.bookmarked ? 'Reply saved to Bookmarks.' : 'Reply removed from Bookmarks.');
  };

  const handleShareComment = async (node: CommentTreeNode) => {
    const url = `${window.location.origin}/?post=${encodeURIComponent(postId)}&reply=${encodeURIComponent(node.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Reply by @${node.author_username} on Aegis`,
          text: node.content.slice(0, 140),
          url,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    navigator.clipboard?.writeText(url).catch(() => {});
    onToast('Reply link copied.');
  };

  const handleLikePost = async () => {
    if (!post) return;
    await apiRequest(`/api/posts/${post.id}/like`, { method: 'POST' });
    await loadAll(false);
  };

  const handleRepost = async () => {
    if (!post) return;
    const res = await apiRequest<{ reposted: boolean }>(`/api/posts/${post.id}/repost`, { method: 'POST' });
    await loadAll(false);
    onToast(res.reposted ? 'Reposted to your profile.' : 'Repost removed.');
  };

  const handleBookmark = async () => {
    if (!post) return;
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, { method: 'POST' });
    await loadAll(false);
    onToast(res.bookmarked ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
  };

  const fullTimestamp = post
    ? `${new Date(post.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${new Date(post.created_at).toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : '';

  return (
    <div>
      {/* Sticky X-style Post Header */}
      <div
        className="row"
        style={{
          padding: '10px 12px',
          borderBottom: '1px solid var(--border-hairline)',
          background: 'var(--chat-bar-bg)',
          backdropFilter: 'blur(24px) saturate(160%)',
          WebkitBackdropFilter: 'blur(24px) saturate(160%)',
          position: 'sticky',
          top: 54,
          zIndex: 20,
          gap: 12,
        }}
      >
        <button id="btn-post-back" type="button" className="btn btn-ghost btn-icon" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <span style={{ fontSize: 17, fontWeight: 700 }}>Post</span>
      </div>

      {loading || !post ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          Loading post…
        </div>
      ) : (
        <>
          {/* Focal X-style Post */}
          <article style={{ padding: '16px 16px 12px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="row" style={{ gap: 11 }}>
              <Avatar name={post.author_alias} avatarUrl={post.author_avatar} size={44} onClick={() => onOpenProfile(post.author_username)} />
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 5 }}>
                  <button type="button" className="author-name-btn" style={{ fontSize: 15 }} onClick={() => onOpenProfile(post.author_username)}>
                    {post.author_alias}
                  </button>
                  {post.author_kyc === 'VERIFIED' && <ShieldCheck size={14} color="#0E7C5F" />}
                </div>
                <div className="muted" style={{ fontSize: 13.5 }}>@{post.author_username}</div>
              </div>
            </div>

            {post.post_type === 'COLLAB' && post.collab_alias && (
              <div className="collab-strip" style={{ marginTop: 10 }}>
                <Users size={12} />
                <span>
                  Collab with{' '}
                  <button type="button" className="link-inline" onClick={() => onOpenProfile(post.collab_username || post.collab_user_id!)}>
                    @{post.collab_username}
                  </button>
                </span>
              </div>
            )}

            {post.content && (
              <p style={{ margin: '12px 0 10px', fontSize: 16.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                <RichPostText
                  text={post.content}
                  onOpenProfile={onOpenProfile}
                  onClickHashtag={onClickHashtag}
                />
              </p>
            )}

            {post.tagged_users && post.tagged_users.length > 0 && (
              <div className="row-wrap muted" style={{ gap: 6, marginBottom: 10, fontSize: 13 }}>
                <AtSign size={13} style={{ color: '#1D9BF0' }} />
                <span>Tagged:</span>
                {post.tagged_users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="link-inline"
                    style={{ color: '#1D9BF0', fontWeight: 500, fontSize: 13 }}
                    onClick={() => onOpenProfile(u.username)}
                  >
                    @{u.username}
                  </button>
                ))}
              </div>
            )}

            <div style={{ marginBottom: 10 }}>
              <PostMediaGrid items={post.media_items} fallbackUrl={post.media_url} />
            </div>

            <div className="row-wrap muted" style={{ fontSize: 13, gap: 8, paddingBottom: 12, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">{fullTimestamp}</span>
              <span>·</span>
              <span className="tabular">
                <strong style={{ color: 'var(--ink-primary)' }}>{formatCompactNumber(post.views_count)}</strong> Views
              </span>
              {post.location_tag && (
                <>
                  <span>·</span>
                  <span className="row" style={{ gap: 3 }}>
                    <MapPin size={12} /> {post.location_tag}
                  </span>
                </>
              )}
            </div>

            {/* X-style Metrics Row */}
            <div className="row-wrap" style={{ gap: 18, padding: '10px 0', fontSize: 13.5, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">
                <strong>{comments.length}</strong> <span className="muted">Replies</span>
              </span>
              <span className="tabular">
                <strong>{post.reposts_count}</strong> <span className="muted">Reposts</span>
              </span>
              <span className="tabular">
                <strong>{post.likes_count}</strong> <span className="muted">Likes</span>
              </span>
              <span className="tabular">
                <strong>{formatCompactNumber(post.views_count)}</strong> <span className="muted">Views</span>
              </span>
            </div>

            {/* X-style Icon Action Bar */}
            <div className="row-between" style={{ paddingTop: 6, paddingLeft: 12, paddingRight: 12 }}>
              <button type="button" className="post-action-btn" onClick={() => document.getElementById('input-x-reply')?.focus()}>
                <MessageCircle size={18} />
              </button>
              <button type="button" className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`} onClick={handleRepost}>
                <Repeat2 size={19} />
              </button>
              <button type="button" className={`post-action-btn ${post.liked_by_me ? 'active-like' : ''}`} onClick={handleLikePost}>
                <Heart size={18} fill={post.liked_by_me ? 'currentColor' : 'none'} />
              </button>
              <span className="post-action-btn" style={{ cursor: 'default' }}>
                <BarChart2 size={18} />
              </span>
              <button
                type="button"
                className="post-action-btn"
                aria-label={post.bookmarked_by_me ? 'Remove bookmark' : 'Save post'}
                style={post.bookmarked_by_me ? { color: '#1D9BF0' } : undefined}
                onClick={handleBookmark}
              >
                <Bookmark size={17} fill={post.bookmarked_by_me ? 'currentColor' : 'none'} />
              </button>
              <button type="button" className="post-action-btn" aria-label="Share post" onClick={() => onSharePost(post)}>
                <Share2 size={17} />
              </button>
            </div>
          </article>

          {/* X-style Inline "Post your reply" Composer (standalone textarea avoids Android autofill bar) */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="muted" style={{ fontSize: 12.5, marginLeft: 48, marginBottom: 5 }}>
              Replying to <span style={{ color: '#1D9BF0' }}>@{post.author_username}</span>
            </div>
            <div className="row" style={{ alignItems: 'center', gap: 10 }}>
              <Avatar name={currentUser.display_alias} avatarUrl={currentUser.avatar_url} size={38} />
              <textarea
                id="input-x-reply"
                className="chat-textarea"
                rows={1}
                style={{ minHeight: 40, padding: '9px 14px', fontSize: 16 }}
                placeholder="Post your reply"
                autoComplete="off"
                enterKeyHint="send"
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleReplyTop();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 999, flexShrink: 0 }}
                disabled={submitting || !replyDraft.trim()}
                onClick={handleReplyTop}
              >
                {submitting ? '…' : 'Reply'}
              </button>
            </div>
          </div>

          {/* Threaded Replies Stream */}
          {tree.length === 0 ? (
            <div className="section-pad muted" style={{ textAlign: 'center', padding: 36, fontSize: 13.5 }}>
              No replies yet. Be the first to reply.
            </div>
          ) : (
            tree.map((node) => (
              <XReplyRow
                key={node.id}
                node={node}
                parentUsername={post.author_username}
                depth={0}
                replyingToId={replyingToId}
                onStartReply={setReplyingToId}
                onSubmitReply={handleNestedReply}
                onLikeComment={handleLikeComment}
                onBookmarkComment={handleBookmarkComment}
                onShareComment={handleShareComment}
                onOpenProfile={onOpenProfile}
                onClickHashtag={onClickHashtag}
              />
            ))
          )}
        </>
      )}
    </div>
  );
}
