import { useState } from 'react';
import { Heart, MapPin, MessageCircle, Repeat2, ShieldCheck, Users } from 'lucide-react';
import { formatRelativeTime, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { CommentThread } from './CommentThread';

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

  const [showComments, setShowComments] = useState(false);
  const [commentCount, setCommentCount] = useState(post.comments_count ?? 0);

  return (
    <article className="feed-item">
      {isRepost && (
        <div className="repost-header" onClick={() => onOpenProfile(post.author_username)}>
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
            <div className="collab-strip">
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
                onClick={() => onOpenProfile(display.author_username)}
              >
                {display.author_alias}
              </button>
              {display.author_kyc === 'VERIFIED' && (
                <ShieldCheck size={14} color="#0B7A5C" style={{ flexShrink: 0 }} aria-label="Verified 18+" />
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
              className={`post-action-btn ${showComments ? 'active-comment' : ''}`}
              onClick={() => setShowComments((v) => !v)}
            >
              <MessageCircle size={16} />
              <span>{commentCount}</span>
            </button>
            <button
              type="button"
              className={`post-action-btn ${post.reposted_by_me ? 'active-repost' : ''}`}
              onClick={() => onRepost(targetId)}
            >
              <Repeat2 size={17} />
              <span>{post.reposts_count}</span>
            </button>
            <button
              type="button"
              className={`post-action-btn ${post.liked_by_me ? 'active-like' : ''}`}
              onClick={() => onLike(targetId)}
            >
              <Heart size={16} fill={post.liked_by_me ? 'currentColor' : 'none'} />
              <span>{post.likes_count}</span>
            </button>
          </div>

          {showComments && (
            <CommentThread
              postId={targetId}
              onOpenProfile={onOpenProfile}
              onCountChange={setCommentCount}
            />
          )}
        </div>
      </div>
    </article>
  );
}
