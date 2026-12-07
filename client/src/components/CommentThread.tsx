import { useEffect, useMemo, useState } from 'react';
import { CornerDownRight, Heart, Send } from 'lucide-react';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { apiRequest, formatRelativeTime, type PostComment } from '../api';
import { Avatar } from './Avatar';
import { RichPostText } from './RichPostText';

interface CommentTreeNode extends PostComment {
  children: CommentTreeNode[];
}

function buildCommentTree(flat: PostComment[]): CommentTreeNode[] {
  const map = new Map<string, CommentTreeNode>();
  const roots: CommentTreeNode[] = [];

  for (const c of flat) {
    map.set(c.id, { ...c, children: [] });
  }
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

interface CommentNodeProps {
  node: CommentTreeNode;
  depth: number;
  parentUsername?: string;
  replyingToId: string | null;
  onStartReply: (commentId: string | null) => void;
  onSubmitReply: (parentId: string, text: string) => Promise<void>;
  onLikeComment: (commentId: string) => Promise<void>;
  onOpenProfile: (usernameOrId: string) => void;
}

function CommentNode({
  node,
  depth,
  parentUsername,
  replyingToId,
  onStartReply,
  onSubmitReply,
  onLikeComment,
  onOpenProfile,
}: CommentNodeProps) {
  const [replyDraft, setReplyDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const isReplying = replyingToId === node.id;
  const hasVisibleChildren = !collapsed && node.children.length > 0;
  const avatarSize = depth === 0 ? 30 : 26;

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyDraft.trim()) return;
    setSubmitting(true);
    try {
      await onSubmitReply(node.id, replyDraft.trim());
      setReplyDraft('');
      onStartReply(null);
      setCollapsed(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="comment-node">
      <div className="row" style={{ alignItems: 'stretch', gap: 9 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: avatarSize, flexShrink: 0 }}>
          <Avatar
            name={node.author_alias}
            avatarUrl={node.author_avatar}
            size={avatarSize}
            onClick={() => onOpenProfile(node.author_username)}
          />
          {hasVisibleChildren && (
            <div
              aria-hidden="true"
              style={{
                width: 2,
                flex: 1,
                minHeight: 12,
                background: 'var(--border-strong)',
                marginTop: 4,
                borderRadius: 2,
              }}
            />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 5, flexWrap: 'nowrap', minWidth: 0, overflow: 'hidden' }}>
            <button
              type="button"
              className="author-name-btn"
              style={{ fontSize: 13, flexShrink: 0, whiteSpace: 'nowrap' }}
              onClick={() => onOpenProfile(node.author_username)}
            >
              {node.author_alias}
            </button>
            {(node.author_kyc === 'VERIFIED' || node.author_org_verified) && (
              <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                <VerifiedBadge size={12} isOrg={Boolean(node.author_org_verified)} />
              </span>
            )}
            {node.author_affiliated_org && (
              <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                <AffiliateBadge org={node.author_affiliated_org} size={12} />
              </span>
            )}
            <span
              className="muted"
              style={{ fontSize: 12, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              @{node.author_username}
            </span>
            <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
              · {formatRelativeTime(node.created_at)}
            </span>
          </div>

          {depth >= 5 && parentUsername && (
            <div className="muted" style={{ fontSize: 11.5, marginTop: 1 }}>
              Replying to @{parentUsername}
            </div>
          )}

          <p className="comment-text">
            <RichPostText text={node.content} onOpenProfile={onOpenProfile} />
          </p>

          <div className="comment-actions">
            <button
              type="button"
              className={`comment-act-btn ${node.liked_by_me ? 'liked' : ''}`}
              onClick={() => onLikeComment(node.id)}
            >
              <Heart size={12} fill={node.liked_by_me ? 'currentColor' : 'none'} />
              {node.likes_count > 0 ? node.likes_count : 'Like'}
            </button>
            <button
              type="button"
              className="comment-act-btn"
              onClick={() => onStartReply(isReplying ? null : node.id)}
            >
              <CornerDownRight size={12} /> Reply
            </button>
            {node.children.length > 0 && (
              <button
                type="button"
                className="comment-act-btn"
                onClick={() => setCollapsed((v) => !v)}
              >
                {collapsed
                  ? `Show ${node.children.length} ${node.children.length === 1 ? 'reply' : 'replies'}`
                  : 'Hide replies'}
              </button>
            )}
          </div>

          {isReplying && (
            <form className="comment-form" style={{ marginTop: 8, marginBottom: 4 }} onSubmit={handleReplySubmit}>
              <input
                className="comment-input"
                placeholder={`Reply to @${node.author_username}…`}
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                autoFocus
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={submitting || !replyDraft.trim()}>
                <Send size={12} />
              </button>
            </form>
          )}
        </div>
      </div>

      {!collapsed && node.children.length > 0 && (
        <div className={`comment-children ${depth >= 4 ? 'deep-cap' : ''}`}>
          {node.children.map((child) => (
            <CommentNode
              key={child.id}
              node={child}
              depth={depth + 1}
              parentUsername={node.author_username}
              replyingToId={replyingToId}
              onStartReply={onStartReply}
              onSubmitReply={onSubmitReply}
              onLikeComment={onLikeComment}
              onOpenProfile={onOpenProfile}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface CommentThreadProps {
  postId: string;
  onOpenProfile: (usernameOrId: string) => void;
  onCountChange?: (newCount: number) => void;
}

export function CommentThread({ postId, onOpenProfile, onCountChange }: CommentThreadProps) {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);

  const loadComments = async () => {
    try {
      const res = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
      setComments(res.comments);
      onCountChange?.(res.comments.length);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadComments();
  }, [postId]);

  const tree = useMemo(() => buildCommentTree(comments), [comments]);

  const handleCreateTopComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/posts/${postId}/comments`, {
        method: 'POST',
        body: { content: draft.trim(), parentCommentId: null },
      });
      setDraft('');
      await loadComments();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (parentId: string, text: string) => {
    await apiRequest(`/api/posts/${postId}/comments`, {
      method: 'POST',
      body: { content: text, parentCommentId: parentId },
    });
    await loadComments();
  };

  const handleLikeComment = async (commentId: string) => {
    await apiRequest(`/api/comments/${commentId}/like`, { method: 'POST' });
    await loadComments();
  };

  return (
    <div className="comments-drawer">
      <form className="comment-form" onSubmit={handleCreateTopComment}>
        <input
          className="comment-input"
          placeholder="Add a comment…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={submitting || !draft.trim()}>
          Reply
        </button>
      </form>

      {loading ? (
        <div className="muted" style={{ fontSize: 12.5, padding: '6px 0' }}>Loading replies…</div>
      ) : tree.length === 0 ? (
        <div className="muted" style={{ fontSize: 12.5, padding: '4px 0' }}>No comments yet. Start the thread.</div>
      ) : (
        <div>
          {tree.map((rootNode) => (
            <CommentNode
              key={rootNode.id}
              node={rootNode}
              depth={0}
              replyingToId={replyingToId}
              onStartReply={setReplyingToId}
              onSubmitReply={handleSubmitReply}
              onLikeComment={handleLikeComment}
              onOpenProfile={onOpenProfile}
            />
          ))}
        </div>
      )}
    </div>
  );
}
