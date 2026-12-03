import { Heart, MapPin, Repeat2, ShieldCheck, Users } from 'lucide-react';
import { formatRelativeTime, type FeedPost } from '../api';
import { Avatar } from './Avatar';

interface PostCardProps {
  post: FeedPost;
  onOpenProfile: (usernameOrId: string) => void;
  onLike: (postId: string) => void;
  onRepost: (postId: string) => void;
}

export function PostCard({ post, onOpenProfile, onLike, onRepost }: PostCardProps) {
  const isRepost = post.post_type === 'REPOST' && post.original_post;
  const display = isRepost && post.original_post ? post.original_post : post;
  const targetId = display.id;

  return (
    <article className="card post-card">
      {isRepost && (
        <div className="repost-header" onClick={() => onOpenProfile(post.author_username)}>
          <Repeat2 size={13} />
          <span>
            <strong>{post.author_alias}</strong> reposted · {formatRelativeTime(post.created_at)}
          </span>
        </div>
      )}

      {display.post_type === 'COLLAB' && display.collab_alias && (
        <div className="collab-strip">
          <Users size={12} />
          <span>
            Collab with{' '}
            <button
              type="button"
              className="link-inline"
              onClick={() => onOpenProfile(display.collab_username || display.collab_user_id!)}
            >
              @{display.collab_username}
            </button>
          </span>
        </div>
      )}

      <div className="row" style={{ alignItems: 'flex-start', gap: 11 }}>
        <Avatar
          name={display.author_alias}
          avatarUrl={display.author_avatar}
          size={42}
          onClick={() => onOpenProfile(display.author_username)}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row-between" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
              <button
                type="button"
                className="author-name-btn"
                onClick={() => onOpenProfile(display.author_username)}
              >
                {display.author_alias}
              </button>
              {display.author_kyc === 'VERIFIED' && (
                <ShieldCheck size={14} color="#0F6E52" aria-label="Verified 18+" />
              )}
              <span className="muted" style={{ fontSize: 12.5 }}>
                @{display.author_username}
              </span>
            </div>
            <span className="muted" style={{ fontSize: 12, flexShrink: 0 }}>
              {formatRelativeTime(display.created_at)}
            </span>
          </div>

          <p className="post-body">{display.content}</p>

          {display.media_url && display.media_url.startsWith('http') && (
            <img src={display.media_url} alt="Post attachment" className="post-media" />
          )}

          {display.location_tag && (
            <div className="post-location">
              <MapPin size={12} /> {display.location_tag}
            </div>
          )}

          <div className="post-actions">
            <button
              type="button"
              className={`post-action-btn ${post.liked_by_me ? 'active-like' : ''}`}
              onClick={() => onLike(targetId)}
            >
              <Heart size={15} fill={post.liked_by_me ? 'currentColor' : 'none'} />
              <span>{post.likes_count}</span>
            </button>
            <button
              type="button"
              className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`}
              onClick={() => onRepost(targetId)}
            >
              <Repeat2 size={16} />
              <span>{post.reposts_count}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
