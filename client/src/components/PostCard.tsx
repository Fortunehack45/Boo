import { memo, useEffect, useRef, useState } from 'react';
import { BarChart2, Bookmark, Edit3, EyeOff, Flag, Heart, Image as ImageIcon, Loader2, Lock, MapPin, MessageCircle, MoreVertical, Pin, Repeat2, Share2, Sparkles, ThumbsDown, Trash2, Users, Video, VolumeX, X } from 'lucide-react';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { apiRequest, formatCompactNumber, formatRelativeTime, getSavedAccounts, queueFypEvent, sendFypFeedback, toggleMuteCreator, type FeedPost, type PostMediaItem } from '../api';
import { analyzeAndPrepareImage, analyzeAndPrepareVideo, type MediaAudit } from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { CollabAvatarStack, type CollabAvatarUser } from './CollabAvatarStack';
import { CollabParticipantsSheet } from './CollabParticipantsSheet';
import { CashtagInlineCard, extractFirstCashtag } from './CashtagInlineCard';
import { LinkPreviewCard, stripFirstExternalUrl, useLinkPreviewActive } from './LinkPreviewCard';
import { PollCard } from './PollCard';
import { PostMediaGrid } from './PostMediaGrid';
import { PostDisclosureBar } from './PostControlsSheets';
import { QuotedPostEmbed } from './QuotedPostEmbed';
import { RepostSheet } from './RepostSheet';
import type { ReportTarget } from './ReportUserModal';
import { RichDisplayName, RichPostText } from './RichPostText';
import type { SubscribeTarget } from './SubscribeModal';
import { XVideoPlayer } from './XVideoPlayer';

const sessionViewedPostIds = new Set<string>();

export interface PostEditPayload {
  content: string;
  mediaItems?: Array<{ type: 'image' | 'video'; url: string; audit?: MediaAudit }>;
  mediaLayout?: 'grid' | 'carousel';
  suppressLinkPreview?: boolean;
  marketChart?: { symbol: string; mode: 'chart' | 'suppressed' } | null;
}

interface PostCardProps {
  post: FeedPost;
  currentUserId?: string;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onOpenCommunity?: (communityId: string) => void;
  onJoinGroupCode?: (inviteCode: string) => void;
  onPinChanged?: () => void;
  onToast?: (msg: string, isError?: boolean) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag?: (tag: string) => void;
  onLike: (postId: string) => void;
  onRepost: (postId: string) => void;
  onQuotePost?: (post: FeedPost) => void;
  onBookmark?: (postId: string) => void;
  onEdit?: (postId: string, payload: PostEditPayload) => Promise<void> | void;
  onDelete?: (postId: string) => void;
  onReportUser?: (target: ReportTarget) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onToggleCommunityPin?: (postId: string) => void;
  isCommunityPinned?: boolean;
  onOpenAnalytics?: (postId: string) => void;
}

