import { AtSign, BarChart2, Bookmark, Heart, MapPin, MessageCircle, Repeat2, Share2, ShieldCheck, Users } from 'lucide-react';
import { formatCompactNumber, formatRelativeTime, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { PostMediaGrid } from './PostMediaGrid';
import { RichPostText } from './RichPostText';

interface PostCardProps {
  post: FeedPost;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag?: (tag: string) => void;
  onLike: (postId: string) => void;
  onRepost: (postId: string) => void;
  onBookmark?: (postId: string) => void;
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
}: PostCardProps) {
  const isRepost = post.post_type === 'REPOST' && post.original_post;
  const display = isRepost && post.original_post ? post.original_post : post;
  const targetId = display.id;
  const views = post.views_count ?? display.views_count ?? 0;
  const taggedUsers = display.tagged_users || post.tagged_users || [];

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

          <PostMediaGrid items={display.media_items} fallbackUrl={display.media_url} />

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
