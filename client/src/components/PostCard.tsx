import { useState } from 'react';
import { AtSign, BarChart2, Bookmark, Edit3, Flag, Heart, Lock, MapPin, MessageCircle, MoreHorizontal, Repeat2, Share2, ShieldCheck, Trash2, Users } from 'lucide-react';
import { formatCompactNumber, formatRelativeTime, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { PostMediaGrid } from './PostMediaGrid';
import { QuotedPostEmbed } from './QuotedPostEmbed';
import type { ReportTarget } from './ReportUserModal';
import { RichPostText } from './RichPostText';
import type { SubscribeTarget } from './SubscribeModal';

interface PostCardProps {
  post: FeedPost;
  currentUserId?: string;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag?: (tag: string) => void;
  onLike: (postId: string) => void;
  onRepost: (postId: string) => void;
  onQuotePost?: (post: FeedPost) => void;
  onBookmark?: (postId: string) => void;
  onEdit?: (postId: string, nextContent: string) => Promise<void> | void;
  onDelete?: (postId: string) => void;
  onReportUser?: (target: ReportTarget) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
}

export function PostCard({
  post,
  currentUserId,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onClickHashtag,
  onLike,
  onRepost,
  onQuotePost,
  onBookmark,
  onEdit,
  onDelete,
  onReportUser,
  onRequestSubscribe,
}: PostCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [repostMenuOpen, setRepostMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const isRepost = post.post_type === 'REPOST' && post.original_post;
  const display = isRepost && post.original_post ? post.original_post : post;
  const targetId = display.id;
  const quotedPost = display.quoted_post || post.quoted_post || null;
  const views = post.views_count ?? display.views_count ?? 0;
  const taggedUsers = display.tagged_users || post.tagged_users || [];
  const isLocked = Boolean(display.is_locked);
  const unlockPrice = display.unlock_price_ngn ?? 5000;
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

  return (
    <article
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

      <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
        <Avatar
          name={display.author_alias}
          avatarUrl={display.author_avatar}
          size={40}
          onClick={() => onOpenProfile(display.author_username)}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          {display.post_type === 'COLLAB' && display.collab_alias && (
            <div className="collab-strip" onClick={(e) => e.stopPropagation()}>
              <Users size={11} />
              <span>
                Collab with{' '}
                <button
                  type="button"
                  className="link-inline"
                  style={{ color: 'inherit' }}
                  onClick={() => onOpenProfile(display.collab_username || display.collab_user_id!)}
                >
                  @{display.collab_username}
                </button>
              </span>
            </div>
          )}

          <div className="row-between" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 5, minWidth: 0, overflow: 'hidden' }}>
              <button
                type="button"
                className="author-name-btn"
                style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProfile(display.author_username);
                }}
              >
                {display.author_alias}
              </button>
              {display.author_kyc === 'VERIFIED' && (
                <ShieldCheck size={14} color="#0E7C5F" style={{ flexShrink: 0 }} aria-label="Verified 18+" />
              )}
              <span
                className="muted"
                style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                @{display.author_username}
              </span>
            </div>
            <div className="row" style={{ gap: 4, flexShrink: 0, position: 'relative' }} onClick={(e) => e.stopPropagation()}>
              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {formatRelativeTime(display.created_at)}
                {display.edited_at ? ' · Edited' : ''}
              </span>
              {(canEdit || canDelete || canReport) && (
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
                    <MoreHorizontal size={15} />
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
                  Subscribers-only post
                </div>
                <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                  {mediaSummaryParts.length > 0
                    ? `${mediaSummaryParts.join(' · ')} locked. Subscribe to @${display.author_username} to unlock.`
                    : `Subscribe to @${display.author_username} to view this exclusive post.`}
                </div>
                <button
                  type="button"
                  className="btn btn-safe btn-sm"
                  style={{ marginTop: 4, borderRadius: 999, padding: '0 16px', height: 34 }}
                  onClick={() => {
                    if (onRequestSubscribe) {
                      onRequestSubscribe({
                        id: display.author_id,
                        display_alias: display.author_alias,
                        username: display.author_username,
                        avatar_url: display.author_avatar,
                        kyc_status: display.author_kyc,
                        price_ngn: unlockPrice,
                      });
                    } else {
                      onOpenProfile(display.author_username);
                    }
                  }}
                >
                  <Lock size={12} /> Subscribe · ₦{unlockPrice.toLocaleString('en-NG')}/mo
                </button>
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
                    style={{ width: '100%', height: 'auto', padding: '8px 10px', fontSize: 15, resize: 'vertical' }}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                  />
                  <div className="row" style={{ justifyContent: 'flex-end', gap: 6, marginTop: 6 }}>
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
                      disabled={savingEdit || !editDraft.trim()}
                      onClick={async () => {
                        if (!onEdit || !editDraft.trim()) return;
                        setSavingEdit(true);
                        try {
                          await onEdit(targetId, editDraft.trim());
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
              ) : (
                display.content && (
                  <p className="post-body">
                    <RichPostText
                      text={display.content}
                      onOpenProfile={onOpenProfile}
                      onClickHashtag={onClickHashtag}
                    />
                  </p>
                )
              )}

              {taggedUsers.length > 0 && (
                <div
                  className="row-wrap muted"
                  style={{ gap: 6, marginTop: 6, fontSize: 12.5 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <AtSign size={12} style={{ color: '#1D9BF0' }} />
                  <span>Tagged:</span>
                  {taggedUsers.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="link-inline"
                      style={{ color: '#1D9BF0', fontWeight: 500, fontSize: 12.5 }}
                      onClick={() => onOpenProfile(u.username)}
                    >
                      @{u.username}
                    </button>
                  ))}
                </div>
              )}

              <PostMediaGrid
                items={display.media_items}
                fallbackUrl={display.media_url}
                protectedMedia={Boolean(display.subscribers_only)}
              />

              {quotedPost && (
                <QuotedPostEmbed
                  quoted={quotedPost}
                  onOpenPost={onOpenPost}
                  onOpenProfile={onOpenProfile}
                  onClickHashtag={onClickHashtag}
                />
              )}
            </>
          )}

          {display.location_tag && (
            <div className="post-location">
              <MapPin size={12} /> {display.location_tag}
            </div>
          )}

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
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`}
                aria-label="Repost or Quote"
                onClick={() => {
                  if (onQuotePost) {
                    setRepostMenuOpen((v) => !v);
                    setMenuOpen(false);
                  } else {
                    onRepost(targetId);
                  }
                }}
              >
                <Repeat2 size={17} />
                <span>{post.reposts_count + (post.quotes_count ?? 0)}</span>
              </button>
              {repostMenuOpen && (
                <div
                  role="menu"
                  style={{
                    position: 'absolute',
                    bottom: 34,
                    left: -12,
                    zIndex: 30,
                    minWidth: 156,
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
                      setRepostMenuOpen(false);
                      onRepost(targetId);
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      padding: '10px 12px',
                      border: 'none',
                      borderBottom: '1px solid var(--border-hairline)',
                      background: 'transparent',
                      color: post.reposted_by_me ? 'var(--safe-emerald)' : 'var(--ink-primary)',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <Repeat2 size={15} />
                    <span>{post.reposted_by_me ? 'Undo Repost' : 'Repost'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRepostMenuOpen(false);
                      onQuotePost?.(post);
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      padding: '10px 12px',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--ink-primary)',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <Edit3 size={14} />
                    <span>Quote</span>
                  </button>
                </div>
              )}
            </div>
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
              onClick={() => onOpenPost(targetId)}
            >
              <BarChart2 size={16} />
              <span>{formatCompactNumber(views)}</span>
            </button>
            {onBookmark && (
              <button
                type="button"
                className="post-action-btn"
                aria-label={post.bookmarked_by_me ? 'Remove bookmark' : 'Save post'}
                style={post.bookmarked_by_me ? { color: '#1D9BF0' } : undefined}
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
    </article>
  );
}
