import { Lock } from 'lucide-react';
import { VerifiedBadge, AffiliateBadge } from './VerifiedBadge';
import { formatRelativeTime, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { PostMediaGrid } from './PostMediaGrid';
import { RichPostText } from './RichPostText';

type EmbeddedPost = NonNullable<FeedPost['quoted_post']>;

interface QuotedPostEmbedProps {
  quoted: EmbeddedPost;
  interactive?: boolean;
  onOpenPost?: (postId: string) => void;
  onOpenProfile?: (usernameOrId: string) => void;
  onClickHashtag?: (tag: string) => void;
}

export function QuotedPostEmbed({
  quoted,
  interactive = true,
  onOpenPost,
  onOpenProfile,
  onClickHashtag,
}: QuotedPostEmbedProps) {
  if (quoted.is_deleted) {
    return (
      <div
        style={{
          marginTop: 10,
          border: '1px solid var(--border-hairline)',
          borderRadius: 'var(--radius-md)',
          padding: '12px 14px',
          background: 'var(--bg-subtle)',
          color: 'var(--ink-secondary)',
          fontSize: 13.5,
        }}
      >
        This post was deleted by the post author.
      </div>
    );
  }
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={(e) => {
        if (!interactive) return;
        e.stopPropagation();
        onOpenPost?.(quoted.id);
      }}
      onKeyDown={(e) => {
        if (!interactive) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onOpenPost?.(quoted.id);
        }
      }}
      style={{
        marginTop: 10,
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-md)',
        padding: '10px 12px',
        background: 'var(--bg-canvas)',
        cursor: interactive ? 'pointer' : 'default',
        transition: 'background-color 120ms ease',
      }}
    >
      <div className="row" style={{ gap: 6, marginBottom: 4, minWidth: 0 }}>
        <div
          className="row"
          style={{ gap: 6, minWidth: 0, overflow: 'hidden', cursor: interactive && onOpenProfile ? 'pointer' : 'default' }}
          onClick={(e) => {
            if (!interactive || !onOpenProfile) return;
            e.stopPropagation();
            onOpenProfile(quoted.author_username);
          }}
        >
          <Avatar
            name={quoted.author_alias}
            avatarUrl={quoted.author_avatar}
            size={20}
          />
          <strong
            style={{
              fontSize: 13.5,
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {quoted.author_alias}
          </strong>
          {(quoted.author_kyc === 'VERIFIED' || quoted.author_org_verified) && (
            <VerifiedBadge size={13} isOrg={Boolean(quoted.author_org_verified)} />
          )}
          {quoted.author_affiliated_org && (
            <AffiliateBadge org={quoted.author_affiliated_org} size={13} />
          )}
          <span
            className="muted"
            style={{
              fontSize: 12.5,
              minWidth: 0,
              flexShrink: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            @{quoted.author_username}
          </span>
        </div>
        <span className="muted" style={{ fontSize: 12, flexShrink: 0 }}>
          · {formatRelativeTime(quoted.created_at)}
        </span>
      </div>

      {quoted.is_locked ? (
        <div
          className="row muted"
          style={{
            gap: 6,
            marginTop: 6,
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-subtle)',
            fontSize: 12.5,
          }}
        >
          <Lock size={13} />
          <span>Subscribers-only post · Subscribe to @{quoted.author_username} to unlock</span>
        </div>
      ) : (
        <>
          {quoted.content && (
            <p
              style={{
                margin: '2px 0 0',
                fontSize: 14,
                lineHeight: 1.45,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: 'var(--ink-primary)',
              }}
            >
              {interactive && onOpenProfile ? (
                <RichPostText
                  text={quoted.content}
                  onOpenProfile={onOpenProfile}
                  onClickHashtag={onClickHashtag}
                />
              ) : (
                quoted.content
              )}
            </p>
          )}
          {((quoted.media_items && quoted.media_items.length > 0) || quoted.media_url) && (
            <div style={{ marginTop: 6 }}>
              <PostMediaGrid
                items={quoted.media_items}
                fallbackUrl={quoted.media_url}
                protectedMedia={Boolean(quoted.subscribers_only)}
                sensitivity={quoted.media_sensitivity}
                postMeta={{
                  id: quoted.id,
                  author_alias: quoted.author_alias,
                  author_username: quoted.author_username,
                  author_avatar: quoted.author_avatar,
                  author_kyc: quoted.author_kyc,
                  author_org_verified: quoted.author_org_verified,
                  author_affiliated_org: quoted.author_affiliated_org,
                  content: quoted.content,
                  comments_count: 0,
                  reposts_count: 0,
                  likes_count: 0,
                  liked_by_me: false,
                  reposted_by_me: false,
                  onOpenProfile: onOpenProfile ? () => onOpenProfile(quoted.author_username) : undefined,
                  onOpenPost: onOpenPost ? () => onOpenPost(quoted.id) : undefined,
                  onReply: onOpenPost ? () => onOpenPost(quoted.id) : undefined,
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
