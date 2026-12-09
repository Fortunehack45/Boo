import { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, Heart, Info, MessageCircle, Repeat2 } from 'lucide-react';
import { apiRequest, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { getRegisteredAvatarShape } from '../avatarShapes';
import { RichDisplayName } from './RichPostText';
import { VerifiedBadge } from './VerifiedBadge';

interface AnalyticsData {
  impressions: number;
  engagements: number;
  detail_expands: number;
  profile_visits: number;
  likes: number;
  reposts: number;
  quotes: number;
  replies: number;
  bookmarks: number;
}

const METRIC_INFO: Record<string, { title: string; body: string }> = {
  impressions: {
    title: 'Impressions',
    body: 'Total times this post was viewed on Boo timelines, profiles, and search.',
  },
  engagements: {
    title: 'Engagements',
    body: 'Total interactions with this post including likes, reposts, quotes, replies, bookmarks, detail expands, and profile visits.',
  },
  detail_expands: {
    title: 'Detail expands',
    body: 'Times people tapped this post to open the full conversation view.',
  },
  profile_visits: {
    title: 'Profile visits',
    body: 'Times people visited your profile directly from this post.',
  },
  bookmarks: {
    title: 'Bookmarks',
    body: 'Times people saved this post to their private Bookmarks.',
  },
};

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function PostAnalyticsModal({
  postId,
  onClose,
}: {
  postId: string | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [post, setPost] = useState<FeedPost | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [activeInfoKey, setActiveInfoKey] = useState<string | null>(null);

  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    setLoading(true);
    setActiveInfoKey(null);
    apiRequest<{ post: FeedPost; analytics: AnalyticsData }>(`/api/posts/${encodeURIComponent(postId)}/analytics`)
      .then((res) => {
        if (cancelled) return;
        setPost(res.post);
        setAnalytics(res.analytics);
      })
      .catch(async () => {
        try {
          const fallback = await apiRequest<{ post: FeedPost }>(`/api/posts/${encodeURIComponent(postId)}`);
          if (cancelled || !fallback?.post) return;
          const p = fallback.post;
          const likes = Number(p.likes_count || 0);
          const reposts = Number(p.reposts_count || 0);
          const quotes = Number(p.quotes_count || 0);
          const replies = Number(p.comments_count || 0);
          const bookmarks = Number(p.bookmarks_count || 0);
          setPost(p);
          setAnalytics({
            impressions: Number(p.views_count || 0),
            engagements: likes + reposts + quotes + replies + bookmarks,
            detail_expands: 0,
            profile_visits: 0,
            likes,
            reposts,
            quotes,
            replies,
            bookmarks,
          });
        } catch {
          if (!cancelled) setAnalytics(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  if (!postId) return null;

  const firstMedia = post?.media_items?.[0]?.url || post?.media_url || '';
  const dateLabel = post?.created_at
    ? new Date(post.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Post activity"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        background: 'var(--bg-canvas)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Top Bar */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          padding: 'calc(10px + var(--safe-top, 0px)) 16px 10px',
          borderBottom: '1px solid var(--border-hairline)',
          background: 'var(--bg-canvas)',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Back"
          onClick={onClose}
          style={{ width: 36, height: 36 }}
        >
          <ArrowLeft size={20} />
        </button>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>
          Post activity
        </h2>
      </header>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 16px calc(28px + var(--safe-bottom, 0px))',
          maxWidth: 600,
          width: '100%',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>Post Analytics</div>

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Preview Card Skeleton */}
            <div style={{ background: 'var(--bg-subtle)', borderRadius: 16, padding: 14, display: 'flex', gap: 12 }}>
              <div className="boo-skeleton" style={{ width: 58, height: 58, borderRadius: 10, flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  <div className="boo-skeleton" style={{ width: 20, height: 20, borderRadius: '50%' }} />
                  <div className="boo-skeleton" style={{ width: 96, height: 14, borderRadius: 6 }} />
                  <div className="boo-skeleton" style={{ width: 72, height: 13, borderRadius: 6 }} />
                </div>
                <div className="boo-skeleton" style={{ width: '92%', height: 13, borderRadius: 6 }} />
                <div className="boo-skeleton" style={{ width: '64%', height: 13, borderRadius: 6 }} />
              </div>
            </div>
            {/* 3-Column Quick Engagement Bar Skeleton */}
            <div style={{ background: 'var(--bg-subtle)', borderRadius: 16, padding: '16px 8px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', placeItems: 'center' }}>
              {[0, 1, 2].map((i) => (
                <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                  <div className="boo-skeleton" style={{ width: 18, height: 18, borderRadius: '50%' }} />
                  <div className="boo-skeleton" style={{ width: 32, height: 18, borderRadius: 6 }} />
                </div>
              ))}
            </div>
            {/* Impressions + 2x2 Metrics Grid Skeleton */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18, paddingTop: 4 }}>
              <div>
                <div className="boo-skeleton" style={{ width: 96, height: 14, borderRadius: 6 }} />
                <div className="boo-skeleton" style={{ width: 64, height: 30, borderRadius: 8, marginTop: 6 }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i}>
                    <div className="boo-skeleton" style={{ width: 104, height: 14, borderRadius: 6 }} />
                    <div className="boo-skeleton" style={{ width: 48, height: 24, borderRadius: 8, marginTop: 6 }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : !post || !analytics ? (
          <div className="muted" style={{ padding: '24px 0', fontSize: 14 }}>
            Could not load analytics for this post.
          </div>
        ) : (
          <>
            {/* Compact Post Preview Card */}
            <div
              style={{
                background: 'var(--bg-subtle)',
                borderRadius: 16,
                padding: 14,
                display: 'flex',
                gap: 12,
                alignItems: 'flex-start',
              }}
            >
              {firstMedia ? (
                <img
                  src={firstMedia}
                  alt=""
                  style={{ width: 58, height: 58, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                />
              ) : null}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Avatar
                    name={post.author_alias}
                    avatarUrl={post.author_avatar}
                    size={20}
                    shape={post.author_org_verified ? 'square' : getRegisteredAvatarShape(post.author_id)}
                  />
                  <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink-primary)' }}>
                    <RichDisplayName name={post.author_alias} emojiSize={14} />
                  </span>
                  {(post.author_kyc === 'VERIFIED' || post.author_org_verified) && (
                    <VerifiedBadge size={13} isOrg={Boolean(post.author_org_verified)} />
                  )}
                  <span className="muted" style={{ fontSize: 13 }}>
                    @{post.author_username} · {dateLabel}
                  </span>
                </div>
                <div
                  style={{
                    marginTop: 6,
                    fontSize: 14,
                    color: 'var(--ink-primary)',
                    lineHeight: 1.4,
                    display: '-webkit-box',
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {post.content || (post.quoted_post ? `Quoted @${post.quoted_post.author_username}` : 'Media post')}
                </div>
              </div>
            </div>

            {/* 3-Column Quick Engagement Bar */}
            <div
              style={{
                background: 'var(--bg-subtle)',
                borderRadius: 16,
                padding: '14px 8px',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                textAlign: 'center',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <Heart size={18} style={{ color: 'var(--ink-muted)' }} />
                <strong style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>
                  {formatCompact(analytics.likes)}
                </strong>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <Repeat2 size={18} style={{ color: 'var(--ink-muted)' }} />
                <strong style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>
                  {formatCompact(analytics.reposts + analytics.quotes)}
                </strong>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <MessageCircle size={18} style={{ color: 'var(--ink-muted)' }} />
                <strong style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>
                  {formatCompact(analytics.replies)}
                </strong>
              </div>
            </div>

            {/* Detailed Analytics Grid */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18, paddingTop: 4 }}>
              <div>
                <button
                  type="button"
                  onClick={() => setActiveInfoKey((k) => (k === 'impressions' ? null : 'impressions'))}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    color: 'var(--ink-secondary)',
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span>Impressions</span>
                  <Info size={14} />
                </button>
                <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--ink-primary)', marginTop: 4 }}>
                  {analytics.impressions.toLocaleString()}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
                <div>
                  <button
                    type="button"
                    onClick={() => setActiveInfoKey((k) => (k === 'engagements' ? null : 'engagements'))}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--ink-secondary)',
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Engagements</span>
                    <Info size={14} />
                  </button>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink-primary)', marginTop: 4 }}>
                    {analytics.engagements.toLocaleString()}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setActiveInfoKey((k) => (k === 'detail_expands' ? null : 'detail_expands'))}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--ink-secondary)',
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Detail expands</span>
                    <Info size={14} />
                  </button>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink-primary)', marginTop: 4 }}>
                    {analytics.detail_expands.toLocaleString()}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setActiveInfoKey((k) => (k === 'profile_visits' ? null : 'profile_visits'))}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--ink-secondary)',
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Profile visits</span>
                    <Info size={14} />
                  </button>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink-primary)', marginTop: 4 }}>
                    {analytics.profile_visits.toLocaleString()}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setActiveInfoKey((k) => (k === 'bookmarks' ? null : 'bookmarks'))}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--ink-secondary)',
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <Bookmark size={13} />
                    <span>Bookmarks</span>
                    <Info size={14} />
                  </button>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink-primary)', marginTop: 4 }}>
                    {analytics.bookmarks.toLocaleString()}
                  </div>
                </div>
              </div>

              {activeInfoKey && METRIC_INFO[activeInfoKey] && (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    borderRadius: 14,
                    padding: '12px 14px',
                    fontSize: 13,
                    color: 'var(--ink-secondary)',
                    lineHeight: 1.45,
                  }}
                >
                  <strong style={{ color: 'var(--ink-primary)', display: 'block', marginBottom: 2 }}>
                    {METRIC_INFO[activeInfoKey].title}
                  </strong>
                  {METRIC_INFO[activeInfoKey].body}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