export const PostCard = memo(function PostCard({
  post,
  currentUserId,
  onOpenProfile,
  onOpenPost,
  onOpenCommunity,
  onJoinGroupCode,
  onPinChanged,
  onToast,
  onSharePost,
  onClickHashtag,
  onLike,
  onRepost,
  onQuotePost,
  onBookmark,
  onEdit,
  onDelete,
  onReportUser,
  onRequestSubscribe: _onRequestSubscribe,
  onToggleCommunityPin,
  isCommunityPinned,
  onOpenAnalytics,
}: PostCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hiddenByFeedback, setHiddenByFeedback] = useState(false);
  const [collabSheetOpen, setCollabSheetOpen] = useState(false);
  const [repostMenuOpen, setRepostMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [editMedia, setEditMedia] = useState<Array<PostMediaItem & { audit?: MediaAudit }>>([]);
  const [editLayout, setEditLayout] = useState<'grid' | 'carousel'>('grid');
  const [scanningEditMedia, setScanningEditMedia] = useState(false);
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editDismissedPreview, setEditDismissedPreview] = useState(false);
  const [editChartMode, setEditChartMode] = useState<'compact' | 'chart'>('compact');
  const [editDismissedChartTicker, setEditDismissedChartTicker] = useState<string | null>(null);

  const editPhotoRef = useRef<HTMLInputElement | null>(null);
  const editVideoRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);

  const isRepost = post.post_type === 'REPOST' && post.original_post;
  const repostedComment = post.post_type === 'REPOST' && post.original_comment ? post.original_comment : null;
  const display = isRepost && post.original_post ? post.original_post : post;

  const collabParticipants: CollabAvatarUser[] =
    display.post_type === 'COLLAB' && (display.collaborators?.length || display.collab_user_id)
      ? [
          {
            id: display.author_id,
            username: display.author_username,
            display_alias: display.author_alias,
            avatar_url: display.author_avatar,
            avatar_shape: display.author_avatar_shape,
            kyc_status: display.author_kyc,
            org_verified: Boolean(display.author_org_verified),
            affiliated_org: display.author_affiliated_org || null,
            is_following: Boolean(display.author_is_following),
          },
          ...(display.collaborators && display.collaborators.length > 0
            ? display.collaborators
            : display.collab_user_id
              ? [
                  {
                    id: display.collab_user_id,
                    username: display.collab_username || '',
                    display_alias: display.collab_alias || '',
                    avatar_url: display.collab_avatar || undefined,
                    kyc_status: display.collab_kyc || undefined,
                  },
                ]
              : []),
        ]
      : [];
  const targetId = display.id;
  const quotedPost = display.quoted_post || post.quoted_post || null;
  const quotedComment = display.quoted_comment || post.quoted_comment || null;
  const serverViews = post.views_count ?? display.views_count ?? 0;
  const [liveViews, setLiveViews] = useState<number>(serverViews);

  useEffect(() => {
    setLiveViews(serverViews);
  }, [serverViews]);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || !targetId || typeof IntersectionObserver === 'undefined') return;
    if (currentUserId && display.author_id === currentUserId) return;
    const storageKey = `boo_viewed_posts_${currentUserId || 'anon'}`;
    const hasLocalViewed = () => {
      if (sessionViewedPostIds.has(`${currentUserId || 'anon'}:${targetId}`)) return true;
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return false;
        const arr = JSON.parse(raw) as string[];
        return Array.isArray(arr) && arr.includes(targetId);
      } catch {
        return false;
      }
    };
    const markLocalViewed = () => {
      sessionViewedPostIds.add(`${currentUserId || 'anon'}:${targetId}`);
      try {
        const raw = localStorage.getItem(storageKey);
        const arr = raw ? (JSON.parse(raw) as string[]) : [];
        const next = Array.isArray(arr) ? arr : [];
        if (!next.includes(targetId)) {
          next.push(targetId);
          localStorage.setItem(storageKey, JSON.stringify(next.slice(-500)));
        }
      } catch {
        // ignore storage quota errors
      }
    };
    if (hasLocalViewed()) return;

    let timer: number | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          if (timer === null && !hasLocalViewed()) {
            timer = window.setTimeout(() => {
              if (hasLocalViewed()) return;
              markLocalViewed();
              apiRequest<{ views_count: number }>(`/api/posts/${encodeURIComponent(targetId)}/view`, {
                method: 'POST',
              })
                .then((res) => {
                  if (typeof res.views_count === 'number') setLiveViews(res.views_count);
                })
                .catch(() => {});
            }, 800);
          }
        } else if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [targetId, currentUserId, display.author_id]);

  // Batched FYP dwell-time & impression telemetry (distinguishes background tabs & fast scroll-bys)
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !targetId || !currentUserId || typeof IntersectionObserver === 'undefined') return;
    let visibleSince: number | null = null;
    let impressionSent = false;

    const flushDwell = () => {
      if (visibleSince === null) return;
      const dwellMs = Math.max(0, Date.now() - visibleSince);
      visibleSince = null;
      queueFypEvent({
        postId: targetId,
        eventType: dwellMs < 600 ? 'impression' : 'dwell',
        dwellMs,
        isBackground: typeof document !== 'undefined' ? document.hidden : false,
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && !(typeof document !== 'undefined' && document.hidden)) {
          if (visibleSince === null) visibleSince = Date.now();
          if (!impressionSent) {
            impressionSent = true;
            queueFypEvent({ postId: targetId, eventType: 'impression', dwellMs: 0 });
          }
        } else {
          flushDwell();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => {
      flushDwell();
      observer.disconnect();
    };
  }, [targetId, currentUserId]);

  const [expandedBody, setExpandedBody] = useState(false);
  const canShowFeedLinkPreview =
    !editing &&
    display.link_preview?.kind !== 'suppressed' &&
    display.link_preview?.kind !== 'market_chart' &&
    display.link_preview?.kind !== 'community' &&
    display.link_preview?.kind !== 'group' &&
    !(display.media_items && display.media_items.length > 0) &&
    !display.media_url;
  const feedLinkPreviewActive = useLinkPreviewActive(
    display.link_preview?.kind === 'link' ? display.link_preview : null,
    display.content,
    canShowFeedLinkPreview
  );
  const views = liveViews;
  const isLocked = Boolean(display.is_locked);
  const isMyPost = Boolean(currentUserId && display.author_id === currentUserId);
  const editMsLeft = 15 * 60 * 1000 - (Date.now() - new Date(display.created_at).getTime());
  const editMinsLeft = Math.max(1, Math.ceil(editMsLeft / 60000));
  const canEdit = isMyPost && !isRepost && Boolean(onEdit) && editMsLeft > 0;
  const canDelete = isMyPost && Boolean(onDelete);
  const canReport = Boolean(currentUserId && display.author_id !== currentUserId && onReportUser);

  const mediaSummaryParts: string[] = [];
  if (display.locked_media_summary?.photos) {
    mediaSummaryParts.push(
      `${display.locked_media_summary.photos} ${display.locked_media_summary.photos === 1 ? 'photo' : 'photos'}`
    );
  }
  if (display.locked_media_summary?.videos) {
    mediaSummaryParts.push(
      `${display.locked_media_summary.videos} ${display.locked_media_summary.videos === 1 ? 'video' : 'videos'}`
    );
  }

  if (hiddenByFeedback) {
    return null;
  }

  return (
    <article
      ref={cardRef}
      className="feed-item"
      style={{ cursor: editing ? 'default' : 'pointer' }}
      onClick={() => {
        if (editing) return;
        if (menuOpen) {
          setMenuOpen(false);
          setConfirmDelete(false);
          return;
        }
        onOpenPost(targetId);
      }}
    >
      {isRepost && (
        <div
          className="repost-header"
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile(post.author_username);
          }}
        >
          <Repeat2 size={13} />
          <span>
            <strong>{post.author_alias}</strong> reposted · {formatRelativeTime(post.created_at)}
          </span>
        </div>
      )}

      <div className="row" style={{ alignItems: (post.thread_preview || display.thread_preview) ? 'stretch' : 'flex-start', gap: 12 }}>
        <div style={{ width: 40, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <button
            type="button"
            aria-label={`View @${display.author_username}'s profile`}
            onClick={(e) => {
              e.stopPropagation();
              apiRequest(`/api/posts/${encodeURIComponent(targetId)}/track-event`, {
                method: 'POST',
                body: JSON.stringify({ event: 'profile_visit' }),
              }).catch(() => {});
              onOpenProfile(display.author_username);
            }}
            style={{
              border: 'none',
              background: 'transparent',
              padding: 2,
              margin: -2,
              lineHeight: 0,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            {collabParticipants.length > 1 ? (
              <CollabAvatarStack
                size={42}
                participants={collabParticipants}
                onClick={() => setCollabSheetOpen(true)}
              />
            ) : (
              <Avatar
                name={display.author_alias}
                avatarUrl={display.author_avatar}
                size={40}
              />
            )}
          </button>
          <CollabParticipantsSheet
            open={collabSheetOpen}
            participants={collabParticipants}
            currentUserId={currentUserId}
            onClose={() => setCollabSheetOpen(false)}
            onOpenProfile={onOpenProfile}
          />
          {(post.thread_preview || display.thread_preview) && (
            <div
              aria-hidden="true"
              style={{
                width: 2,
                flex: 1,
                minHeight: 16,
                marginTop: 5,
                marginBottom: -12,
                borderRadius: 2,
                background: 'var(--border-strong)',
              }}
            />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          {display.post_type === 'COLLAB' && collabParticipants.length > 1 && (
            <div className="collab-strip" onClick={(e) => e.stopPropagation()}>
              <Users size={11} />
              <span>
                <button
                  type="button"
                  className="link-inline"
                  style={{ color: 'inherit' }}
                  onClick={() => onOpenProfile(collabParticipants[0].username || collabParticipants[0].id)}
                >
                  @{collabParticipants[0].username}
                </button>
                {' and '}
                {collabParticipants.length === 2 ? (
                  <button
                    type="button"
                    className="link-inline"
                    style={{ color: 'inherit' }}
                    onClick={() => onOpenProfile(collabParticipants[1].username || collabParticipants[1].id)}
                  >
                    @{collabParticipants[1].username}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="link-inline"
                    style={{ color: 'inherit' }}
                    onClick={() => setCollabSheetOpen(true)}
                  >
                    {collabParticipants.length - 1} others
                  </button>
                )}
              </span>
            </div>
          )}

          <div className="row-between" style={{ gap: 8 }}>
            <div
              className="row"
              style={{ gap: 5, minWidth: 0, overflow: 'hidden', cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation();
                apiRequest(`/api/posts/${encodeURIComponent(targetId)}/track-event`, {
                  method: 'POST',
                  body: JSON.stringify({ event: 'profile_visit' }),
                }).catch(() => {});
                onOpenProfile(display.author_username);
              }}
            >
              <button
                type="button"
                className="author-name-btn"
                style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                onClick={(e) => {
                  e.stopPropagation();
                  apiRequest(`/api/posts/${encodeURIComponent(targetId)}/track-event`, {
                    method: 'POST',
                    body: JSON.stringify({ event: 'profile_visit' }),
                  }).catch(() => {});
                  onOpenProfile(display.author_username);
                }}
              >
                <RichDisplayName name={display.author_alias} emojiSize={15} />
              </button>
              {(display.author_kyc === 'VERIFIED' || display.author_org_verified) && (
                <VerifiedBadge size={14} isOrg={Boolean(display.author_org_verified)} />
              )}
              {display.author_affiliated_org && (
                <AffiliateBadge
                  org={display.author_affiliated_org}
                  size={14}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenProfile(display.author_affiliated_org!.username);
                  }}
                />
              )}
              <button
                type="button"
                className="link-inline muted"
                style={{ fontSize: 13, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                onClick={(e) => {
                  e.stopPropagation();
                  apiRequest(`/api/posts/${encodeURIComponent(targetId)}/track-event`, {
                    method: 'POST',
                    body: JSON.stringify({ event: 'profile_visit' }),
                  }).catch(() => {});
                  onOpenProfile(display.author_username);
                }}
              >
                @{display.author_username}
              </button>
            </div>
            <div className="row" style={{ gap: 4, flexShrink: 0, position: 'relative' }} onClick={(e) => e.stopPropagation()}>
              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {formatRelativeTime(display.created_at)}
                {display.edited_at ? ' · Edited' : ''}
              </span>
              {(canEdit || canDelete || canReport || onToggleCommunityPin) && (
                <>
                  <button
                    type="button"
                    aria-label="Post options"
                    onClick={() => {
                      setMenuOpen((v) => !v);
                      setConfirmDelete(false);
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--ink-muted)',
                      padding: 4,
                      borderRadius: '50%',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MoreVertical size={15} />
                  </button>
                  {menuOpen && (
                    <div
                      role="menu"
                      style={{
                        position: 'absolute',
                        top: 26,
                        right: 0,
                        zIndex: 25,
                        minWidth: 184,
                        background: 'var(--bg-canvas)',
                        border: '1px solid var(--border-strong)',
                        borderRadius: 'var(--radius-md)',
                        boxShadow: 'var(--shadow-popover)',
                        overflow: 'hidden',
                      }}
                    >
                      {canEdit && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            setEditDraft(display.content || '');
                            const initialMedia: PostMediaItem[] =
                              display.media_items && display.media_items.length > 0
                                ? display.media_items
                                : display.media_url
                                  ? [{ type: 'image', url: display.media_url }]
                                  : [];
                            setEditMedia(initialMedia);
                            setEditLayout(display.media_layout === 'carousel' ? 'carousel' : 'grid');
                            setEditError('');
                            setEditing(true);
                          }}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '10px 12px',
                            border: 'none',
                            borderBottom: '1px solid var(--border-hairline)',
                            background: 'transparent',
                            color: 'var(--ink-primary)',
                            fontSize: 13,
                            fontWeight: 500,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <span className="row" style={{ gap: 8 }}>
                            <Edit3 size={14} />
                            <span>Edit post</span>
                          </span>
                          <span className="muted" style={{ fontSize: 11 }}>{editMinsLeft}m left</span>
                        </button>
                      )}
                      {onToggleCommunityPin && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onToggleCommunityPin(targetId);
                          }}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '10px 12px',
                            border: 'none',
                            borderBottom: '1px solid var(--border-hairline)',
                            background: 'transparent',
                            color: 'var(--ink-primary)',
                            fontSize: 13,
                            fontWeight: 500,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <Pin size={14} />
                          <span>{isCommunityPinned ? 'Unpin from community' : 'Pin to community'}</span>
                        </button>
                      )}
                      {currentUserId && display.author_id === currentUserId && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            setMenuOpen(false);
                            try {
                              if (post.is_pinned_to_profile) {
                                await apiRequest(`/api/posts/${encodeURIComponent(targetId)}/pin`, { method: 'DELETE' });
                                onToast?.('Unpinned from profile.');
                              } else {
                                await apiRequest(`/api/posts/${encodeURIComponent(targetId)}/pin`, { method: 'POST' });
                                onToast?.('Pinned to your profile.');
                              }
                              onPinChanged?.();
                            } catch (err) {
                              onToast?.(err instanceof Error ? err.message : 'Unable to update pin.', true);
                            }
                          }}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '10px 12px',
                            border: 'none',
                            borderBottom: '1px solid var(--border-hairline)',
                            background: 'transparent',
                            color: 'var(--ink-primary)',
                            fontSize: 13,
                            fontWeight: 500,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <Pin size={14} />
                          <span>{post.is_pinned_to_profile ? 'Unpin from profile' : 'Pin to your profile'}</span>
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            if (!confirmDelete) {
                              setConfirmDelete(true);
                              return;
                            }
                            setMenuOpen(false);
                            setConfirmDelete(false);
                            onDelete?.(targetId);
                          }}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '10px 12px',
                            border: 'none',
                            background: confirmDelete ? 'var(--sos-crimson-bg)' : 'transparent',
                            color: 'var(--sos-crimson)',
                            fontSize: 13,
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <Trash2 size={14} />
                          <span>{confirmDelete ? 'Tap again to delete' : 'Delete post'}</span>
                        </button>
                      )}
                      {currentUserId && display.author_id !== currentUserId && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              void sendFypFeedback(targetId, 'more_like_this').catch(() => {});
                              onToast?.('Got it — we will show more posts like this.');
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '10px 12px',
                              border: 'none',
                              borderBottom: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              color: 'var(--ink-primary)',
                              fontSize: 13,
                              fontWeight: 500,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <Sparkles size={14} />
                            <span>Show more like this</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              void sendFypFeedback(targetId, 'less_like_this').catch(() => {});
                              onToast?.('Got it — we will show fewer posts like this.');
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '10px 12px',
                              border: 'none',
                              borderBottom: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              color: 'var(--ink-primary)',
                              fontSize: 13,
                              fontWeight: 500,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <ThumbsDown size={14} />
                            <span>Show less like this</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              setHiddenByFeedback(true);
                              void sendFypFeedback(targetId, 'not_interested').catch(() => {});
                              onToast?.('Marked as not interested.');
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '10px 12px',
                              border: 'none',
                              borderBottom: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              color: 'var(--ink-primary)',
                              fontSize: 13,
                              fontWeight: 500,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <EyeOff size={14} />
                            <span>Not interested</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              setHiddenByFeedback(true);
                              void toggleMuteCreator(display.author_id).catch(() => {});
                              onToast?.(`Muted @${display.author_username}`);
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '10px 12px',
                              border: 'none',
                              borderBottom: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              color: 'var(--ink-primary)',
                              fontSize: 13,
                              fontWeight: 500,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <VolumeX size={14} />
                            <span>Mute @{display.author_username}</span>
                          </button>
                        </>
                      )}
                      {canReport && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              onReportUser?.({
                                id: display.author_id,
                                display_alias: display.author_alias,
                                username: display.author_username,
                                postId: targetId,
                                kind: 'post',
                              });
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '10px 12px',
                              border: 'none',
                              borderBottom: '1px solid var(--border-hairline)',
                              background: 'transparent',
                              color: 'var(--sos-crimson)',
                              fontSize: 13,
                              fontWeight: 600,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <Flag size={14} />
                            <span>Report post</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              onReportUser?.({
                                id: display.author_id,
                                display_alias: display.author_alias,
                                username: display.author_username,
                                kind: 'user',
                              });
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '10px 12px',
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--ink-primary)',
                              fontSize: 13,
                              fontWeight: 500,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <Flag size={14} />
                            <span>Report @{display.author_username}</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {display.subscribers_only && !isLocked && (
            <div style={{ marginTop: 4 }}>
              <span className="badge badge-safe" style={{ fontSize: 11, padding: '2px 8px' }}>
                <Lock size={10} /> Subscribers only
              </span>
            </div>
          )}

          {isLocked ? (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'relative',
                marginTop: 10,
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-strong)',
                overflow: 'hidden',
                minHeight: 176,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '22px 16px',
                background: 'var(--bg-subtle)',
              }}
            >
              {/* Decorative heavy-blur veil (zero real media leaked) */}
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
                  maxWidth: 280,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-strong)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <Lock size={18} />
                </div>
                <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--ink-primary)' }}>
                  Exclusive post
                </div>
                <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                  Creator Subscriptions are moving to Creator Studio and will be available soon.
                </div>
              </div>
            </div>
          ) : (
            <>
              {editing ? (
                <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                  <textarea
                    rows={3}
                    maxLength={500}
                    className="input"
                    style={{ width: '100%', height: 'auto', padding: '8px 10px', fontSize: 15, resize: 'none' }}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    placeholder="Edit post text…"
                  />
                  {(() => {
                    const editTicker = extractFirstCashtag(editDraft, true);
                    if (!editTicker || editDismissedChartTicker === editTicker) return null;
                    return (
                      <CashtagInlineCard
                        symbol={editTicker}
                        compact={editChartMode === 'compact'}
                        toggleable
                        defaultExpanded={editChartMode === 'chart'}
                        cardSurface
                        onModeChange={setEditChartMode}
                        onDismiss={() => setEditDismissedChartTicker(editTicker)}
                      />
                    );
                  })()}
                  {editMedia.length === 0 && !editDismissedPreview && (
                    <LinkPreviewCard text={editDraft} onDismiss={() => setEditDismissedPreview(true)} />
                  )}

                  {scanningEditMedia && (
                    <div className="authenticity-status scanning" style={{ marginTop: 6 }}>
                      <Loader2 size={13} />
                      <span>Verifying media authenticity…</span>
                    </div>
                  )}

                  {editError && (
                    <div style={{ color: 'var(--sos-crimson)', fontSize: 12, marginTop: 6 }}>
                      {editError}
                    </div>
                  )}

                  {editMedia.length >= 2 && (
                    <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                      <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Layout:</span>
                      {([
                        { id: 'grid', label: 'Grid' },
                        { id: 'carousel', label: 'Swipe' },
                      ] as const).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`btn btn-sm ${editLayout === opt.id ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ height: 24, fontSize: 11.5, padding: '0 9px', borderRadius: 999 }}
                          onClick={() => setEditLayout(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {editMedia.length > 0 && (
                    <div className={`composer-media-strip ${editMedia.length === 1 ? 'single' : ''}`} style={{ marginTop: 8 }}>
                      {editMedia.map((item, idx) => (
                        <div key={`edit-m-${idx}`} className="composer-media-item">
                          {item.type === 'image' ? (
                            <img src={item.url} alt={`Media ${idx + 1}`} />
                          ) : (
                            <div style={{ width: '100%', height: editMedia.length === 1 ? 220 : 150 }}>
                              <XVideoPlayer src={item.url} mode="inline" />
                            </div>
                          )}
                          <button
                            type="button"
                            className="composer-media-remove"
                            aria-label="Remove media"
                            onClick={() => setEditMedia((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <input
                    ref={editPhotoRef}
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      const remaining = 6 - editMedia.length;
                      if (files.length === 0 || remaining <= 0) return;
                      setScanningEditMedia(true);
                      setEditError('');
                      const added: Array<PostMediaItem & { audit?: MediaAudit }> = [];
                      for (const f of files.slice(0, remaining)) {
                        try {
                          const res = await analyzeAndPrepareImage(f, { requireFace: false, maxDim: 1280 });
                          if (!res.ok || !res.dataUrl) {
                            setEditError(res.error || 'Image blocked by SynthID/AI detector.');
                            continue;
                          }
                          added.push({ type: 'image', url: res.dataUrl, audit: res.audit });
                        } catch {
                          setEditError('Unable to process image.');
                        }
                      }
                      if (added.length > 0) setEditMedia((prev) => [...prev, ...added].slice(0, 6));
                      setScanningEditMedia(false);
                    }}
                  />
                  <input
                    ref={editVideoRef}
                    type="file"
                    accept="video/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      const remaining = 6 - editMedia.length;
                      if (files.length === 0 || remaining <= 0) return;
                      setScanningEditMedia(true);
                      setEditError('');
                      const added: Array<PostMediaItem & { audit?: MediaAudit }> = [];
                      for (const f of files.slice(0, remaining)) {
                        try {
                          const res = await analyzeAndPrepareVideo(f, 75 * 1024 * 1024);
                          if (!res.ok || !res.dataUrl) {
                            setEditError(res.error || 'Video blocked by SynthID/AI detector.');
                            continue;
                          }
                          added.push({ type: 'video', url: res.dataUrl, audit: res.audit });
                        } catch {
                          setEditError('Unable to process video.');
                        }
                      }
                      if (added.length > 0) setEditMedia((prev) => [...prev, ...added].slice(0, 6));
                      setScanningEditMedia(false);
                    }}
                  />

                  <div className="row-between" style={{ marginTop: 8, gap: 6 }}>
                    <div className="row" style={{ gap: 2 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title="Add photo(s) (up to 6)"
                        disabled={scanningEditMedia || editMedia.length >= 6}
                        onClick={() => editPhotoRef.current?.click()}
                      >
                        <ImageIcon size={17} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title="Add video(s) (up to 6)"
                        disabled={scanningEditMedia || editMedia.length >= 6}
                        onClick={() => editVideoRef.current?.click()}
                      >
                        <Video size={17} />
                      </button>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={savingEdit}
                        onClick={() => setEditing(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={savingEdit || scanningEditMedia || (!editDraft.trim() && editMedia.length === 0 && !quotedPost)}
                        onClick={async () => {
                          if (!onEdit) return;
                          setSavingEdit(true);
                          try {
                            const origMedia = display.media_items || [];
                            const mediaChanged =
                              editMedia.length !== origMedia.length ||
                              editMedia.some((item, i) => item.url !== origMedia[i]?.url || item.type !== origMedia[i]?.type);
                            const saveTicker = extractFirstCashtag(editDraft.trim(), true);
                            const marketChart =
                              saveTicker && (editDismissedChartTicker === saveTicker || editChartMode === 'chart')
                                ? {
                                    symbol: saveTicker,
                                    mode: (editDismissedChartTicker === saveTicker ? 'suppressed' : 'chart') as 'chart' | 'suppressed',
                                  }
                                : undefined;
                            await onEdit(targetId, {
                              content: editDraft.trim(),
                              ...(mediaChanged ? { mediaItems: editMedia } : {}),
                              mediaLayout: editLayout,
                              suppressLinkPreview: editDismissedPreview,
                              ...(marketChart ? { marketChart } : {}),
                            });
                            setEditing(false);
                          } finally {
                            setSavingEdit(false);
                          }
                        }}
                      >
                        {savingEdit ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                display.content && (() => {
                  const visibleText = feedLinkPreviewActive
                    ? stripFirstExternalUrl(display.content)
                    : display.content;
                  const isLong = visibleText.length > 220 || visibleText.split('\n').length > 4;
                  const collapsed = isLong && !expandedBody;
                  return (
                    <div>
                      {visibleText && (
                        <p
                          className="post-body"
                          style={
                            collapsed
                              ? {
                                  display: '-webkit-box',
                                  WebkitLineClamp: 4,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                }
                              : undefined
                          }
                        >
                          <RichPostText
                            text={visibleText}
                            sourcePost={display}
                            onOpenProfile={onOpenProfile}
                            onClickHashtag={onClickHashtag}
                          />
                        </p>
                      )}
                      {(() => {
                        const mc = display.link_preview?.kind === 'market_chart' ? display.link_preview : null;
                        if (mc?.mode === 'suppressed') return null;
                        const sym = mc?.symbol || display.content?.match(/\$([a-zA-Z]{1,10})\b/)?.[1];
                        if (!sym) return null;
                        return (
                          <CashtagInlineCard
                            symbol={sym}
                            compact={mc?.mode !== 'chart'}
                            cardSurface={mc?.mode === 'chart'}
                          />
                        );
                      })()}
                      {isLong && (
                        <button
                          type="button"
                          className="link-inline"
                          style={{
                            color: 'var(--safe-emerald)',
                            fontSize: 13,
                            fontWeight: 600,
                            marginTop: 2,
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedBody((v) => !v);
                          }}
                        >
                          {expandedBody ? 'Show less' : 'Read more'}
                        </button>
                      )}
                    </div>
                  );
                })()
              )}

              {!editing && (() => {
                const activeSaved = currentUserId
                  ? getSavedAccounts().find((a) => a.id === currentUserId)
                  : undefined;
                return (
                <PostMediaGrid
                  items={display.media_items}
                  fallbackUrl={display.media_url}
                  layout={display.media_layout || 'grid'}
                  protectedMedia={Boolean(display.subscribers_only)}
                  sensitivity={display.media_sensitivity}
                  postMeta={{
                    id: targetId,
                    author_alias: display.author_alias,
                    author_username: display.author_username,
                    author_avatar: display.author_avatar,
                    author_kyc: display.author_kyc,
                    author_org_verified: display.author_org_verified,
                    author_affiliated_org: display.author_affiliated_org,
                    content: display.content,
                    comments_count: post.comments_count ?? 0,
                    reposts_count: post.reposts_count,
                    quotes_count: post.quotes_count,
                    likes_count: post.likes_count,
                    liked_by_me: post.liked_by_me,
                    reposted_by_me: post.reposted_by_me,
                    bookmarked_by_me: post.bookmarked_by_me,
                    current_user_avatar: activeSaved?.avatar_url,
                    current_user_alias: activeSaved?.display_alias,
                    onOpenProfile: () => onOpenProfile(display.author_username),
                    onOpenPost: () => onOpenPost(targetId),
                    onReply: () => onOpenPost(targetId),
                    onRepost: () => onRepost(targetId),
                    onLike: () => onLike(targetId),
                    onBookmark: onBookmark ? () => onBookmark(targetId) : undefined,
                    onShare: () => onSharePost(post),
                    onReport: onReportUser
                      ? () =>
                          onReportUser({
                            id: display.author_id,
                            username: display.author_username,
                            display_alias: display.author_alias,
                            postId: targetId,
                            kind: 'post',
                          })
                      : undefined,
                  }}
                />
                );
              })()}

              {!editing && display.poll && (
                <PollCard postId={targetId} poll={display.poll} />
              )}

              {canShowFeedLinkPreview && (
                <LinkPreviewCard
                  preview={display.link_preview?.kind === 'link' ? display.link_preview : undefined}
                  text={display.content}
                  sourcePost={display}
                />
              )}

              {!editing &&
                display.link_preview &&
                (display.link_preview.kind === 'community' || display.link_preview.kind === 'group') && (
                <div
                  className="link-preview-card"
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (display.link_preview!.kind === 'community') {
                      onOpenCommunity?.(display.link_preview!.id);
                    } else if (display.link_preview!.kind === 'group') {
                      const code = display.link_preview!.code;
                      if (onJoinGroupCode) {
                        onJoinGroupCode(code);
                      } else {
                        try {
                          const res = await apiRequest<{ name: string }>(`/api/groups/join/${encodeURIComponent(code)}`, {
                            method: 'POST',
                          });
                          onToast?.(`Joined ${res.name}! Open Messages to chat.`);
                        } catch (err) {
                          onToast?.(err instanceof Error ? err.message : 'Unable to join group.', true);
                        }
                      }
                    }
                  }}
                >
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: display.link_preview.kind === 'community' ? 12 : '50%',
                      overflow: 'hidden',
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-hairline)',
                      flexShrink: 0,
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    {display.link_preview.avatarUrl ? (
                      <img
                        src={display.link_preview.avatarUrl}
                        alt={display.link_preview.title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <Users size={20} color="#10B981" />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {display.link_preview.title}
                    </div>
                    <div className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {display.link_preview.description} · {display.link_preview.memberCount.toLocaleString()} {display.link_preview.memberCount === 1 ? 'member' : 'members'}
                    </div>
                  </div>
                  <span
                    className="btn btn-primary btn-sm"
                    style={{ borderRadius: 999, height: 28, fontSize: 12, flexShrink: 0 }}
                  >
                    {display.link_preview.kind === 'community' ? 'View' : 'Join'}
                  </span>
                </div>
              )}

              {quotedPost && (
                <QuotedPostEmbed
                  quoted={quotedPost}
                  onOpenPost={onOpenPost}
                  onOpenProfile={onOpenProfile}
                  onClickHashtag={onClickHashtag}
                />
              )}
              {(repostedComment || quotedComment) && (() => {
                const qc = repostedComment || quotedComment!;
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenPost(qc.post_id);
                    }}
                    style={{
                      marginTop: 8,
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
                    <div style={{ fontSize: 14, color: 'var(--ink-primary)', lineHeight: 1.4 }}>
                      <RichPostText text={qc.content || '[Media reply]'} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {display.location_tag && (
            <div className="post-location">
              <MapPin size={12} /> {display.location_tag}
            </div>
          )}

          <PostDisclosureBar
            isAiGenerated={display.is_ai_generated}
            paidPartnership={display.paid_partnership}
          />

          {/* X-style Action Bar: Reply · Repost/Quote · Like · Views · Bookmark · Share */}
          <div
            className="post-actions"
            style={{ justifyContent: 'space-between', maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="post-action-btn"
              aria-label="Replies"
              onClick={() => onOpenPost(targetId)}
            >
              <MessageCircle size={16} />
              <span>{post.comments_count ?? 0}</span>
            </button>
            <button
              type="button"
              className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`}
              aria-label="Repost or Quote"
              onClick={() => {
                if (onQuotePost) {
                  setRepostMenuOpen(true);
                  setMenuOpen(false);
                } else {
                  onRepost(targetId);
                }
              }}
            >
              <Repeat2 size={17} />
              <span>{post.reposts_count + (post.quotes_count ?? 0)}</span>
            </button>
            <RepostSheet
              open={repostMenuOpen}
              reposted={Boolean(post.reposted_by_me)}
              onClose={() => setRepostMenuOpen(false)}
              onRepost={() => onRepost(targetId)}
              onQuote={() => onQuotePost?.(post)}
            />
            <button
              type="button"
              className={`post-action-btn ${post.liked_by_me ? 'active-like' : ''}`}
              aria-label="Like"
              onClick={() => onLike(targetId)}
            >
              <Heart size={16} fill={post.liked_by_me ? 'currentColor' : 'none'} />
              <span>{post.likes_count}</span>
            </button>
            <button
              type="button"
              className="post-action-btn"
              aria-label="Views"
              style={!isMyPost ? { cursor: 'default' } : undefined}
              onClick={
                isMyPost
                  ? () => {
                      if (onOpenAnalytics) {
                        onOpenAnalytics(targetId);
                      } else {
                        window.dispatchEvent(new CustomEvent('boo:open-post-analytics', { detail: targetId }));
                      }
                    }
                  : undefined
              }
            >
              <BarChart2 size={16} />
              <span>{formatCompactNumber(views)}</span>
            </button>
            {onBookmark && (
              <button
                type="button"
                className="post-action-btn"
                aria-label={post.bookmarked_by_me ? 'Remove bookmark' : 'Save post'}
                style={post.bookmarked_by_me ? { color: 'var(--safe-emerald)' } : undefined}
                onClick={() => onBookmark(targetId)}
              >
                <Bookmark size={15} fill={post.bookmarked_by_me ? 'currentColor' : 'none'} />
              </button>
            )}
            <button
              type="button"
              className="post-action-btn"
              aria-label="Share post"
              onClick={() => onSharePost(post)}
            >
              <Share2 size={15} />
            </button>
          </div>
        </div>
      </div>

      {(() => {
        const tp = post.thread_preview || display.thread_preview;
        const moreCount = post.thread_more_count ?? display.thread_more_count ?? 0;
        if (!tp) return null;
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              marginTop: 12,
              cursor: 'pointer',
            }}
            onClick={(e) => {
              e.stopPropagation();
              onOpenPost(targetId);
            }}
          >
            <div style={{ width: 40, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <button
                type="button"
                aria-label={`Open ${tp.author_alias}'s profile`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProfile(tp.author_username);
                }}
                style={{ background: 'none', border: 'none', padding: 0, lineHeight: 0, cursor: 'pointer' }}
              >
                <Avatar
                  name={tp.author_alias}
                  avatarUrl={tp.author_avatar}
                  shape={tp.author_avatar_shape === 'square' ? 'square' : tp.author_avatar_shape === 'circle' ? 'circle' : undefined}
                  size={40}
                />
              </button>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row-between" style={{ gap: 6 }}>
                <div
                  className="row"
                  style={{ gap: 5, minWidth: 0, overflow: 'hidden' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenProfile(tp.author_username);
                  }}
                >
                  <strong style={{ fontSize: 14, flexShrink: 0, whiteSpace: 'nowrap', color: 'var(--ink-primary)' }}>
                    {tp.author_alias}
                  </strong>
                  {(tp.author_kyc === 'VERIFIED' || tp.author_org_verified) && (
                    <VerifiedBadge size={14} isOrg={Boolean(tp.author_org_verified)} />
                  )}
                  {tp.author_affiliated_org && (
                    <AffiliateBadge
                      org={tp.author_affiliated_org}
                      size={14}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenProfile(tp.author_affiliated_org!.username);
                      }}
                    />
                  )}
                  <span
                    className="muted"
                    style={{ fontSize: 13, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    @{tp.author_username}
                  </span>
                </div>
                <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
                  {formatRelativeTime(tp.created_at)}
                </span>
              </div>
              <p className="post-body" style={{ marginTop: 3, marginBottom: 4 }}>
                <RichPostText text={tp.content} onOpenProfile={onOpenProfile} onClickHashtag={onClickHashtag} />
              </p>
              {moreCount > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenPost(targetId);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '4px 0 0',
                    color: 'var(--safe-emerald)',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tp.is_self_thread ? `Show this thread (+${moreCount})` : `View ${moreCount} more ${moreCount === 1 ? 'reply' : 'replies'}`}
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </article>
  );
});
