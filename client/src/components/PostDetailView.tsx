import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, AtSign, BarChart2, Bookmark, CalendarClock, CheckCircle2, Flag, Heart, Image as ImageIcon, Loader2, Lock, MapPin, MessageCircle, MoreVertical, Plus, Repeat2, Share2, Smile, Trash2, Users, Video, X } from 'lucide-react';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import {
  apiRequest,
  formatCompactNumber,
  formatRelativeTime,
  getAccountAccessToken,
  getPublicOrigin,
  getSavedAccounts,
  refreshAccountAccessToken,
  type FeedPost,
  type PostComment,
  type PostMediaItem,
  type RepeatRule,
  type SavedAccount,
  type User,
} from '../api';
import { analyzeAndPrepareImage, analyzeAndPrepareVideo } from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { CollabAvatarStack, type CollabAvatarUser } from './CollabAvatarStack';
import { CollabParticipantsSheet } from './CollabParticipantsSheet';
import {
  detectTriggerToken,
  MentionHashtagSuggest,
  type ActiveTrigger,
} from './MentionHashtagSuggest';
import { EmojiPickerModal } from './EmojiPickerModal';
import { GifPickerModal } from './GifPickerModal';
import { PollCard } from './PollCard';
import { PostMediaGrid } from './PostMediaGrid';
import { PostDisclosureBar, getReplyPolicyLabel } from './PostControlsSheets';
import { QuotedPostEmbed } from './QuotedPostEmbed';
import { RepostSheet } from './RepostSheet';
import { SchedulePostSheet } from './SchedulePostSheet';
import type { ReportTarget } from './ReportUserModal';
import { RichDisplayName, RichPostText } from './RichPostText';
import { CashtagInlineCard, extractFirstCashtag } from './CashtagInlineCard';
import { LinkPreviewCard, stripFirstExternalUrl, useLinkPreviewActive } from './LinkPreviewCard';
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
  alignedToParent?: boolean;
  currentUserId: string;
  postAuthorId: string;
  replyingToId: string | null;
  onStartReply: (id: string | null) => void;
  onExpandReply: (id: string) => void;
  onSubmitReply: (parentId: string, text: string) => Promise<void>;
  onLikeComment: (id: string) => Promise<void>;
  onRepostComment: (id: string) => Promise<void>;
  onQuoteComment?: (node: CommentTreeNode) => void;
  onBookmarkComment: (id: string) => Promise<void>;
  onDeleteComment: (id: string) => Promise<void>;
  onShareComment: (node: CommentTreeNode) => void;
  onOpenProfile: (usernameOrId: string) => void;
  onClickHashtag?: (tag: string) => void;
}

