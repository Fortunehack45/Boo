import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, AtSign, BarChart2, Bookmark, Flag, Heart, Lock, MapPin, MessageCircle, MoreVertical, Repeat2, Share2, ShieldCheck, Trash2, Users } from 'lucide-react';
import {
  apiRequest,
  formatCompactNumber,
  formatRelativeTime,
  type FeedPost,
  type PostComment,
  type User,
} from '../api';
import { Avatar } from './Avatar';
import {
  detectTriggerToken,
  MentionHashtagSuggest,
  type ActiveTrigger,
} from './MentionHashtagSuggest';
import { PostMediaGrid } from './PostMediaGrid';
import { QuotedPostEmbed } from './QuotedPostEmbed';
import { RepostSheet } from './RepostSheet';
import type { ReportTarget } from './ReportUserModal';
import { RichPostText } from './RichPostText';
import type { SubscribeTarget } from './SubscribeModal';

interface CommentTreeNode extends PostComment {
  children: CommentTreeNode[];
}

function buildCommentIndex(flat: PostComment[]) {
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
  return { map, roots };
}

interface XReplyRowProps {
  node: CommentTreeNode;
  parentUsername: string;
  depth: number;
  replyingToId: string | null;
  onStartReply: (id: string | null) => void;
  onExpandReply: (id: string) => void;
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
  onExpandReply,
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
        role="button"
        tabIndex={0}
        onClick={() => onExpandReply(node.id)}
        style={{
          display: 'flex',
          gap: 11,
          padding: depth === 0 ? '14px 16px' : '10px 16px 8px 0',
          paddingLeft: depth === 0 ? 16 : Math.min(depth, 4) * 20 + 16,
          cursor: 'pointer',
        }}
      >
        {/* Left Avatar + X-style vertical thread line when replies exist */}
        <div
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}
          onClick={(e) => e.stopPropagation()}
        >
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
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProfile(node.author_username);
                }}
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
              style={{ color: 'var(--safe-emerald)', fontSize: 12.5 }}
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile(parentUsername);
              }}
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
          <div
            className="post-actions"
            style={{ justifyContent: 'space-between', maxWidth: 380 }}
            onClick={(e) => e.stopPropagation()}
          >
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
            <button
              type="button"
              className="post-action-btn"
              aria-label="Views"
              onClick={() => onExpandReply(node.id)}
            >
              <BarChart2 size={15} />
              <span>{formatCompactNumber(node.views_count ?? 1)}</span>
            </button>
            <button
              type="button"
              className="post-action-btn"
              aria-label={node.bookmarked_by_me ? 'Remove reply bookmark' : 'Bookmark reply'}
              style={node.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : undefined}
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
            <div className="row" style={{ gap: 12, marginTop: 4 }} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="link-inline"
                style={{ fontSize: 12, color: 'var(--safe-emerald)' }}
                onClick={() => setCollapsed((v) => !v)}
              >
                {collapsed ? `Show ${node.children.length} ${node.children.length === 1 ? 'reply' : 'replies'}` : 'Hide thread'}
              </button>
              <button
                type="button"
                className="link-inline muted"
                style={{ fontSize: 12 }}
                onClick={() => onExpandReply(node.id)}
              >
                Open reply
              </button>
            </div>
          )}

          {isReplying && (
            <div
              className="comment-form"
              style={{ marginTop: 8, marginBottom: 4, alignItems: 'center' }}
              onClick={(e) => e.stopPropagation()}
            >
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
              onExpandReply={onExpandReply}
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
  initialReplyId?: string | null;
  currentUser: User;
  refreshKey?: number;
  onBack: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost?: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onQuotePost?: (post: FeedPost) => void;
  onClickHashtag?: (tag: string) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function PostDetailView({
  postId,
  initialReplyId = null,
  currentUser,
  refreshKey = 0,
  onBack,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onQuotePost,
  onClickHashtag,
  onRequestSubscribe,
  onReportUser,
  onToast,
}: PostDetailViewProps) {
  const [post, setPost] = useState<FeedPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const postMenuRef = useRef<HTMLDivElement | null>(null);
  const [repostMenuOpen, setRepostMenuOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyTrigger, setReplyTrigger] = useState<ActiveTrigger | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(() => {
    if (initialReplyId) return initialReplyId;
    const params = new URLSearchParams(window.location.search);
    return params.get('reply');
  });
  const focusedReplyRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!postMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (postMenuRef.current && !postMenuRef.current.contains(e.target as Node)) {
        setPostMenuOpen(false);
        setConfirmDeletePost(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [postMenuOpen]);

  const loadAll = async () => {
    try {
      const [pRes, cRes] = await Promise.all([
        apiRequest<{ post: FeedPost }>(`/api/posts/${postId}`),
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
    setFocusedReplyId(initialReplyId || null);
    loadAll();
  }, [postId, initialReplyId]);

  useEffect(() => {
    if (refreshKey > 0) loadAll();
  }, [refreshKey]);

  const { map: commentMap, roots: tree } = useMemo(() => buildCommentIndex(comments), [comments]);

  const focusedNode = focusedReplyId ? commentMap.get(focusedReplyId) || null : null;

  // Pin the expanded reply right to the top of the viewport (X/Twitter behavior: parent sits cleanly above on scroll-up)
  useEffect(() => {
    if (focusedNode && focusedReplyRef.current) {
      requestAnimationFrame(() => {
        focusedReplyRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
      });
    }
  }, [focusedNode?.id]);

  // Compute ancestor reply chain above focusedNode (from top-level comment down to immediate parent)
  const ancestorReplies = useMemo(() => {
    if (!focusedNode) return [];
    const chain: CommentTreeNode[] = [];
    let currParentId = focusedNode.parent_comment_id;
    while (currParentId && commentMap.has(currParentId)) {
      const parent = commentMap.get(currParentId)!;
      chain.unshift(parent);
      currParentId = parent.parent_comment_id;
    }
    return chain;
  }, [focusedNode, commentMap]);

  const handleHeaderBack = () => {
    if (focusedNode) {
      setFocusedReplyId(focusedNode.parent_comment_id || null);
      setReplyDraft('');
      setReplyingToId(null);
    } else {
      onBack();
    }
  };

  const handleExpandReply = (id: string) => {
    setFocusedReplyId(id);
    setReplyingToId(null);
    setReplyDraft('');
  };

  const handleReplyFocal = async () => {
    if (!replyDraft.trim() || submitting) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/posts/${postId}/comments`, {
        method: 'POST',
        body: { content: replyDraft.trim(), parentCommentId: focusedNode ? focusedNode.id : null },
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
    await loadAll();
  };

  const handleRepost = async () => {
    if (!post) return;
    const res = await apiRequest<{ reposted: boolean }>(`/api/posts/${post.id}/repost`, { method: 'POST' });
    await loadAll();
    onToast(res.reposted ? 'Reposted to your profile.' : 'Repost removed.');
  };

  const handleBookmark = async () => {
    if (!post) return;
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, { method: 'POST' });
    await loadAll();
    onToast(res.bookmarked ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
  };

  const formatFullTimestamp = (iso: string) =>
    `${new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${new Date(iso).toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const focusedParentUsername = focusedNode
    ? (ancestorReplies.length > 0 ? ancestorReplies[ancestorReplies.length - 1].author_username : post?.author_username || '')
    : '';

  return (
    <div>
      {/* Sticky X-style Post / Reply Header */}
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
        <button id="btn-post-back" type="button" className="btn btn-ghost btn-icon" aria-label="Back" onClick={handleHeaderBack}>
          <ArrowLeft size={18} />
        </button>
        <span style={{ fontSize: 17, fontWeight: 700 }}>{focusedNode ? 'Reply' : 'Post'}</span>
      </div>

      {loading || !post ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          Loading post…
        </div>
      ) : focusedNode ? (
        <>
          {/* Compact Parent Post with vertical connecting line down into the expanded Reply */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setFocusedReplyId(null)}
            style={{ display: 'flex', gap: 11, padding: '14px 16px 4px', cursor: 'pointer' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
              <Avatar name={post.author_alias} avatarUrl={post.author_avatar} size={38} />
              <div style={{ width: 2, flex: 1, minHeight: 22, background: 'var(--border-strong)', marginTop: 6, borderRadius: 2 }} />
            </div>
            <div style={{ flex: 1, minWidth: 0, paddingBottom: 10 }}>
              <div className="row" style={{ gap: 5 }}>
                <strong style={{ fontSize: 14.5 }}>{post.author_alias}</strong>
                {post.author_kyc === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" />}
                <span className="muted" style={{ fontSize: 13 }}>
                  @{post.author_username} · {formatRelativeTime(post.created_at)}
                </span>
              </div>
              {post.content && (
                <p className="post-body" style={{ margin: '4px 0 0', fontSize: 14.5 }}>
                  <RichPostText text={post.content} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
                </p>
              )}
            </div>
          </div>

          {/* Any Intermediate Ancestor Replies with continuous thread line */}
          {ancestorReplies.map((anc) => (
            <div
              key={anc.id}
              role="button"
              tabIndex={0}
              onClick={() => handleExpandReply(anc.id)}
              style={{ display: 'flex', gap: 11, padding: '4px 16px', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
                <Avatar name={anc.author_alias} avatarUrl={anc.author_avatar} size={38} />
                <div style={{ width: 2, flex: 1, minHeight: 22, background: 'var(--border-strong)', marginTop: 6, borderRadius: 2 }} />
              </div>
              <div style={{ flex: 1, minWidth: 0, paddingBottom: 10 }}>
                <div className="row" style={{ gap: 5 }}>
                  <strong style={{ fontSize: 14.5 }}>{anc.author_alias}</strong>
                  {anc.author_kyc === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" />}
                  <span className="muted" style={{ fontSize: 13 }}>
                    @{anc.author_username} · {formatRelativeTime(anc.created_at)}
                  </span>
                </div>
                <p className="post-body" style={{ margin: '4px 0 0', fontSize: 14.5 }}>
                  <RichPostText text={anc.content} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
                </p>
              </div>
            </div>
          ))}

          {/* Expanded Focal Reply Card (Full X/Twitter Post Style — pinned to top of viewport) */}
          <article
            ref={focusedReplyRef}
            style={{
              padding: '14px 16px 12px',
              borderBottom: '1px solid var(--border-hairline)',
              scrollMarginTop: 108,
            }}
          >
            <div className="row" style={{ gap: 11 }}>
              <Avatar
                name={focusedNode.author_alias}
                avatarUrl={focusedNode.author_avatar}
                size={44}
                onClick={() => onOpenProfile(focusedNode.author_username)}
              />
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 5 }}>
                  <button type="button" className="author-name-btn" style={{ fontSize: 15 }} onClick={() => onOpenProfile(focusedNode.author_username)}>
                    {focusedNode.author_alias}
                  </button>
                  {focusedNode.author_kyc === 'VERIFIED' && <ShieldCheck size={14} color="#0E7C5F" />}
                </div>
                <div className="muted" style={{ fontSize: 13.5 }}>@{focusedNode.author_username}</div>
              </div>
            </div>

            {focusedParentUsername && (
              <div className="muted" style={{ fontSize: 13, marginTop: 10 }}>
                Replying to{' '}
                <button type="button" className="link-inline" style={{ color: 'var(--safe-emerald)' }} onClick={() => onOpenProfile(focusedParentUsername)}>
                  @{focusedParentUsername}
                </button>
              </div>
            )}

            <p style={{ margin: '10px 0 12px', fontSize: 16.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              <RichPostText text={focusedNode.content} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
            </p>

            <div className="row-wrap muted" style={{ fontSize: 13, gap: 8, paddingBottom: 12, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">{formatFullTimestamp(focusedNode.created_at)}</span>
              <span>·</span>
              <span className="tabular">
                <strong style={{ color: 'var(--ink-primary)' }}>{formatCompactNumber(focusedNode.views_count ?? 1)}</strong> Views
              </span>
            </div>

            <div className="row-wrap" style={{ gap: 18, padding: '10px 0', fontSize: 13.5, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">
                <strong>{focusedNode.children.length}</strong> <span className="muted">Replies</span>
              </span>
              <span className="tabular">
                <strong>{focusedNode.likes_count}</strong> <span className="muted">Likes</span>
              </span>
              <span className="tabular">
                <strong>{formatCompactNumber(focusedNode.views_count ?? 1)}</strong> <span className="muted">Views</span>
              </span>
            </div>

            <div className="row-between" style={{ paddingTop: 6, paddingLeft: 12, paddingRight: 12 }}>
              <button type="button" className="post-action-btn" onClick={() => document.getElementById('input-x-reply')?.focus()}>
                <MessageCircle size={18} />
              </button>
              <button type="button" className={`post-action-btn ${focusedNode.liked_by_me ? 'active-like' : ''}`} onClick={() => handleLikeComment(focusedNode.id)}>
                <Heart size={18} fill={focusedNode.liked_by_me ? 'currentColor' : 'none'} />
              </button>
              <span className="post-action-btn" style={{ cursor: 'default' }}>
                <BarChart2 size={18} />
              </span>
              <button
                type="button"
                className="post-action-btn"
                style={focusedNode.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : undefined}
                onClick={() => handleBookmarkComment(focusedNode.id)}
              >
                <Bookmark size={17} fill={focusedNode.bookmarked_by_me ? 'currentColor' : 'none'} />
              </button>
              <button type="button" className="post-action-btn" onClick={() => handleShareComment(focusedNode)}>
                <Share2 size={17} />
              </button>
            </div>
          </article>

          {/* Reply Composer targeting this expanded Reply */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="muted" style={{ fontSize: 12.5, marginLeft: 48, marginBottom: 5 }}>
              Replying to <span style={{ color: 'var(--safe-emerald)' }}>@{focusedNode.author_username}</span>
            </div>
            <div className="row" style={{ alignItems: 'center', gap: 10 }}>
              <Avatar name={currentUser.display_alias} avatarUrl={currentUser.avatar_url} size={38} />
              <textarea
                ref={replyInputRef}
                id="input-x-reply"
                className="chat-textarea"
                rows={1}
                style={{ minHeight: 40, padding: '9px 14px', fontSize: 16 }}
                placeholder="Post your reply"
                autoComplete="off"
                enterKeyHint="send"
                value={replyDraft}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setReplyDraft(nextVal);
                  setReplyTrigger(detectTriggerToken(nextVal, e.target.selectionStart ?? nextVal.length));
                }}
                onClick={(e) => {
                  const el = e.currentTarget;
                  setReplyTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                }}
                onKeyUp={(e) => {
                  if (e.key === 'Escape') {
                    setReplyTrigger(null);
                    return;
                  }
                  const el = e.currentTarget;
                  setReplyTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                }}
                onBlur={() => {
                  window.setTimeout(() => setReplyTrigger(null), 120);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    setReplyTrigger(null);
                    handleReplyFocal();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 999, flexShrink: 0 }}
                disabled={submitting || !replyDraft.trim()}
                onClick={() => {
                  setReplyTrigger(null);
                  handleReplyFocal();
                }}
              >
                {submitting ? '…' : 'Reply'}
              </button>
            </div>
            <div style={{ marginLeft: 48 }}>
              <MentionHashtagSuggest
                trigger={replyTrigger}
                onSelect={(replacement, start, end) => {
                  const nextVal = replyDraft.slice(0, start) + replacement + replyDraft.slice(end);
                  const nextCaret = start + replacement.length;
                  setReplyDraft(nextVal);
                  setReplyTrigger(null);
                  window.requestAnimationFrame(() => {
                    const el = replyInputRef.current;
                    if (el) {
                      el.focus();
                      el.setSelectionRange(nextCaret, nextCaret);
                    }
                  });
                }}
              />
            </div>
          </div>

          {/* Child Replies of this Expanded Reply */}
          {focusedNode.children.length === 0 ? (
            <div className="section-pad muted" style={{ textAlign: 'center', padding: 36, fontSize: 13.5 }}>
              No replies to this comment yet.
            </div>
          ) : (
            focusedNode.children.map((child) => (
              <XReplyRow
                key={child.id}
                node={child}
                parentUsername={focusedNode.author_username}
                depth={0}
                replyingToId={replyingToId}
                onStartReply={setReplyingToId}
                onExpandReply={handleExpandReply}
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
      ) : (
        <>
          {/* Focal X-style Post */}
          <article style={{ padding: '16px 16px 12px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="row-between" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 11, minWidth: 0 }}>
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
              <div ref={postMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Post options"
                  aria-expanded={postMenuOpen}
                  onClick={() => {
                    setPostMenuOpen((v) => !v);
                    setConfirmDeletePost(false);
                  }}
                >
                  <MoreVertical size={18} />
                </button>
                {postMenuOpen && (
                  <div
                    role="menu"
                    style={{
                      position: 'absolute',
                      top: 38,
                      right: 0,
                      zIndex: 30,
                      minWidth: 196,
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-md)',
                      boxShadow: 'var(--shadow-popover)',
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPostMenuOpen(false);
                        onSharePost(post);
                      }}
                      style={{
                        width: '100%',
                        border: 'none',
                        background: 'transparent',
                        padding: '11px 14px',
                        textAlign: 'left',
                        fontSize: 13.5,
                        fontWeight: 500,
                        color: 'var(--ink-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        cursor: 'pointer',
                      }}
                    >
                      <Share2 size={14} /> Share post
                    </button>

                    {post.author_id === currentUser.id ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          if (!confirmDeletePost) {
                            setConfirmDeletePost(true);
                            return;
                          }
                          try {
                            await apiRequest(`/api/posts/${post.id}`, { method: 'DELETE' });
                            setPostMenuOpen(false);
                            onToast('Post deleted.');
                            onBack();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to delete post.', true);
                          }
                        }}
                        style={{
                          width: '100%',
                          border: 'none',
                          borderTop: '1px solid var(--border-hairline)',
                          background: confirmDeletePost ? 'var(--sos-crimson-bg)' : 'transparent',
                          padding: '11px 14px',
                          textAlign: 'left',
                          fontSize: 13.5,
                          fontWeight: 600,
                          color: 'var(--sos-crimson)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={14} /> {confirmDeletePost ? 'Confirm delete?' : 'Delete post'}
                      </button>
                    ) : (
                      onReportUser && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setPostMenuOpen(false);
                              onReportUser({
                                id: post.author_id,
                                display_alias: post.author_alias,
                                username: post.author_username,
                                postId: post.id,
                              });
                            }}
                            style={{
                              width: '100%',
                              border: 'none',
                              borderTop: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              padding: '11px 14px',
                              textAlign: 'left',
                              fontSize: 13.5,
                              fontWeight: 500,
                              color: 'var(--sos-crimson)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              cursor: 'pointer',
                            }}
                          >
                            <Flag size={14} /> Report post
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setPostMenuOpen(false);
                              onReportUser({
                                id: post.author_id,
                                display_alias: post.author_alias,
                                username: post.author_username,
                              });
                            }}
                            style={{
                              width: '100%',
                              border: 'none',
                              borderTop: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              padding: '11px 14px',
                              textAlign: 'left',
                              fontSize: 13.5,
                              fontWeight: 500,
                              color: 'var(--sos-crimson)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              cursor: 'pointer',
                            }}
                          >
                            <Flag size={14} /> Report @{post.author_username}
                          </button>
                        </>
                      )
                    )}
                  </div>
                )}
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

            {post.is_locked ? (
              <div
                style={{
                  position: 'relative',
                  margin: '14px 0 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-strong)',
                  overflow: 'hidden',
                  minHeight: 196,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '26px 18px',
                  background: 'var(--bg-subtle)',
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: -24,
                    background:
                      'radial-gradient(circle at 22% 30%, rgba(14, 124, 95, 0.28), transparent 55%), radial-gradient(circle at 78% 72%, rgba(99, 102, 241, 0.22), transparent 55%), linear-gradient(135deg, rgba(120, 130, 148, 0.22), rgba(20, 24, 32, 0.34))',
                    filter: 'blur(26px)',
                    transform: 'scale(1.1)',
                  }}
                />
                <div
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    textAlign: 'center',
                    maxWidth: 300,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-strong)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <Lock size={20} />
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--ink-primary)' }}>
                    Subscribers-only post
                  </div>
                  <div className="muted" style={{ fontSize: 13, lineHeight: 1.45 }}>
                    Subscribe to @{post.author_username} to unlock this exclusive post, photos, and videos.
                  </div>
                  <button
                    type="button"
                    className="btn btn-safe btn-sm"
                    style={{ marginTop: 4, borderRadius: 999, padding: '0 18px', height: 36 }}
                    onClick={() => {
                      const price = post.unlock_price_ngn ?? 5000;
                      if (onRequestSubscribe) {
                        onRequestSubscribe({
                          id: post.author_id,
                          display_alias: post.author_alias,
                          username: post.author_username,
                          avatar_url: post.author_avatar,
                          kyc_status: post.author_kyc,
                          price_ngn: price,
                        });
                      } else {
                        onOpenProfile(post.author_username);
                      }
                    }}
                  >
                    <Lock size={13} /> Subscribe · ₦{(post.unlock_price_ngn ?? 5000).toLocaleString('en-NG')}/mo
                  </button>
                </div>
              </div>
            ) : (
              <>
                {post.subscribers_only && (
                  <div style={{ marginTop: 10 }}>
                    <span className="badge badge-safe" style={{ fontSize: 11.5, padding: '2px 8px' }}>
                      <Lock size={10} /> Subscribers only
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
                    <AtSign size={13} style={{ color: 'var(--safe-emerald)' }} />
                    <span>Tagged:</span>
                    {post.tagged_users.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        className="link-inline"
                        style={{ color: 'var(--safe-emerald)', fontWeight: 500, fontSize: 13 }}
                        onClick={() => onOpenProfile(u.username)}
                      >
                        @{u.username}
                      </button>
                    ))}
                  </div>
                )}

                <div style={{ marginBottom: 10 }}>
                  <PostMediaGrid
                    items={post.media_items}
                    fallbackUrl={post.media_url}
                    layout={post.media_layout || 'grid'}
                    protectedMedia={Boolean(post.subscribers_only)}
                    postMeta={{
                      id: post.id,
                      author_alias: post.author_alias,
                      author_username: post.author_username,
                      content: post.content,
                      comments_count: comments.length,
                      reposts_count: post.reposts_count,
                      quotes_count: post.quotes_count,
                      likes_count: post.likes_count,
                      liked_by_me: post.liked_by_me,
                      reposted_by_me: post.reposted_by_me,
                      bookmarked_by_me: post.bookmarked_by_me,
                      onReply: () => document.getElementById('input-x-reply')?.focus(),
                      onRepost: handleRepost,
                      onLike: handleLikePost,
                      onBookmark: handleBookmark,
                      onShare: () => onSharePost(post),
                    }}
                  />
                  {post.quoted_post && (
                    <QuotedPostEmbed
                      quoted={post.quoted_post}
                      onOpenPost={onOpenPost}
                      onOpenProfile={onOpenProfile}
                      onClickHashtag={onClickHashtag}
                    />
                  )}
                </div>
              </>
            )}

            <div className="row-wrap muted" style={{ fontSize: 13, gap: 8, paddingBottom: 12, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">{formatFullTimestamp(post.created_at)}</span>
              {post.edited_at && <span>· Edited</span>}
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
              {(post.quotes_count ?? 0) > 0 && (
                <span className="tabular">
                  <strong>{post.quotes_count}</strong> <span className="muted">Quotes</span>
                </span>
              )}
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
              <button
                type="button"
                className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`}
                onClick={() => {
                  if (onQuotePost) {
                    setRepostMenuOpen(true);
                  } else {
                    handleRepost();
                  }
                }}
              >
                <Repeat2 size={19} />
              </button>
              <RepostSheet
                open={repostMenuOpen}
                reposted={Boolean(post.reposted_by_me)}
                onClose={() => setRepostMenuOpen(false)}
                onRepost={handleRepost}
                onQuote={() => onQuotePost?.(post)}
              />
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
                style={post.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : undefined}
                onClick={handleBookmark}
              >
                <Bookmark size={17} fill={post.bookmarked_by_me ? 'currentColor' : 'none'} />
              </button>
              <button type="button" className="post-action-btn" aria-label="Share post" onClick={() => onSharePost(post)}>
                <Share2 size={17} />
              </button>
            </div>
          </article>

          {/* X-style Inline "Post your reply" Composer */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="muted" style={{ fontSize: 12.5, marginLeft: 48, marginBottom: 5 }}>
              Replying to <span style={{ color: 'var(--safe-emerald)' }}>@{post.author_username}</span>
            </div>
            <div className="row" style={{ alignItems: 'center', gap: 10 }}>
              <Avatar name={currentUser.display_alias} avatarUrl={currentUser.avatar_url} size={38} />
              <textarea
                ref={replyInputRef}
                id="input-x-reply"
                className="chat-textarea"
                rows={1}
                style={{ minHeight: 40, padding: '9px 14px', fontSize: 16 }}
                placeholder="Post your reply"
                autoComplete="off"
                enterKeyHint="send"
                value={replyDraft}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setReplyDraft(nextVal);
                  setReplyTrigger(detectTriggerToken(nextVal, e.target.selectionStart ?? nextVal.length));
                }}
                onClick={(e) => {
                  const el = e.currentTarget;
                  setReplyTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                }}
                onKeyUp={(e) => {
                  if (e.key === 'Escape') {
                    setReplyTrigger(null);
                    return;
                  }
                  const el = e.currentTarget;
                  setReplyTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                }}
                onBlur={() => {
                  window.setTimeout(() => setReplyTrigger(null), 120);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    setReplyTrigger(null);
                    handleReplyFocal();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 999, flexShrink: 0 }}
                disabled={submitting || !replyDraft.trim()}
                onClick={() => {
                  setReplyTrigger(null);
                  handleReplyFocal();
                }}
              >
                {submitting ? '…' : 'Reply'}
              </button>
            </div>
            <div style={{ marginLeft: 48 }}>
              <MentionHashtagSuggest
                trigger={replyTrigger}
                onSelect={(replacement, start, end) => {
                  const nextVal = replyDraft.slice(0, start) + replacement + replyDraft.slice(end);
                  const nextCaret = start + replacement.length;
                  setReplyDraft(nextVal);
                  setReplyTrigger(null);
                  window.requestAnimationFrame(() => {
                    const el = replyInputRef.current;
                    if (el) {
                      el.focus();
                      el.setSelectionRange(nextCaret, nextCaret);
                    }
                  });
                }}
              />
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
                onExpandReply={handleExpandReply}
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
