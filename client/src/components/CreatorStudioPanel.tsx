import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  BookOpen,
  ChevronRight,
  Gift,
  HelpCircle,
  MessageSquare,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { apiRequest, type FeedPost } from '../api';
import { Avatar } from './Avatar';
import { getRegisteredAvatarShape } from '../avatarShapes';
import { RichDisplayName } from './RichPostText';

type StudioSubView = 'home' | 'rewards' | 'subscriptions' | 'analytics' | 'inspiration' | 'academy' | 'support' | 'learn';

interface StudioData {
  analytics: {
    postsCount: number;
    impressions: number;
    engagements: number;
    detail_expands: number;
    profile_visits: number;
    likes: number;
    reposts: number;
    replies: number;
    quotes: number;
    bookmarks: number;
  };
  topPosts: FeedPost[];
}

export function CreatorStudioPanel({
  currentUserId,
  onBack,
  onOpenPost,
  onOpenAnalytics,
}: {
  currentUserId?: string;
  onBack: () => void;
  onOpenPost: (postId: string) => void;
  onOpenAnalytics: (postId: string) => void;
}) {
  const [view, setView] = useState<StudioSubView>('home');
  const [data, setData] = useState<StudioData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiRequest<StudioData>('/api/creator/studio')
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const titleMap: Record<StudioSubView, string> = {
    home: 'Creator Studio',
    rewards: 'Original Content Rewards',
    subscriptions: 'Subscriptions',
    analytics: 'Account Analytics',
    inspiration: 'Inspiration',
    academy: 'Creator Academy',
    support: 'Creator Support',
    learn: 'About Creator Studio',
  };

  const renderRow = ({
    icon,
    title,
    subtitle,
    badge,
    badgeTone = 'muted',
    onClick,
  }: {
    icon: React.ReactNode;
    title: string;
    subtitle?: string;
    badge?: string;
    badgeTone?: 'muted' | 'emerald';
    onClick: () => void;
  }) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '13px 4px',
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flex: 1 }}>
        <div style={{ color: 'var(--ink-primary)', display: 'inline-flex', flexShrink: 0 }}>{icon}</div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--ink-primary)', lineHeight: 1.25 }}>
            {title}
          </div>
          {subtitle && (
            <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 2, lineHeight: 1.3 }}>
              {subtitle}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {badge && (
          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              background: badgeTone === 'emerald' ? 'var(--safe-emerald-bg)' : 'var(--bg-subtle)',
              color: badgeTone === 'emerald' ? 'var(--safe-emerald)' : 'var(--ink-secondary)',
            }}
          >
            {badge}
          </span>
        )}
        <ChevronRight size={17} style={{ color: 'var(--ink-muted)' }} />
      </div>
    </button>
  );

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-canvas)' }}>
      {/* Sticky Top Header (Centered Title, Zero Duplicate Bar Gap) */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          display: 'grid',
          gridTemplateColumns: '36px 1fr 36px',
          alignItems: 'center',
          padding: 'calc(8px + var(--safe-top, 0px)) 12px 8px',
          borderBottom: '1px solid var(--border-hairline)',
          background: 'var(--bg-canvas)',
        }}
      >
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Back"
          onClick={() => (view === 'home' ? onBack() : setView('home'))}
          style={{ width: 36, height: 36 }}
        >
          <ArrowLeft size={20} />
        </button>
        <h2
          style={{
            margin: 0,
            fontSize: 17.5,
            fontWeight: 800,
            color: 'var(--ink-primary)',
            textAlign: 'center',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {titleMap[view]}
        </h2>
        <div style={{ width: 36, height: 36 }} />
      </header>

      <div style={{ padding: '10px 16px calc(80px + var(--safe-bottom, 0px))', maxWidth: 620, margin: '0 auto' }}>
        {view === 'home' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Programs Section */}
            <section>
              <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--ink-primary)', marginBottom: 4 }}>
                Programs
              </div>
              {renderRow({
                icon: <Gift size={21} />,
                title: 'Original Content Rewards',
                subtitle: 'Earn from your posts',
                badge: 'Coming soon',
                onClick: () => setView('rewards'),
              })}
              {renderRow({
                icon: <UserPlus size={21} />,
                title: 'Subscriptions',
                subtitle: 'Offer exclusive posts to subscribers',
                badge: 'Coming soon',
                onClick: () => setView('subscriptions'),
              })}
            </section>

            {/* Tools Section */}
            <section>
              <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--ink-primary)', marginBottom: 4 }}>
                Tools
              </div>
              {renderRow({
                icon: <BarChart2 size={21} />,
                title: 'Analytics',
                subtitle: 'Account-wide reach and growth',
                badge: 'Coming soon',
                onClick: () => setView('analytics'),
              })}
              {renderRow({
                icon: <Sparkles size={21} />,
                title: 'Inspiration',
                subtitle: 'Top posts by engagement',
                onClick: () => setView('inspiration'),
              })}
              {renderRow({
                icon: <BookOpen size={21} />,
                title: 'Creator Academy',
                subtitle: 'Tips and guides for creators',
                badge: 'New',
                badgeTone: 'emerald',
                onClick: () => setView('academy'),
              })}
            </section>

            {/* Support Section */}
            <section>
              <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--ink-primary)', marginBottom: 4 }}>
                Support
              </div>
              {renderRow({
                icon: <MessageSquare size={21} />,
                title: 'Contact support',
                onClick: () => setView('support'),
              })}
              {renderRow({
                icon: <HelpCircle size={21} />,
                title: 'Learn more',
                onClick: () => setView('learn'),
              })}
            </section>
          </div>
        )}

        {(view === 'rewards' || view === 'subscriptions' || view === 'analytics') && (
          <div
            style={{
              background: 'var(--bg-subtle)',
              borderRadius: 18,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <span
              style={{
                alignSelf: 'flex-start',
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                background: 'var(--safe-emerald-bg)',
                color: 'var(--safe-emerald)',
              }}
            >
              Coming soon
            </span>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>
              {view === 'rewards'
                ? 'Original Content Rewards on Boo'
                : view === 'analytics'
                  ? 'Account Analytics on Boo'
                  : 'Creator Subscriptions on Boo'}
            </h3>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
              {view === 'rewards'
                ? 'Creator payouts for high-engagement original posts and threads are coming soon. Eligibility criteria are currently being finalized.'
                : view === 'analytics'
                  ? 'Account-wide Creator Analytics dashboards are coming soon. You can still view live Post Analytics on any individual post by tapping its Views icon.'
                  : 'Subscriptions are moving into Creator Studio and are currently paused while monetization eligibility criteria are finalized.'}
            </p>
          </div>
        )}

        {view === 'inspiration' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {loading || !data ? (
              <div className="boo-skeleton" style={{ height: 180, borderRadius: 16 }} />
            ) : data.topPosts.length === 0 ? (
              <div className="muted" style={{ fontSize: 14 }}>No posts available yet.</div>
            ) : (
              data.topPosts.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onOpenPost(p.id)}
                  style={{
                    background: 'var(--bg-subtle)',
                    borderRadius: 16,
                    padding: 14,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="row" style={{ gap: 8, minWidth: 0 }}>
                      <Avatar
                        name={p.author_alias}
                        avatarUrl={p.author_avatar}
                        size={28}
                        shape={p.author_org_verified ? 'square' : getRegisteredAvatarShape(p.author_id)}
                      />
                      <span style={{ fontWeight: 700, fontSize: 14 }}>
                        <RichDisplayName name={p.author_alias} emojiSize={14} />
                      </span>
                      <span className="muted" style={{ fontSize: 12.5 }}>@{p.author_username}</span>
                    </div>
                    {currentUserId && p.author_id === currentUserId && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ height: 28, fontSize: 12, color: 'var(--safe-emerald)' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenAnalytics(p.id);
                        }}
                      >
                        <BarChart2 size={13} /> Analytics
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--ink-primary)', lineHeight: 1.4 }}>{p.content}</div>
                  <div className="muted" style={{ fontSize: 12.5, display: 'flex', gap: 14 }}>
                    <span>{p.views_count || 0} views</span>
                    <span>{p.likes_count} likes</span>
                    <span>{p.reposts_count} reposts</span>
                    <span>{p.comments_count} replies</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {view === 'academy' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[
              {
                title: '1. Collaborate to reach new audiences',
                body: 'Invite up to 5 verified collaborators on a post so your content appears natively to every collaborator’s followers.',
              },
              {
                title: '2. Track Post Analytics on every post',
                body: 'Tap the Views chart icon on any post to inspect Impressions, Engagements, Detail expands, and Profile visits.',
              },
              {
                title: '3. Verify your account for Premium tools',
                body: 'Verified accounts unlock Premium perks on Boo, including custom emojis and upcoming Creator Studio monetization programs.',
              },
            ].map((tip) => (
              <div key={tip.title} style={{ background: 'var(--bg-subtle)', borderRadius: 16, padding: 16 }}>
                <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>{tip.title}</div>
                <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>{tip.body}</div>
              </div>
            ))}
          </div>
        )}

        {(view === 'support' || view === 'learn') && (
          <div style={{ background: 'var(--bg-subtle)', borderRadius: 18, padding: 20, lineHeight: 1.55, fontSize: 14, color: 'var(--ink-secondary)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 800, color: 'var(--ink-primary)' }}>
              {view === 'support' ? 'Boo Creator Support' : 'About Boo Creator Studio'}
            </h3>
            {view === 'support'
              ? 'Need help with your creator account, verification, or analytics? Reach out to @boo_developers or @boo directly on Boo.'
              : 'Creator Studio brings your post analytics, content inspiration, and upcoming monetization programs (Original Content Rewards and Subscriptions) into one place.'}
          </div>
        )}
      </div>
    </div>
  );
}