function XReplyRow({
  node,
  parentUsername,
  depth,
  alignedToParent = false,
  currentUserId,
  postAuthorId,
  replyingToId,
  onStartReply,
  onExpandReply,
  onSubmitReply,
  onLikeComment,
  onRepostComment,
  onQuoteComment,
  onBookmarkComment,
  onDeleteComment,
  onShareComment,
  onOpenProfile,
  onClickHashtag,
}: XReplyRowProps) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [repostSheetOpen, setRepostSheetOpen] = useState(false);
  const hasChildren = node.children.length > 0;
  const isReplying = replyingToId === node.id;
  const canDelete = node.author_id === currentUserId || postAuthorId === currentUserId;
  const isAuthor = node.author_id === postAuthorId;
  const isSelfReply = isAuthor && node.author_username === parentUsername;
  const useSameAxis = depth === 0 || alignedToParent;
  const avatarSize = useSameAxis ? 40 : 34;
  const nextChildAligned =
    hasChildren &&
    !collapsed &&
    (node.children.length === 1 || node.children[0].author_id === postAuthorId);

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
          padding: useSameAxis
            ? (nextChildAligned ? '12px 16px 6px 16px' : '12px 16px')
            : '10px 16px 8px 0',
          paddingLeft: useSameAxis ? 16 : Math.min(depth, 4) * 20 + 16,
          cursor: 'pointer',
        }}
      >
        {/* Left Avatar + crisp X-style vertical thread line when replies exist */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            width: avatarSize,
            flexShrink: 0,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <Avatar
            name={node.author_alias}
            avatarUrl={node.author_avatar}
            size={avatarSize}
            onClick={() => onOpenProfile(node.author_username)}
          />
          {hasChildren && !collapsed && (
            <div
              aria-hidden="true"
              style={{
                width: 2,
                flex: 1,
                minHeight: 18,
                background: 'var(--border-strong)',
                marginTop: 5,
                marginBottom: nextChildAligned ? -16 : 0,
                borderRadius: 2,
              }}
            />
          )}
        </div>

        {/* Right Content */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row-between" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 5, minWidth: 0, flex: 1, overflow: 'hidden', flexWrap: 'nowrap' }}>
              <button
                type="button"
                className="author-name-btn"
                style={{ fontSize: 14.5, flexShrink: 0, whiteSpace: 'nowrap' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProfile(node.author_username);
                }}
              >
                <RichDisplayName name={node.author_alias} emojiSize={14} />
              </button>
              {(node.author_kyc === 'VERIFIED' || node.author_org_verified) && (
                <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                  <VerifiedBadge size={13} isOrg={Boolean(node.author_org_verified)} />
                </span>
              )}
              {node.author_affiliated_org && (
                <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                  <AffiliateBadge org={node.author_affiliated_org} size={13} />
                </span>
              )}
              <button
                type="button"
                className="link-inline muted"
                style={{ fontSize: 13, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProfile(node.author_username);
                }}
              >
                @{node.author_username}
              </button>
            </div>
            <div className="row" style={{ gap: 4, flexShrink: 0, position: 'relative' }} onClick={(e) => e.stopPropagation()}>
              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {formatRelativeTime(node.created_at)}
              </span>
              {canDelete && (
                <>
                  <button
                    type="button"
                    aria-label="Reply options"
                    onClick={() => {
                      setMenuOpen((v) => !v);
                      setConfirmDelete(false);
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--ink-muted)',
                      padding: 3,
                      borderRadius: '50%',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MoreVertical size={14} />
                  </button>
                  {menuOpen && (
                    <div
                      role="menu"
                      style={{
                        position: 'absolute',
                        top: 24,
                        right: 0,
                        zIndex: 25,
                        minWidth: 158,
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
                        onClick={async () => {
                          if (!confirmDelete) {
                            setConfirmDelete(true);
                            return;
                          }
                          setMenuOpen(false);
                          setConfirmDelete(false);
                          await onDeleteComment(node.id);
                        }}
                        style={{
                          width: '100%',
                          border: 'none',
                          background: confirmDelete ? 'var(--sos-crimson-bg)' : 'transparent',
                          padding: '10px 12px',
                          textAlign: 'left',
                          fontSize: 13,
                          fontWeight: 600,
                          color: 'var(--sos-crimson)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={13} /> {confirmDelete ? 'Confirm delete?' : 'Delete reply'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {!isSelfReply && (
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
          )}

          {node.content && (
            <p className="post-body" style={{ margin: '6px 0 6px', fontSize: 14.5 }}>
              <RichPostText
                text={node.content}
                onOpenProfile={onOpenProfile}
                onClickHashtag={onClickHashtag}
              />
            </p>
          )}
          {node.media_items && node.media_items.length > 0 && (
            <div style={{ margin: '6px 0 6px' }} onClick={(e) => e.stopPropagation()}>
              <PostMediaGrid items={node.media_items} />
            </div>
          )}
          {node.poll && (
            <div style={{ margin: '6px 0 6px' }} onClick={(e) => e.stopPropagation()}>
              <PollCard
                postId={node.id}
                poll={node.poll}
                voteUrl={`/api/comments/${encodeURIComponent(node.id)}/vote`}
              />
            </div>
          )}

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
              className={`post-action-btn ${node.reposted_by_me ? 'active-repost' : ''}`}
              aria-label="Repost or quote reply"
              onClick={() => setRepostSheetOpen(true)}
            >
              <Repeat2 size={15} />
              {(node.reposts_count ?? 0) > 0 && <span>{node.reposts_count}</span>}
            </button>
            <RepostSheet
              open={repostSheetOpen}
              reposted={Boolean(node.reposted_by_me)}
              onClose={() => setRepostSheetOpen(false)}
              onRepost={() => onRepostComment(node.id)}
              onQuote={() => onQuoteComment?.(node)}
            />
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
              style={{ marginTop: 8, marginBottom: 4, alignItems: 'flex-end' }}
              onClick={(e) => e.stopPropagation()}
            >
              <textarea
                className="chat-textarea"
                rows={1}
                style={{ minHeight: 38, padding: '8px 14px', fontSize: 16 }}
                placeholder={`Reply to @${node.author_username}…`}
                autoComplete="off"
                enterKeyHint="enter"
                value={draft}
                onChange={(e) => {
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  const next = Math.min(el.scrollHeight, 120);
                  el.style.height = `${next}px`;
                  el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden';
                  setDraft(el.value);
                }}
                autoFocus
              />
              <button type="button" className="btn btn-safe btn-sm" style={{ borderRadius: 999 }} disabled={busy || !draft.trim()} onClick={submit}>
                Reply
              </button>
            </div>
          )}
        </div>
      </div>

      {hasChildren && !collapsed && (
        <div>
          {node.children.map((child, idx) => (
            <XReplyRow
              key={child.id}
              node={child}
              parentUsername={node.author_username}
              depth={depth + 1}
              alignedToParent={nextChildAligned && idx === 0}
              currentUserId={currentUserId}
              postAuthorId={postAuthorId}
              replyingToId={replyingToId}
              onStartReply={onStartReply}
              onExpandReply={onExpandReply}
              onSubmitReply={onSubmitReply}
              onLikeComment={onLikeComment}
              onRepostComment={onRepostComment}
              onQuoteComment={onQuoteComment}
              onBookmarkComment={onBookmarkComment}
              onDeleteComment={onDeleteComment}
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
  onQuoteComment?: (comment: PostComment) => void;
  onClickHashtag?: (tag: string) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onOpenAnalytics?: (postId: string) => void;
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
  onQuoteComment,
  onClickHashtag,
  onRequestSubscribe: _onRequestSubscribe,
  onReportUser,
  onToast,
  onOpenAnalytics,
}: PostDetailViewProps) {
  const [post, setPost] = useState<FeedPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [collabSheetOpen, setCollabSheetOpen] = useState(false);
  const postMenuRef = useRef<HTMLDivElement | null>(null);
  const [repostMenuOpen, setRepostMenuOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyExpanded, setReplyExpanded] = useState(false);
  const [replyAccountMenuOpen, setReplyAccountMenuOpen] = useState(false);
  const [savedAccounts] = useState<SavedAccount[]>(() => getSavedAccounts());
  const [replyAsAccount, setReplyAsAccount] = useState<SavedAccount | null>(null);
  const [replyMedia, setReplyMedia] = useState<PostMediaItem[]>([]);
  const [scanningReplyMedia, setScanningReplyMedia] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showReplyPollBuilder, setShowReplyPollBuilder] = useState(false);
  const [replyPollOptions, setReplyPollOptions] = useState<string[]>(['', '']);
  const [replyPollDuration, setReplyPollDuration] = useState<number>(24);
  const [showReplyScheduleSheet, setShowReplyScheduleSheet] = useState(false);
  const [replyScheduledFor, setReplyScheduledFor] = useState<string | null>(null);
  const [replyRepeatRule, setReplyRepeatRule] = useState<RepeatRule>('once');
  const [replyTrigger, setReplyTrigger] = useState<ActiveTrigger | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replyPhotoRef = useRef<HTMLInputElement | null>(null);
  const replyVideoRef = useRef<HTMLInputElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(() => {
    if (initialReplyId) return initialReplyId;
    const params = new URLSearchParams(window.location.search);
    return params.get('reply');
  });
  const focusedReplyRef = useRef<HTMLElement | null>(null);
  const canShowPostLinkPreview = Boolean(
    post &&
      post.link_preview?.kind !== 'suppressed' &&
      post.link_preview?.kind !== 'market_chart' &&
      !(post.media_items && post.media_items.length > 0) &&
      !post.media_url
  );
  const postLinkPreviewActive = useLinkPreviewActive(
    post?.link_preview?.kind === 'link' ? post.link_preview : null,
    post?.content,
    canShowPostLinkPreview
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (focusedReplyId) {
      params.set('reply', focusedReplyId);
    } else {
      params.delete('reply');
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [focusedReplyId]);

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
    apiRequest(`/api/posts/${encodeURIComponent(postId)}/track-event`, {
      method: 'POST',
      body: { event: 'detail_expand' },
    }).catch(() => {});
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
      setReplyMedia([]);
      setShowGifPicker(false);
      setReplyingToId(null);
    } else {
      onBack();
    }
  };

  const handleExpandReply = (id: string) => {
    setFocusedReplyId(id);
    setReplyingToId(null);
    setReplyDraft('');
    setReplyMedia([]);
    setShowGifPicker(false);
  };

  const handleSelectReplyPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remaining = 4 - replyMedia.length;
    if (remaining <= 0) {
      onToast('You can attach up to 4 media items per reply.', true);
      return;
    }
    setScanningReplyMedia(true);
    const accepted: PostMediaItem[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        if (file.type === 'image/gif') {
          if (file.size > 5 * 1024 * 1024) {
            onToast('GIF must be under 5 MB.', true);
            continue;
          }
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Unable to read GIF.'));
            reader.readAsDataURL(file);
          });
          accepted.push({ type: 'image', url: dataUrl });
        } else {
          const res = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1280 });
          if (!res.ok || !res.dataUrl) {
            onToast(res.error || 'Image blocked by SynthID/AI detector.', true);
            continue;
          }
          accepted.push({ type: 'image', url: res.dataUrl });
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to attach photo.', true);
      }
    }
    setScanningReplyMedia(false);
    if (accepted.length > 0) {
      setReplyMedia((prev) => [...prev, ...accepted].slice(0, 4));
      setShowGifPicker(false);
    }
  };

  const handleSelectReplyVideos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remaining = 4 - replyMedia.length;
    if (remaining <= 0) {
      onToast('You can attach up to 4 media items per reply.', true);
      return;
    }
    setScanningReplyMedia(true);
    const accepted: PostMediaItem[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        const res = await analyzeAndPrepareVideo(file);
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Video blocked by SynthID/AI detector.', true);
          continue;
        }
        accepted.push({ type: 'video', url: res.dataUrl });
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to attach video.', true);
      }
    }
    setScanningReplyMedia(false);
    if (accepted.length > 0) {
      setReplyMedia((prev) => [...prev, ...accepted].slice(0, 4));
      setShowGifPicker(false);
    }
  };

  const handleReplyFocal = async () => {
    const cleanPollOpts = showReplyPollBuilder ? replyPollOptions.map((o) => o.trim()).filter(Boolean) : [];
    const hasValidPoll = showReplyPollBuilder && cleanPollOpts.length >= 2;
    if ((!replyDraft.trim() && replyMedia.length === 0 && !hasValidPoll) || submitting || scanningReplyMedia) return;
    setSubmitting(true);
    try {
      const sendAsAccount = async (url: string, bodyPayload: unknown) => {
        if (replyAsAccount && replyAsAccount.id !== currentUser.id) {
          let acctToken = await getAccountAccessToken(replyAsAccount.id);
          if (!acctToken) {
            throw new Error(`Session expired for @${replyAsAccount.username}. Switch to that account to sign in again.`);
          }
          const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
          let resp = await fetch(`${apiBase}${url}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${acctToken}`,
            },
            body: JSON.stringify(bodyPayload),
          });
          if (resp.status === 401) {
            acctToken = await refreshAccountAccessToken(replyAsAccount.id);
            if (acctToken) {
              resp = await fetch(`${apiBase}${url}`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${acctToken}`,
                },
                body: JSON.stringify(bodyPayload),
              });
            }
          }
          if (!resp.ok) {
            const errData = (await resp.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error || 'Failed to post reply.');
          }
          return true;
        }
        await apiRequest(url, { method: 'POST', body: bodyPayload });
        return false;
      };

      if (replyScheduledFor) {
        const draftPayload = {
          status: 'SCHEDULED',
          content: replyDraft.trim(),
          mediaItems: replyMedia,
          poll: hasValidPoll ? { options: cleanPollOpts, durationHours: replyPollDuration } : null,
          replyToPostId: postId,
          replyToUsername: post?.author_username || null,
          scheduledFor: replyScheduledFor,
          repeatRule: replyRepeatRule,
        };
        await sendAsAccount('/api/drafts', draftPayload);
        const whenStr = new Date(replyScheduledFor).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
        onToast(
          replyAsAccount && replyAsAccount.id !== currentUser.id
            ? `Scheduled reply as @${replyAsAccount.username} for ${whenStr}`
            : `Reply scheduled for ${whenStr}`
        );
      } else {
        const payload = {
          content: replyDraft.trim(),
          parentCommentId: focusedNode ? focusedNode.id : null,
          mediaItems: replyMedia,
          ...(hasValidPoll
            ? {
                poll: {
                  options: cleanPollOpts.map((label) => ({ label })),
                  durationHours: replyPollDuration,
                },
              }
            : {}),
        };
        const switched = await sendAsAccount(`/api/posts/${postId}/comments`, payload);
        if (switched && replyAsAccount) {
          onToast(`Replied as @${replyAsAccount.username}`);
        }
        const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
        setComments(cRes.comments);
      }
      setReplyDraft('');
      setReplyMedia([]);
      setShowGifPicker(false);
      setShowReplyPollBuilder(false);
      setReplyPollOptions(['', '']);
      setReplyPollDuration(24);
      setReplyScheduledFor(null);
      setReplyRepeatRule('once');
      setReplyExpanded(false);
      setReplyAccountMenuOpen(false);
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

  const handleRepostComment = async (commentId: string) => {
    const res = await apiRequest<{ reposted: boolean }>(`/api/comments/${commentId}/repost`, { method: 'POST' });
    const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
    setComments(cRes.comments);
    onToast(res.reposted ? 'Reply reposted to your feed.' : 'Repost removed.');
  };

  const handleBookmarkComment = async (commentId: string) => {
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/comments/${commentId}/bookmark`, { method: 'POST' });
    const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
    setComments(cRes.comments);
    onToast(res.bookmarked ? 'Reply saved to Bookmarks.' : 'Reply removed from Bookmarks.');
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await apiRequest(`/api/comments/${commentId}`, { method: 'DELETE' });
      if (focusedNode && focusedNode.id === commentId) {
        setFocusedReplyId(focusedNode.parent_comment_id || null);
      }
      const cRes = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${postId}/comments`);
      setComments(cRes.comments);
      onToast('Reply deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete reply.', true);
    }
  };

  const handleShareComment = async (node: CommentTreeNode) => {
    const url = `${getPublicOrigin()}/?post=${encodeURIComponent(postId)}&reply=${encodeURIComponent(node.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Reply by @${node.author_username} on Boo`,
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
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.liked_by_me;
      return { ...p, liked_by_me: next, likes_count: Math.max(0, (p.likes_count || 0) + (next ? 1 : -1)) };
    };
    setPost((prev) => (prev ? toggle(prev) : prev));
    try {
      await apiRequest(`/api/posts/${post.id}/like`, { method: 'POST' });
    } catch {
      setPost((prev) => (prev ? toggle(prev) : prev));
    }
  };

  const handleRepost = async () => {
    if (!post) return;
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.reposted_by_me;
      nextState = next;
      return { ...p, reposted_by_me: next, reposts_count: Math.max(0, (p.reposts_count || 0) + (next ? 1 : -1)) };
    };
    setPost((prev) => (prev ? toggle(prev) : prev));
    onToast(nextState ? 'Reposted to your profile.' : 'Repost removed.');
    try {
      await apiRequest<{ reposted: boolean }>(`/api/posts/${post.id}/repost`, { method: 'POST' });
    } catch {
      setPost((prev) => (prev ? toggle(prev) : prev));
    }
  };

  const handleBookmark = async () => {
    if (!post) return;
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.bookmarked_by_me;
      nextState = next;
      return { ...p, bookmarked_by_me: next, bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (next ? 1 : -1)) };
    };
    setPost((prev) => (prev ? toggle(prev) : prev));
    onToast(nextState ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, { method: 'POST' });
    } catch {
      setPost((prev) => (prev ? toggle(prev) : prev));
    }
  };

  const formatFullTimestamp = (iso: string) =>
    `${new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${new Date(iso).toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const focusedParentUsername = focusedNode
    ? (ancestorReplies.length > 0 ? ancestorReplies[ancestorReplies.length - 1].author_username : post?.author_username || '')
    : '';

  return (
    <div style={{ paddingBottom: 110 }}>
      {/* Sticky X-style Post / Reply Header */}
      <div
        className="row"
        style={{
          paddingTop: 'calc(var(--safe-top, 0px) + 10px)',
          paddingBottom: 10,
          paddingLeft: 12,
          paddingRight: 12,
          borderBottom: '1px solid var(--border-hairline)',
          background: 'var(--bg-canvas)',
          position: 'sticky',
          top: 0,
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
        <div aria-busy="true" aria-label="Loading post" style={{ padding: '14px 16px' }}>
          <div className="row" style={{ gap: 10, marginBottom: 14 }}>
            <div className="boo-skeleton" style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0 }} />
            <div>
              <div className="boo-skeleton" style={{ width: 112, height: 15, borderRadius: 6, marginBottom: 6 }} />
              <div className="boo-skeleton" style={{ width: 78, height: 12, borderRadius: 6 }} />
            </div>
          </div>
          <div className="boo-skeleton" style={{ width: '96%', height: 15, borderRadius: 6, marginBottom: 8 }} />
          <div className="boo-skeleton" style={{ width: '82%', height: 15, borderRadius: 6, marginBottom: 14 }} />
          <div className="boo-skeleton" style={{ width: '100%', height: 240, borderRadius: 14, marginBottom: 14 }} />
          <div className="boo-skeleton" style={{ width: 156, height: 12, borderRadius: 6, marginBottom: 14 }} />
          <div style={{ display: 'flex', justifyContent: 'space-around', padding: '12px 0', borderTop: '1px solid var(--border-hairline)', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="boo-skeleton" style={{ width: 32, height: 16, borderRadius: 999 }} />
            <div className="boo-skeleton" style={{ width: 32, height: 16, borderRadius: 999 }} />
            <div className="boo-skeleton" style={{ width: 32, height: 16, borderRadius: 999 }} />
            <div className="boo-skeleton" style={{ width: 32, height: 16, borderRadius: 999 }} />
          </div>
        </div>
      ) : focusedNode ? (
        <>
          {/* Parent Post with full media & vertical connecting line down into the expanded Reply */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setFocusedReplyId(null)}
            style={{ display: 'flex', gap: 11, padding: '14px 16px 4px', cursor: 'pointer' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 38, flexShrink: 0 }}>
              <Avatar name={post.author_alias} avatarUrl={post.author_avatar} size={38} />
              <div style={{ width: 2, flex: 1, minHeight: 22, background: 'var(--border-strong)', marginTop: 6, borderRadius: 2 }} />
            </div>
            <div style={{ flex: 1, minWidth: 0, paddingBottom: 12 }}>
              <div className="row" style={{ gap: 5, flexWrap: 'nowrap', minWidth: 0, overflow: 'hidden' }}>
                <strong style={{ fontSize: 14.5, flexShrink: 0, whiteSpace: 'nowrap' }}>
                  <RichDisplayName name={post.author_alias} emojiSize={15} />
                </strong>
                {(post.author_kyc === 'VERIFIED' || post.author_org_verified) && (
                  <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                    <VerifiedBadge size={13} isOrg={Boolean(post.author_org_verified)} />
                  </span>
                )}
                {post.author_affiliated_org && (
                  <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                    <AffiliateBadge org={post.author_affiliated_org} size={13} />
                  </span>
                )}
                <span className="muted" style={{ fontSize: 13, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  @{post.author_username}
                </span>
                <span className="muted" style={{ fontSize: 13, flexShrink: 0, whiteSpace: 'nowrap' }}>
                  · {formatRelativeTime(post.created_at)}
                </span>
              </div>
              {(() => {
                const parentText = postLinkPreviewActive ? stripFirstExternalUrl(post.content) : post.content;
                return parentText ? (
                  <p className="post-body" style={{ margin: '4px 0 0', fontSize: 14.5 }}>
                    <RichPostText text={parentText} sourcePost={post} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
                  </p>
                ) : null;
              })()}
              {(() => {
                const mc = post.link_preview?.kind === 'market_chart' ? post.link_preview : null;
                if (mc?.mode === 'suppressed') return null;
                const firstCashtag = mc?.symbol || extractFirstCashtag(post.content);
                return firstCashtag ? (
                  <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                    <CashtagInlineCard
                      symbol={firstCashtag}
                      compact={mc?.mode !== 'chart'}
                      cardSurface={mc?.mode === 'chart'}
                    />
                  </div>
                ) : null;
              })()}
              {((post.media_items && post.media_items.length > 0) || Boolean(post.media_url)) && (
                <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                  <PostMediaGrid
                    items={post.media_items}
                    fallbackUrl={post.media_url}
                    layout={post.media_layout || 'grid'}
                    protectedMedia={Boolean(post.subscribers_only)}
                    sensitivity={post.media_sensitivity}
                    postMeta={{
                      id: post.id,
                      author_alias: post.author_alias,
                      author_username: post.author_username,
                      author_avatar: post.author_avatar,
                      author_kyc: post.author_kyc,
                      author_org_verified: post.author_org_verified,
                      author_affiliated_org: post.author_affiliated_org,
                      content: post.content,
                      comments_count: post.comments_count ?? comments.length,
                      reposts_count: post.reposts_count,
                      quotes_count: post.quotes_count,
                      likes_count: post.likes_count,
                      liked_by_me: post.liked_by_me,
                      reposted_by_me: post.reposted_by_me,
                      bookmarked_by_me: post.bookmarked_by_me,
                      current_user_avatar: currentUser.avatar_url,
                      current_user_alias: currentUser.display_alias,
                      onOpenProfile: () => onOpenProfile(post.author_username),
                      onReply: () => setReplyExpanded(true),
                      onRepost: () => void handleRepost(),
                      onLike: () => void handleLikePost(),
                      onBookmark: () => void handleBookmark(),
                      onShare: () => onSharePost(post),
                      onReport: onReportUser
                        ? () =>
                            onReportUser({
                              id: post.author_id,
                              username: post.author_username,
                              display_alias: post.author_alias,
                              postId: post.id,
                              kind: 'post',
                            })
                        : undefined,
                      onReplySubmitted: () => void loadAll(),
                    }}
                  />
                </div>
              )}
              {post.link_preview?.kind !== 'suppressed' &&
                post.link_preview?.kind !== 'market_chart' &&
                !(post.media_items && post.media_items.length > 0) &&
                !post.media_url && (
                  <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                    <LinkPreviewCard
                      preview={post.link_preview?.kind === 'link' ? post.link_preview : undefined}
                      text={post.content}
                      sourcePost={post}
                    />
                  </div>
                )}
            </div>
          </div>

          {/* Any Intermediate Ancestor Replies with continuous thread line & media */}
          {ancestorReplies.map((anc) => (
            <div
              key={anc.id}
              role="button"
              tabIndex={0}
              onClick={() => handleExpandReply(anc.id)}
              style={{ display: 'flex', gap: 11, padding: '4px 16px', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 38, flexShrink: 0 }}>
                <Avatar name={anc.author_alias} avatarUrl={anc.author_avatar} size={38} />
                <div style={{ width: 2, flex: 1, minHeight: 22, background: 'var(--border-strong)', marginTop: 6, borderRadius: 2 }} />
              </div>
              <div style={{ flex: 1, minWidth: 0, paddingBottom: 10 }}>
                <div className="row" style={{ gap: 5, flexWrap: 'nowrap', minWidth: 0, overflow: 'hidden' }}>
                  <strong style={{ fontSize: 14.5, flexShrink: 0, whiteSpace: 'nowrap' }}>{anc.author_alias}</strong>
                  {(anc.author_kyc === 'VERIFIED' || anc.author_org_verified) && (
                    <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                      <VerifiedBadge size={13} isOrg={Boolean(anc.author_org_verified)} />
                    </span>
                  )}
                  {anc.author_affiliated_org && (
                    <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                      <AffiliateBadge org={anc.author_affiliated_org} size={13} />
                    </span>
                  )}
                  <span className="muted" style={{ fontSize: 13, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    @{anc.author_username}
                  </span>
                  <span className="muted" style={{ fontSize: 13, flexShrink: 0, whiteSpace: 'nowrap' }}>
                    · {formatRelativeTime(anc.created_at)}
                  </span>
                </div>
                {anc.content && (
                  <p className="post-body" style={{ margin: '4px 0 0', fontSize: 14.5 }}>
                    <RichPostText text={anc.content} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
                  </p>
                )}
                {anc.media_items && anc.media_items.length > 0 && (
                  <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                    <PostMediaGrid items={anc.media_items} />
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Expanded Focal Reply Card (Full X/Twitter Post Style — pinned to top of viewport) */}
          <article
            ref={focusedReplyRef}
            style={{
              padding: '14px 16px 12px',
              borderBottom: '1px solid var(--border-hairline)',
              scrollMarginTop: 58,
            }}
          >
            <div className="row-between" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 11, minWidth: 0 }}>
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
                    {(focusedNode.author_kyc === 'VERIFIED' || focusedNode.author_org_verified) && (
                      <VerifiedBadge size={14} isOrg={Boolean(focusedNode.author_org_verified)} />
                    )}
                    {focusedNode.author_affiliated_org && (
                      <AffiliateBadge org={focusedNode.author_affiliated_org} size={14} />
                    )}
                  </div>
                  <button
                    type="button"
                    className="link-inline muted"
                    style={{ fontSize: 13.5 }}
                    onClick={() => onOpenProfile(focusedNode.author_username)}
                  >
                    @{focusedNode.author_username}
                  </button>
                </div>
              </div>
              {(focusedNode.author_id === currentUser.id || post.author_id === currentUser.id) && (
                <div ref={postMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label="Reply options"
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
                        minWidth: 170,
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
                        onClick={async () => {
                          if (!confirmDeletePost) {
                            setConfirmDeletePost(true);
                            return;
                          }
                          setPostMenuOpen(false);
                          setConfirmDeletePost(false);
                          await handleDeleteComment(focusedNode.id);
                        }}
                        style={{
                          width: '100%',
                          border: 'none',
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
                        <Trash2 size={14} /> {confirmDeletePost ? 'Confirm delete?' : 'Delete reply'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {focusedParentUsername && (
              <div className="muted" style={{ fontSize: 13, marginTop: 10 }}>
                Replying to{' '}
                <button type="button" className="link-inline" style={{ color: 'var(--safe-emerald)' }} onClick={() => onOpenProfile(focusedParentUsername)}>
                  @{focusedParentUsername}
                </button>
              </div>
            )}

            {focusedNode.content && (
              <p style={{ margin: '10px 0 12px', fontSize: 16.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                <RichPostText text={focusedNode.content} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
              </p>
            )}
            {focusedNode.media_items && focusedNode.media_items.length > 0 && (
              <div style={{ margin: '8px 0 12px' }}>
                <PostMediaGrid items={focusedNode.media_items} />
              </div>
            )}

            <div className="row-wrap muted" style={{ fontSize: 13.5, gap: 6, paddingBottom: 12, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">{formatFullTimestamp(focusedNode.created_at)}</span>
              <span>·</span>
              <span className="tabular">
                <strong style={{ color: 'var(--ink-primary)' }}>{formatCompactNumber(focusedNode.views_count ?? 1)}</strong> Views
              </span>
            </div>

            <div className="row-between" style={{ paddingTop: 10, paddingBottom: 2 }}>
              <button
                type="button"
                className="post-action-btn"
                aria-label="Reply"
                style={{ gap: 6 }}
                onClick={() => document.getElementById('input-x-reply')?.focus()}
              >
                <MessageCircle size={18} />
                <span className="tabular" style={{ fontSize: 13.5 }}>{formatCompactNumber(focusedNode.children.length)}</span>
              </button>
              <button
                type="button"
                className={`post-action-btn ${focusedNode.liked_by_me ? 'active-like' : ''}`}
                aria-label="Like reply"
                style={{ gap: 6 }}
                onClick={() => handleLikeComment(focusedNode.id)}
              >
                <Heart size={18} fill={focusedNode.liked_by_me ? 'currentColor' : 'none'} />
                <span className="tabular" style={{ fontSize: 13.5 }}>{formatCompactNumber(focusedNode.likes_count)}</span>
              </button>
              <button
                type="button"
                className="post-action-btn"
                aria-label={focusedNode.bookmarked_by_me ? 'Remove reply bookmark' : 'Bookmark reply'}
                style={{ gap: 6, ...(focusedNode.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : {}) }}
                onClick={() => handleBookmarkComment(focusedNode.id)}
              >
                <Bookmark size={17} fill={focusedNode.bookmarked_by_me ? 'currentColor' : 'none'} />
                <span className="tabular" style={{ fontSize: 13.5 }}>{formatCompactNumber(focusedNode.bookmarks_count ?? 0)}</span>
              </button>
              <button type="button" className="post-action-btn" aria-label="Share reply" onClick={() => handleShareComment(focusedNode)}>
                <Share2 size={17} />
              </button>
            </div>
          </article>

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
                currentUserId={currentUser.id}
                postAuthorId={post.author_id}
                replyingToId={replyingToId}
                onStartReply={setReplyingToId}
                onExpandReply={handleExpandReply}
                onSubmitReply={handleNestedReply}
                onLikeComment={handleLikeComment}
                onRepostComment={handleRepostComment}
                onQuoteComment={(node) => onQuoteComment?.(node)}
                onBookmarkComment={handleBookmarkComment}
                onDeleteComment={handleDeleteComment}
                onShareComment={handleShareComment}
                onOpenProfile={onOpenProfile}
                onClickHashtag={onClickHashtag}
              />
            ))
          )}
        </>
      ) : (
        <>
          {/* Focal X-style Post (or Deleted Post Tombstone) */}
          {post.is_deleted ? (
            <article style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
              <div
                style={{
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 'var(--radius-md)',
                  padding: '13px 16px',
                  fontSize: 14,
                  color: 'var(--ink-secondary)',
                }}
              >
                This post was deleted by the post author.
              </div>
            </article>
          ) : (
          <article style={{ padding: '16px 16px 12px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="row-between" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 11, minWidth: 0 }}>
                {(() => {
                  const detailParticipants: CollabAvatarUser[] =
                    post.post_type === 'COLLAB' && (post.collaborators?.length || post.collab_user_id)
                      ? [
                          {
                            id: post.author_id,
                            username: post.author_username,
                            display_alias: post.author_alias,
                            avatar_url: post.author_avatar,
                            avatar_shape: post.author_avatar_shape,
                            kyc_status: post.author_kyc,
                            org_verified: Boolean(post.author_org_verified),
                            affiliated_org: post.author_affiliated_org || null,
                            is_following: Boolean(post.author_is_following),
                          },
                          ...(post.collaborators && post.collaborators.length > 0
                            ? post.collaborators
                            : post.collab_user_id
                              ? [
                                  {
                                    id: post.collab_user_id,
                                    username: post.collab_username || '',
                                    display_alias: post.collab_alias || '',
                                    avatar_url: post.collab_avatar || undefined,
                                    kyc_status: post.collab_kyc || undefined,
                                  },
                                ]
                              : []),
                        ]
                      : [];
                  return detailParticipants.length > 1 ? (
                    <>
                      <CollabAvatarStack
                        size={44}
                        participants={detailParticipants}
                        onClick={() => setCollabSheetOpen(true)}
                      />
                      <CollabParticipantsSheet
                        open={collabSheetOpen}
                        participants={detailParticipants}
                        currentUserId={currentUser.id}
                        onClose={() => setCollabSheetOpen(false)}
                        onOpenProfile={onOpenProfile}
                      />
                    </>
                  ) : (
                    <Avatar name={post.author_alias} avatarUrl={post.author_avatar} size={44} onClick={() => onOpenProfile(post.author_username)} />
                  );
                })()}
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 5 }}>
                    <button type="button" className="author-name-btn" style={{ fontSize: 15 }} onClick={() => onOpenProfile(post.author_username)}>
                      <RichDisplayName name={post.author_alias} emojiSize={16} />
                    </button>
                    {(post.author_kyc === 'VERIFIED' || post.author_org_verified) && (
                      <VerifiedBadge size={14} isOrg={Boolean(post.author_org_verified)} />
                    )}
                    {post.author_affiliated_org && <AffiliateBadge org={post.author_affiliated_org} size={14} />}
                  </div>
                  <button
                    type="button"
                    className="link-inline muted"
                    style={{ fontSize: 13.5 }}
                    onClick={() => onOpenProfile(post.author_username)}
                  >
                    @{post.author_username}
                  </button>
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

            {post.post_type === 'COLLAB' && (post.collaborators?.length || post.collab_user_id) && (() => {
              const extraCollabs =
                post.collaborators && post.collaborators.length > 0
                  ? post.collaborators
                  : post.collab_user_id
                    ? [{ id: post.collab_user_id, username: post.collab_username || '' }]
                    : [];
              if (extraCollabs.length === 0) return null;
              return (
                <div className="collab-strip" style={{ marginTop: 10 }}>
                  <Users size={12} />
                  <span>
                    <button
                      type="button"
                      className="link-inline"
                      style={{ color: 'inherit' }}
                      onClick={() => onOpenProfile(post.author_username || post.author_id)}
                    >
                      @{post.author_username}
                    </button>
                    {' and '}
                    {extraCollabs.length === 1 ? (
                      <button
                        type="button"
                        className="link-inline"
                        style={{ color: 'inherit' }}
                        onClick={() => onOpenProfile(extraCollabs[0].username || extraCollabs[0].id)}
                      >
                        @{extraCollabs[0].username}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="link-inline"
                        style={{ color: 'inherit' }}
                        onClick={() => setCollabSheetOpen(true)}
                      >
                        {extraCollabs.length} others
                      </button>
                    )}
                  </span>
                </div>
              );
            })()}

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
                    Exclusive post
                  </div>
                  <div className="muted" style={{ fontSize: 13, lineHeight: 1.45 }}>
                    Creator Subscriptions are moving to Creator Studio and will be available soon.
                  </div>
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

                {(() => {
                  const mainText = postLinkPreviewActive ? stripFirstExternalUrl(post.content) : post.content;
                  return mainText ? (
                    <p style={{ margin: '12px 0 10px', fontSize: 16.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      <RichPostText
                        text={mainText}
                        sourcePost={post}
                        onOpenProfile={onOpenProfile}
                        onClickHashtag={onClickHashtag}
                      />
                    </p>
                  ) : (
                    <div style={{ height: 10 }} />
                  );
                })()}

                {(() => {
                  const mc = post.link_preview?.kind === 'market_chart' ? post.link_preview : null;
                  if (mc?.mode === 'suppressed') return null;
                  const firstCashtag = mc?.symbol || extractFirstCashtag(post.content);
                  return firstCashtag ? (
                    <div style={{ marginBottom: 10 }}>
                      <CashtagInlineCard
                        symbol={firstCashtag}
                        compact={mc?.mode !== 'chart'}
                        cardSurface={mc?.mode === 'chart'}
                      />
                    </div>
                  ) : null;
                })()}

                {post.link_preview?.kind !== 'suppressed' &&
                  post.link_preview?.kind !== 'market_chart' &&
                  !(post.media_items && post.media_items.length > 0) &&
                  !post.media_url && (
                    <div style={{ marginBottom: 10 }}>
                      <LinkPreviewCard
                        preview={post.link_preview?.kind === 'link' ? post.link_preview : undefined}
                        text={post.content}
                        sourcePost={post}
                      />
                    </div>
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
                    sensitivity={post.media_sensitivity}
                    postMeta={{
                      id: post.id,
                      author_alias: post.author_alias,
                      author_username: post.author_username,
                      author_avatar: post.author_avatar,
                      content: post.content,
                      comments_count: comments.length,
                      reposts_count: post.reposts_count,
                      quotes_count: post.quotes_count,
                      likes_count: post.likes_count,
                      liked_by_me: post.liked_by_me,
                      reposted_by_me: post.reposted_by_me,
                      bookmarked_by_me: post.bookmarked_by_me,
                      onOpenProfile: () => onOpenProfile(post.author_username),
                      onReply: () => document.getElementById('input-x-reply')?.focus(),
                      onRepost: handleRepost,
                      onLike: handleLikePost,
                      onBookmark: handleBookmark,
                      onShare: () => onSharePost(post),
                    }}
                  />
                  {post.poll && (
                    <PollCard
                      postId={post.id}
                      poll={post.poll}
                      onVoted={(nextPoll) => setPost((prev) => (prev ? { ...prev, poll: nextPoll } : prev))}
                      onToast={onToast}
                    />
                  )}
                  {post.quoted_post && (
                    <QuotedPostEmbed
                      quoted={post.quoted_post}
                      onOpenPost={onOpenPost}
                      onOpenProfile={onOpenProfile}
                      onClickHashtag={onClickHashtag}
                    />
                  )}
                  {(post.quoted_comment || post.original_comment) && (() => {
                    const qc = post.quoted_comment || post.original_comment!;
                    return (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenPost?.(qc.post_id)}
                        style={{
                          marginTop: 10,
                          border: '1px solid var(--border-hairline)',
                          borderRadius: 12,
                          padding: '10px 12px',
                          background: 'var(--bg-subtle)',
                          cursor: 'pointer',
                        }}
                      >
                        <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                          <Avatar name={qc.author_alias} avatarUrl={qc.author_avatar} size={18} />
                          <strong style={{ fontSize: 13 }}>
                            <RichDisplayName name={qc.author_alias} emojiSize={13} />
                          </strong>
                          <span className="muted" style={{ fontSize: 12.5 }}>@{qc.author_username}</span>
                          <span className="muted" style={{ fontSize: 11.5 }}>· Reply</span>
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--ink-primary)', lineHeight: 1.45 }}>
                          <RichPostText
                            text={qc.content || '[Media reply]'}
                            onOpenProfile={onOpenProfile}
                            onClickHashtag={onClickHashtag}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </>
            )}

            <PostDisclosureBar
              isAiGenerated={post.is_ai_generated}
              paidPartnership={post.paid_partnership}
            />
            {post.reply_policy && post.reply_policy !== 'everyone' && (
              <div
                style={{
                  marginTop: 6,
                  marginBottom: 8,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--safe-emerald)',
                }}
              >
                Who can reply: {getReplyPolicyLabel(post.reply_policy)}
              </div>
            )}

            <div className="row-wrap muted" style={{ fontSize: 13.5, gap: 6, paddingBottom: 12, borderBottom: '1px solid var(--border-hairline)' }}>
              <span className="tabular">{formatFullTimestamp(post.created_at)}</span>
              {post.edited_at && <span>· Edited</span>}
              <span>·</span>
              {post.author_id === currentUser.id && onOpenAnalytics ? (
                <button
                  type="button"
                  className="tabular"
                  onClick={() => onOpenAnalytics(post.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'inherit',
                    font: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <strong style={{ color: 'var(--ink-primary)' }}>{formatCompactNumber(post.views_count)}</strong> Views
                </button>
              ) : (
                <span className="tabular">
                  <strong style={{ color: 'var(--ink-primary)' }}>{formatCompactNumber(post.views_count)}</strong> Views
                </span>
              )}
              {post.location_tag && (
                <>
                  <span>·</span>
                  <span className="row" style={{ gap: 3 }}>
                    <MapPin size={12} /> {post.location_tag}
                  </span>
                </>
              )}
            </div>

            {/* Modern X-style Action Bar with Inline Counts */}
            <div className="row-between" style={{ paddingTop: 10, paddingBottom: 2 }}>
              <button
                type="button"
                className="post-action-btn"
                aria-label="Reply"
                style={{ gap: 6 }}
                onClick={() => document.getElementById('input-x-reply')?.focus()}
              >
                <MessageCircle size={18} />
                <span className="tabular" style={{ fontSize: 13.5 }}>{formatCompactNumber(comments.length)}</span>
              </button>
              <button
                type="button"
                className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`}
                aria-label="Repost or Quote"
                style={{ gap: 6 }}
                onClick={() => {
                  if (onQuotePost) {
                    setRepostMenuOpen(true);
                  } else {
                    handleRepost();
                  }
                }}
              >
                <Repeat2 size={19} />
                <span className="tabular" style={{ fontSize: 13.5 }}>
                  {formatCompactNumber(post.reposts_count + (post.quotes_count ?? 0))}
                </span>
              </button>
              <RepostSheet
                open={repostMenuOpen}
                reposted={Boolean(post.reposted_by_me)}
                onClose={() => setRepostMenuOpen(false)}
                onRepost={handleRepost}
                onQuote={() => onQuotePost?.(post)}
              />
              <button
                type="button"
                className={`post-action-btn ${post.liked_by_me ? 'active-like' : ''}`}
                aria-label="Like"
                style={{ gap: 6 }}
                onClick={handleLikePost}
              >
                <Heart size={18} fill={post.liked_by_me ? 'currentColor' : 'none'} />
                <span className="tabular" style={{ fontSize: 13.5 }}>{formatCompactNumber(post.likes_count)}</span>
              </button>
              <button
                type="button"
                className="post-action-btn"
                aria-label={post.bookmarked_by_me ? 'Remove bookmark' : 'Save post'}
                style={{ gap: 6, ...(post.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : {}) }}
                onClick={handleBookmark}
              >
                <Bookmark size={17} fill={post.bookmarked_by_me ? 'currentColor' : 'none'} />
                <span className="tabular" style={{ fontSize: 13.5 }}>{formatCompactNumber(post.bookmarks_count ?? 0)}</span>
              </button>
              <button type="button" className="post-action-btn" aria-label="Share post" onClick={() => onSharePost(post)}>
                <Share2 size={17} />
              </button>
            </div>
          </article>
          )}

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
                currentUserId={currentUser.id}
                postAuthorId={post.author_id}
                replyingToId={replyingToId}
                onStartReply={setReplyingToId}
                onExpandReply={handleExpandReply}
                onSubmitReply={handleNestedReply}
                onLikeComment={handleLikeComment}
                onRepostComment={handleRepostComment}
                onQuoteComment={(node) => onQuoteComment?.(node)}
                onBookmarkComment={handleBookmarkComment}
                onDeleteComment={handleDeleteComment}
                onShareComment={handleShareComment}
                onOpenProfile={onOpenProfile}
                onClickHashtag={onClickHashtag}
              />
            ))
          )}
        </>
      )}

      {/* Docked Bottom Reply Bar (X/Twitter Mobile Style with Photo, Video & GIFs) */}
      {!loading && post && !post.is_deleted && (
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            margin: '0 auto',
            maxWidth: 580,
            zIndex: 40,
            background: 'var(--bg-canvas)',
            borderTop: '1px solid var(--border-hairline)',
            padding: '8px 14px calc(10px + env(safe-area-inset-bottom))',
            boxShadow: '0 -4px 18px rgba(0, 0, 0, 0.06)',
          }}
        >
          <input
            ref={replyPhotoRef}
            type="file"
            accept="image/*,image/gif"
            multiple
            style={{ display: 'none' }}
            onChange={handleSelectReplyPhotos}
          />
          <input
            ref={replyVideoRef}
            type="file"
            accept="video/*"
            style={{ display: 'none' }}
            onChange={handleSelectReplyVideos}
          />

          {replyTrigger && (
            <div style={{ marginBottom: 8 }}>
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
          )}

          <GifPickerModal
            open={showGifPicker}
            onClose={() => setShowGifPicker(false)}
            onSelect={(choice) => {
              if (replyMedia.length >= 4) {
                onToast('You can attach up to 4 media items per reply.', true);
                return;
              }
              setReplyMedia((prev) => [...prev, { type: choice.type, url: choice.url }].slice(0, 4));
            }}
            onToast={onToast}
          />

          {scanningReplyMedia && (
            <div className="authenticity-status scanning" style={{ marginBottom: 6 }}>
              <Loader2 size={13} />
              <span>Verifying reply media…</span>
            </div>
          )}

          {/* Attached Reply Media Preview Strip */}
          {replyMedia.length > 0 && (
            <div className="row" style={{ gap: 8, marginBottom: 8, overflowX: 'auto', paddingBottom: 2 }}>
              {replyMedia.map((item, idx) => (
                <div
                  key={`reply-m-${idx}`}
                  style={{
                    position: 'relative',
                    width: 68,
                    height: 68,
                    borderRadius: 10,
                    overflow: 'hidden',
                    border: '1px solid var(--border-hairline)',
                    flexShrink: 0,
                    background: '#000000',
                  }}
                >
                  {item.type === 'video' ? (
                    <video src={item.url} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <img src={item.url} alt={`Attachment ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  )}
                  <button
                    type="button"
                    aria-label="Remove attachment"
                    onClick={() => setReplyMedia((prev) => prev.filter((_, i) => i !== idx))}
                    style={{
                      position: 'absolute',
                      top: 3,
                      right: 3,
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'rgba(14,17,22,0.8)',
                      color: '#FFFFFF',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {replyScheduledFor && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => setShowReplyScheduleSheet(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 999,
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--safe-emerald-bg)',
                  color: 'var(--safe-emerald)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <CalendarClock size={13} />
                <span>
                  Scheduled for{' '}
                  {new Date(replyScheduledFor).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </button>
              <button
                type="button"
                aria-label="Clear schedule"
                onClick={() => {
                  setReplyScheduledFor(null);
                  setReplyRepeatRule('once');
                }}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {showReplyPollBuilder && (
            <div
              style={{
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 14,
                padding: '10px 12px',
                marginBottom: 8,
              }}
            >
              <div className="row-between" style={{ marginBottom: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                  Reply Poll
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowReplyPollBuilder(false);
                    setReplyPollOptions(['', '']);
                    setReplyPollDuration(24);
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-secondary)',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Remove
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {replyPollOptions.map((opt, idx) => (
                  <div key={`reply-poll-opt-${idx}`} className="row" style={{ gap: 6 }}>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder={`Choice ${idx + 1}`}
                      value={opt}
                      onChange={(e) => {
                        const next = [...replyPollOptions];
                        next[idx] = e.target.value;
                        setReplyPollOptions(next);
                      }}
                      style={{
                        flex: 1,
                        height: 34,
                        borderRadius: 10,
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--bg-canvas)',
                        color: 'var(--ink-primary)',
                        padding: '0 10px',
                        fontSize: 13.5,
                        outline: 'none',
                      }}
                    />
                    {replyPollOptions.length > 2 && (
                      <button
                        type="button"
                        aria-label={`Remove choice ${idx + 1}`}
                        onClick={() => setReplyPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: '50%',
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--ink-secondary)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="row-between" style={{ marginTop: 8 }}>
                {replyPollOptions.length < 4 ? (
                  <button
                    type="button"
                    onClick={() => setReplyPollOptions((prev) => [...prev, ''])}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    <Plus size={14} />
                    <span>Add choice</span>
                  </button>
                ) : (
                  <span />
                )}
                <select
                  aria-label="Poll duration"
                  value={replyPollDuration}
                  onChange={(e) => setReplyPollDuration(Number(e.target.value))}
                  style={{
                    height: 28,
                    borderRadius: 8,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                    color: 'var(--ink-primary)',
                    fontSize: 12,
                    padding: '0 8px',
                  }}
                >
                  <option value={1}>1 hour</option>
                  <option value={6}>6 hours</option>
                  <option value={24}>1 day</option>
                  <option value={72}>3 days</option>
                  <option value={168}>7 days</option>
                </select>
              </div>
            </div>
          )}

          {(() => {
            const activeAuthor = replyAsAccount || {
              id: currentUser.id,
              username: currentUser.username,
              display_alias: currentUser.display_alias,
              avatar_url: currentUser.avatar_url || '',
              kyc_status: currentUser.kyc_status,
              org_verified: Boolean(currentUser.org_verified),
              affiliated_org: currentUser.affiliated_org || null,
              token: '',
            };
            const accountChoices: SavedAccount[] = [
              {
                id: currentUser.id,
                username: currentUser.username,
                display_alias: currentUser.display_alias,
                avatar_url: currentUser.avatar_url || '',
                kyc_status: currentUser.kyc_status,
                org_verified: Boolean(currentUser.org_verified),
                affiliated_org: currentUser.affiliated_org || null,
                token: '',
              },
              ...savedAccounts.filter((a) => a.id !== currentUser.id),
            ];
            const isExpanded = replyExpanded || replyDraft.trim().length > 0 || replyMedia.length > 0;

            return (
              <div style={{ position: 'relative' }}>
                {/* Floating Reply-As Account Switcher Popover (matches X inline switcher in Boo tonal theme) */}
                {replyAccountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Choose account to reply as"
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 10px)',
                      left: 0,
                      zIndex: 60,
                      width: 'min(290px, calc(100vw - 24px))',
                      maxHeight: '55vh',
                      overflowY: 'auto',
                      overflowX: 'hidden',
                      boxSizing: 'border-box',
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                      borderRadius: 18,
                      padding: '6px',
                      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.28)',
                    }}
                  >
                    {accountChoices.map((acct) => {
                      const selected = activeAuthor.id === acct.id;
                      return (
                        <button
                          key={acct.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => {
                            setReplyAsAccount(acct.id === currentUser.id ? null : acct);
                            setReplyAccountMenuOpen(false);
                          }}
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            border: 'none',
                            borderRadius: 12,
                            background: selected ? 'var(--bg-canvas)' : 'transparent',
                            color: 'var(--ink-primary)',
                            padding: '8px 10px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <div style={{ flexShrink: 0, display: 'inline-flex' }}>
                            <Avatar
                              name={acct.display_alias}
                              avatarUrl={acct.avatar_url}
                              size={34}
                              shape={acct.org_verified ? 'square' : undefined}
                            />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              className="row"
                              style={{ gap: 4, flexWrap: 'nowrap', minWidth: 0, overflow: 'hidden' }}
                            >
                              <span
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: 700,
                                  minWidth: 0,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {acct.display_alias}
                              </span>
                              {(acct.kyc_status === 'VERIFIED' || acct.org_verified) && (
                                <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                                  <VerifiedBadge size={13} isOrg={Boolean(acct.org_verified)} />
                                </span>
                              )}
                              {acct.affiliated_org && (
                                <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                                  <AffiliateBadge org={acct.affiliated_org} size={13} />
                                </span>
                              )}
                            </div>
                            <div
                              className="muted"
                              style={{
                                fontSize: 12,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              @{acct.username}
                            </div>
                          </div>
                          {selected && (
                            <CheckCircle2 size={18} style={{ color: 'var(--safe-emerald)', flexShrink: 0 }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Tonal Reply Container (zero heavy borders, collapses to pill / expands smoothly on focus) */}
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    borderRadius: isExpanded ? 20 : 999,
                    padding: isExpanded ? '10px 12px' : '6px 10px',
                    transition: 'border-radius 140ms ease',
                  }}
                >
                  <div className="row" style={{ alignItems: isExpanded ? 'flex-start' : 'center', gap: 10 }}>
                    <button
                      id="btn-reply-account-switcher"
                      type="button"
                      aria-label={`Replying as @${activeAuthor.username}. Tap to switch account`}
                      title={
                        accountChoices.length > 1
                          ? `Replying as @${activeAuthor.username} · Tap to switch`
                          : `Replying as @${activeAuthor.username}`
                      }
                      onClick={() => setReplyAccountMenuOpen((v) => !v)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        flexShrink: 0,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        position: 'relative',
                        marginTop: isExpanded ? 2 : 0,
                      }}
                    >
                      <Avatar
                        name={activeAuthor.display_alias}
                        avatarUrl={activeAuthor.avatar_url}
                        size={30}
                        shape={activeAuthor.org_verified ? 'square' : undefined}
                      />
                    </button>

                    <textarea
                      ref={(el) => {
                        replyInputRef.current = el;
                        if (el) {
                          el.style.height = 'auto';
                          const next = Math.min(el.scrollHeight, 120);
                          el.style.height = `${next}px`;
                          el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden';
                        }
                      }}
                      id="input-x-reply"
                      rows={1}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 30,
                        maxHeight: 120,
                        border: 'none',
                        outline: 'none',
                        background: 'transparent',
                        color: 'var(--ink-primary)',
                        padding: '4px 2px',
                        fontSize: 15,
                        lineHeight: 1.4,
                        resize: 'none',
                        fontFamily: 'inherit',
                      }}
                      placeholder={
                        replyAsAccount && replyAsAccount.id !== currentUser.id
                          ? `Reply as @${replyAsAccount.username}…`
                          : 'Post your reply'
                      }
                      autoComplete="off"
                      enterKeyHint="enter"
                      value={replyDraft}
                      onFocus={() => setReplyExpanded(true)}
                      onChange={(e) => {
                        const el = e.currentTarget;
                        el.style.height = 'auto';
                        const next = Math.min(el.scrollHeight, 120);
                        el.style.height = `${next}px`;
                        el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden';
                        const nextVal = el.value;
                        setReplyDraft(nextVal);
                        setReplyTrigger(detectTriggerToken(nextVal, el.selectionStart ?? nextVal.length));
                      }}
                      onClick={(e) => {
                        setReplyExpanded(true);
                        const el = e.currentTarget;
                        setReplyTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                      }}
                      onKeyUp={(e) => {
                        if (e.key === 'Escape') {
                          setReplyTrigger(null);
                          setReplyAccountMenuOpen(false);
                          return;
                        }
                        const el = e.currentTarget;
                        setReplyTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                      }}
                      onBlur={() => {
                        window.setTimeout(() => setReplyTrigger(null), 120);
                      }}
                    />

                    {/* Collapsed right-side quick media buttons */}
                    {!isExpanded && (
                      <div className="row" style={{ gap: 2, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{ width: 30, height: 30, color: 'var(--ink-secondary)' }}
                          aria-label="Attach photo"
                          disabled={scanningReplyMedia || replyMedia.length >= 4}
                          onClick={() => replyPhotoRef.current?.click()}
                        >
                          <ImageIcon size={17} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{
                            height: 24,
                            padding: '0 6px',
                            fontSize: 10.5,
                            fontWeight: 800,
                            borderRadius: 6,
                            border: 'none',
                            color: showGifPicker ? '#FFFFFF' : 'var(--ink-secondary)',
                            background: showGifPicker ? 'var(--safe-emerald)' : 'var(--bg-canvas)',
                          }}
                          aria-label="Add GIF"
                          disabled={replyMedia.length >= 4}
                          onClick={() => setShowGifPicker((v) => !v)}
                        >
                          GIF
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Expanded bottom action row inside the tonal card */}
                  {isExpanded && (
                    <div
                      className="row-between"
                      style={{ marginTop: 8, paddingTop: 6 }}
                    >
                      <div className="row" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{ width: 30, height: 30, color: 'var(--safe-emerald)' }}
                          aria-label="Attach photo"
                          disabled={scanningReplyMedia || replyMedia.length >= 4}
                          onClick={() => replyPhotoRef.current?.click()}
                        >
                          <ImageIcon size={17} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{ width: 30, height: 30, color: 'var(--safe-emerald)' }}
                          aria-label="Attach video"
                          disabled={scanningReplyMedia || replyMedia.length >= 4}
                          onClick={() => replyVideoRef.current?.click()}
                        >
                          <Video size={17} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{
                            height: 24,
                            padding: '0 7px',
                            fontSize: 10.5,
                            fontWeight: 800,
                            borderRadius: 6,
                            border: 'none',
                            color: showGifPicker ? '#FFFFFF' : 'var(--safe-emerald)',
                            background: showGifPicker ? 'var(--safe-emerald)' : 'var(--bg-canvas)',
                          }}
                          aria-label="Add GIF"
                          disabled={replyMedia.length >= 4}
                          onClick={() => setShowGifPicker((v) => !v)}
                        >
                          GIF
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{
                            width: 30,
                            height: 30,
                            color: showEmojiPicker ? '#FFFFFF' : 'var(--safe-emerald)',
                            background: showEmojiPicker ? 'var(--safe-emerald)' : 'transparent',
                            borderRadius: 8,
                          }}
                          aria-label="Insert emoji"
                          onClick={() => setShowEmojiPicker(true)}
                        >
                          <Smile size={17} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{
                            width: 30,
                            height: 30,
                            color: showReplyPollBuilder ? '#FFFFFF' : 'var(--safe-emerald)',
                            background: showReplyPollBuilder ? 'var(--safe-emerald)' : 'transparent',
                            borderRadius: 8,
                          }}
                          aria-label="Add poll"
                          onClick={() => setShowReplyPollBuilder((v) => !v)}
                        >
                          <BarChart2 size={17} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{
                            width: 30,
                            height: 30,
                            color: replyScheduledFor ? '#FFFFFF' : 'var(--safe-emerald)',
                            background: replyScheduledFor ? 'var(--safe-emerald)' : 'transparent',
                            borderRadius: 8,
                          }}
                          aria-label="Schedule reply"
                          onClick={() => setShowReplyScheduleSheet(true)}
                        >
                          <CalendarClock size={17} />
                        </button>
                      </div>

                      <div className="row" style={{ gap: 8 }}>
                        {replyDraft.length > 0 && (
                          <span className="muted tabular" style={{ fontSize: 11.5 }}>
                            {replyDraft.length}/500
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn btn-safe btn-sm"
                          style={{
                            borderRadius: 999,
                            flexShrink: 0,
                            height: 32,
                            padding: '0 16px',
                            fontWeight: 700,
                            fontSize: 13.5,
                          }}
                          disabled={
                            submitting ||
                            scanningReplyMedia ||
                            (!replyDraft.trim() &&
                              replyMedia.length === 0 &&
                              !(showReplyPollBuilder && replyPollOptions.filter((o) => o.trim()).length >= 2))
                          }
                          onClick={() => {
                            setReplyTrigger(null);
                            handleReplyFocal();
                          }}
                        >
                          {submitting ? '…' : replyScheduledFor ? 'Schedule' : 'Reply'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {showReplyScheduleSheet && (
        <SchedulePostSheet
          initialScheduledFor={replyScheduledFor}
          initialRepeatRule={replyRepeatRule}
          onConfirm={({ scheduledFor, repeatRule }) => {
            setReplyScheduledFor(scheduledFor);
            setReplyRepeatRule(repeatRule);
            setShowReplyScheduleSheet(false);
            setReplyExpanded(true);
          }}
          onClear={() => {
            setReplyScheduledFor(null);
            setReplyRepeatRule('once');
            setShowReplyScheduleSheet(false);
          }}
          onClose={() => setShowReplyScheduleSheet(false)}
        />
      )}

      <EmojiPickerModal
        open={showEmojiPicker}
        currentUserId={currentUser.id}
        onClose={() => setShowEmojiPicker(false)}
        onSelect={(token) => {
          setReplyDraft((prev) => `${prev}${token}`);
          setReplyExpanded(true);
        }}
        onToast={(msg) => onToast(msg, true)}
      />
    </div>
  );
}
