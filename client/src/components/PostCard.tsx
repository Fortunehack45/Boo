import { AtSign, BarChart2, Bookmark, Heart, Lock, MapPin, MessageCircle, Repeat2, Share2, ShieldCheck, Users } from 'lucide-react';
import { formatCompactNumber, formatRelativeTime, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { PostMediaGrid } from './PostMediaGrid';
import { RichPostText } from './RichPostText';
import type { SubscribeTarget } from './SubscribeModal';

interface PostCardProps {
  post: FeedPost;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag?: (tag: string) => void;
  onLike: (postId: string) => void;
  onRepost: (postId: string) => void;
  onBookmark?: (postId: string) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
}

export function PostCard({
  post,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onClickHashtag,
  onLike,
  onRepost,
  onBookmark,
  onRequestSubscribe,
}: PostCardProps) {
  const isRepost = post.post_type === 'REPOST' && post.original_post;
  const display = isRepost && post.original_post ? post.original_post : post;
  const targetId = display.id;
  const views = post.views_count ?? display.views_count ?? 0;
  const taggedUsers = display.tagged_users || post.tagged_users || [];
  const isLocked = Boolean(display.is_locked);
  const unlockPrice = display.unlock_price_ngn ?? 5000;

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
    <article className="feed-item" style={{ cursor: 'pointer' }} onClick={() => onOpenPost(targetId)}>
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
            <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
              {formatRelativeTime(display.created_at)}
            </span>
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
              {display.content && (
                <p className="post-body">
                  <RichPostText
                    text={display.content}
                    onOpenProfile={onOpenProfile}
                    onClickHashtag={onClickHashtag}
                  />
                </p>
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
            </>
          )}

          {display.location_tag && (
            <div className="post-location">
              <MapPin size={12} /> {display.location_tag}
            </div>
          )}

          {/* X-style Action Bar: Reply · Repost · Like · Views · Bookmark · Share */}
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
              aria-label="Repost"
              onClick={() => onRepost(targetId)}
            >
              <Repeat2 size={17} />
              <span>{post.reposts_count}</span>
            </button>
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
