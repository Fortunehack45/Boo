import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Pin, Plus, Users } from 'lucide-react';
import { apiRequest, getCached, setCached, type CommunitySummary, type FeedPost, type ProfileSummary, type User } from '../api';
import { PostCard } from './PostCard';

const CommunitiesDiscoverModal = lazy(() => import('./CommunitiesDiscoverModal').then((m) => ({ default: m.CommunitiesDiscoverModal })));
const ProfileComposeModal = lazy(() => import('./ProfileComposeModal').then((m) => ({ default: m.ProfileComposeModal })));
import type { ReportTarget } from './ReportUserModal';
import type { SubscribeTarget } from './SubscribeModal';
import { SwipePager } from './SwipePager';
import { useControlPlane } from '../lib/controlPlane';
import { SduiRenderer } from './SduiRenderer';

interface HomeFeedProps {
  user: User;
  profiles?: ProfileSummary[];
  refreshKey?: number;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onOpenCommunity?: (communityIdOrSlug: string) => void;
  onSharePost: (post: FeedPost) => void;
  onQuotePost?: (post: FeedPost) => void;
  onClickHashtag: (tag: string) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function HomeFeed({
  user,
  refreshKey = 0,
  onOpenProfile,
  onOpenPost,
  onOpenCommunity,
  onSharePost,
  onQuotePost,
  onClickHashtag,
  onRequestSubscribe,
  onReportUser,
  onToast,
}: HomeFeedProps) {
  const { config: controlConfig, getScreenComponents } = useControlPlane();
  const homeSduiComponents = getScreenComponents('home');
  const [joinedCommunities, setJoinedCommunities] = useState<CommunitySummary[]>(
    () => getCached<CommunitySummary[]>('communities:joined') || []
  );
  const [activeKey, setActiveKey] = useState<string>(() => {
    const saved = sessionStorage.getItem('aegis_home_tab');
    return saved || 'for_you';
  });
  const [postsByTab, setPostsByTab] = useState<Record<string, FeedPost[]>>(() => ({
    for_you: getCached<FeedPost[]>('feed:for_you') || [],
    following: getCached<FeedPost[]>('feed:following') || [],
  }));
  const [loadingByTab, setLoadingByTab] = useState<Record<string, boolean>>({});
  const [composeOpen, setComposeOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const tabs = useMemo(
    () => [
      { key: 'for_you', label: 'For You', community: null as CommunitySummary | null },
      { key: 'following', label: 'Following', community: null as CommunitySummary | null },
      ...joinedCommunities.slice(0, 10).map((c) => ({
        key: `community:${c.id}`,
        label: c.name,
        community: c,
      })),
    ],
    [joinedCommunities]
  );

  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeKey));
  const resolvedKey = tabs[activeIndex]?.key || 'for_you';
  const activeCommunity = tabs[activeIndex]?.community || null;

  const loadJoinedCommunities = async () => {
    try {
      const res = await apiRequest<{ joined: CommunitySummary[] }>('/api/communities');
      const list = res.joined || [];
      setJoinedCommunities(list);
      setCached('communities:joined', list);
    } catch {
      // keep cached
    }
  };

  useEffect(() => {
    loadJoinedCommunities();
  }, [user.id, refreshKey]);

  useEffect(() => {
    sessionStorage.setItem('aegis_home_tab', resolvedKey);
    tabRefs.current[resolvedKey]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [resolvedKey]);

  const loadFeed = async (tabKey = resolvedKey, silent = false) => {
    const cached = getCached<FeedPost[]>(`feed:${tabKey}`);
    if (cached && !silent) {
      setPostsByTab((prev) => ({ ...prev, [tabKey]: cached }));
    } else if (!silent) {
      setLoadingByTab((prev) => ({ ...prev, [tabKey]: true }));
    }
    try {
      const url = tabKey.startsWith('community:')
        ? `/api/feed?tab=community&communityId=${encodeURIComponent(tabKey.slice('community:'.length))}`
        : `/api/feed?tab=${tabKey}`;
      const res = await apiRequest<{ posts: FeedPost[] }>(url);
      const nextPosts = res.posts || [];
      setPostsByTab((prev) => ({ ...prev, [tabKey]: nextPosts }));
      setCached(
        `feed:${tabKey}`,
        nextPosts.filter((p) => !p.subscribers_only && !p.original_post?.subscribers_only)
      );
    } catch (err) {
      if (!silent) onToast(err instanceof Error ? err.message : 'Unable to load feed.', true);
    } finally {
      setLoadingByTab((prev) => ({ ...prev, [tabKey]: false }));
    }
  };

  useEffect(() => {
    loadFeed(resolvedKey, Boolean(postsByTab[resolvedKey]?.length));
  }, [resolvedKey]);

  useEffect(() => {
    if (refreshKey > 0) loadFeed(resolvedKey, true);
  }, [refreshKey]);

  useEffect(() => {
    const resolvedShape: 'circle' | 'square' | undefined =
      user.avatar_shape === 'circle' || user.avatar_shape === 'square' ? user.avatar_shape : undefined;
    const patchAuthor = (p: FeedPost): FeedPost => {
      const next: FeedPost =
        p.author_id === user.id
          ? {
              ...p,
              author_alias: user.display_alias,
              author_username: user.username,
              author_avatar: user.avatar_url,
              author_avatar_shape: resolvedShape,
            }
          : p;
      const nextOrig =
        next.original_post && next.original_post.author_id === user.id
          ? {
              ...next.original_post,
              author_alias: user.display_alias,
              author_username: user.username,
              author_avatar: user.avatar_url,
              author_avatar_shape: resolvedShape,
            }
          : next.original_post;
      const nextQuoted =
        next.quoted_post && next.quoted_post.author_id === user.id
          ? {
              ...next.quoted_post,
              author_alias: user.display_alias,
              author_username: user.username,
              author_avatar: user.avatar_url,
              author_avatar_shape: resolvedShape,
            }
          : next.quoted_post;
      const nextCollabs = Array.isArray(next.collaborators)
        ? next.collaborators.map((c) =>
            c.id === user.id
              ? { ...c, display_alias: user.display_alias, username: user.username, avatar_url: user.avatar_url }
              : c
          )
        : next.collaborators;
      return {
        ...next,
        ...(nextOrig !== next.original_post ? { original_post: nextOrig } : {}),
        ...(nextQuoted !== next.quoted_post ? { quoted_post: nextQuoted } : {}),
        ...(nextCollabs !== next.collaborators ? { collaborators: nextCollabs } : {}),
      };
    };

    setPostsByTab((prev) => {
      const updated: Record<string, FeedPost[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        const mapped = list.map(patchAuthor);
        updated[k] = mapped;
        setCached(
          `feed:${k}`,
          mapped.filter((p) => !p.subscribers_only && !p.original_post?.subscribers_only)
        );
      }
      return updated;
    });
  }, [user.id, user.display_alias, user.username, user.avatar_url, user.avatar_shape]);

  const patchPostInFeed = (postId: string, updater: (p: FeedPost) => FeedPost) => {
    setPostsByTab((prev) => {
      const next: Record<string, FeedPost[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        next[k] = list.map((item) =>
          item.id === postId || item.original_post?.id === postId ? updater(item) : item
        );
      }
      return next;
    });
  };

  const handleLike = async (postId: string) => {
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.liked_by_me;
      return { ...p, liked_by_me: next, likes_count: Math.max(0, (p.likes_count || 0) + (next ? 1 : -1)) };
    };
    patchPostInFeed(postId, toggle);
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    } catch (err) {
      patchPostInFeed(postId, toggle);
      onToast(err instanceof Error ? err.message : 'Could not update like.', true);
    }
  };

  const handleRepost = async (postId: string) => {
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.reposted_by_me;
      nextState = next;
      return { ...p, reposted_by_me: next, reposts_count: Math.max(0, (p.reposts_count || 0) + (next ? 1 : -1)) };
    };
    patchPostInFeed(postId, toggle);
    onToast(nextState ? 'Reposted to your profile.' : 'Repost removed.');
    try {
      await apiRequest<{ reposted: boolean }>(`/api/posts/${postId}/repost`, { method: 'POST' });
    } catch (err) {
      patchPostInFeed(postId, toggle);
      onToast(err instanceof Error ? err.message : 'Could not repost.', true);
    }
  };

  const handleBookmark = async (postId: string) => {
    let nextState = true;
    const toggle = (p: FeedPost): FeedPost => {
      const next = !p.bookmarked_by_me;
      nextState = next;
      return { ...p, bookmarked_by_me: next, bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (next ? 1 : -1)) };
    };
    patchPostInFeed(postId, toggle);
    onToast(nextState ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    } catch (err) {
      patchPostInFeed(postId, toggle);
      onToast(err instanceof Error ? err.message : 'Could not update bookmark.', true);
    }
  };

  return (
    <div>
      {/* Scrollable Horizontal Underline Tabs: For You | Following | Joined Communities, with + pinned at right edge */}
      <div className="underline-tabs" style={{ alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: 16,
              background: 'linear-gradient(to right, var(--bg-canvas), transparent)',
              pointerEvents: 'none',
              zIndex: 2,
            }}
          />
          <div
            role="tablist"
            aria-label="Feed filter"
            className="scrollable-tabs"
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              overflowX: 'auto',
              scrollbarWidth: 'none',
              paddingLeft: 4,
              paddingRight: 10,
            }}
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                ref={(el) => {
                  tabRefs.current[t.key] = el;
                }}
                id={t.key === 'for_you' ? 'tab-for-you' : t.key === 'following' ? 'tab-following' : `tab-${t.key}`}
                type="button"
                role="tab"
                aria-selected={resolvedKey === t.key}
                className={`underline-tab ${resolvedKey === t.key ? 'active' : ''}`}
                style={
                  tabs.length <= 2
                    ? { flex: '1 0 0' }
                    : { flex: '0 0 auto', minWidth: '37%', maxWidth: '52%', overflow: 'hidden', textOverflow: 'ellipsis' }
                }
                onClick={() => setActiveKey(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              bottom: 0,
              width: 24,
              background: 'linear-gradient(to left, var(--bg-canvas) 15%, transparent)',
              pointerEvents: 'none',
              zIndex: 2,
            }}
          />
        </div>
        <button
          type="button"
          className="underline-tab"
          aria-label="Discover or create communities"
          title="Discover or create communities"
          style={{
            flex: '0 0 auto',
            width: 42,
            padding: 0,
            color: '#10B981',
          }}
          onClick={() => setDiscoverOpen(true)}
        >
          <Plus size={18} />
        </button>
      </div>

      {(controlConfig.ui.showHomepageBanner || homeSduiComponents.length > 0) && (
        <div style={{ padding: '10px 16px 4px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {controlConfig.ui.showHomepageBanner && (
            <div
              style={{
                borderRadius: 14,
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-subtle)',
                padding: '12px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{controlConfig.ui.homepageBannerTitle}</div>
                {controlConfig.ui.homepageBannerSubtitle && (
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{controlConfig.ui.homepageBannerSubtitle}</div>
                )}
              </div>
              {controlConfig.ui.homepageBannerCtaLabel && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={() => onOpenCommunity?.(controlConfig.ui.homepageBannerCtaTarget || 'explore')}
                >
                  {controlConfig.ui.homepageBannerCtaLabel}
                </button>
              )}
            </div>
          )}
          <SduiRenderer components={homeSduiComponents} />
        </div>
      )}

      {/* Horizontal 60fps Swipe Pager across For You, Following, and Joined Communities */}
      <SwipePager
        activeIndex={activeIndex}
        onChangeIndex={(idx) => {
          const target = tabs[idx];
          if (target) setActiveKey(target.key);
        }}
      >
        {tabs.map((t) => {
          const list = postsByTab[t.key] || [];
          const isLoading = Boolean(loadingByTab[t.key]) && list.length === 0;
          return (
            <div key={t.key}>
              {t.community && (
                <div
                  className="row-between clickable"
                  onClick={() => onOpenCommunity?.(t.community!.id)}
                  style={{
                    padding: '10px 16px',
                    borderBottom: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                  }}
                >
                  <div className="row" style={{ gap: 10, minWidth: 0 }}>
                    <div
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        overflow: 'hidden',
                        background: 'var(--bg-canvas)',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {t.community.avatar_url ? (
                        <img src={t.community.avatar_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <Users size={15} color="#10B981" />
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t.community.name}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {t.community.member_count.toLocaleString()} {t.community.member_count === 1 ? 'member' : 'members'} · Rules & Info
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={16} className="muted" />
                </div>
              )}

              {isLoading ? (
                <div aria-busy="true" aria-label="Loading feed">
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        gap: 12,
                        padding: '14px 16px',
                        borderBottom: '1px solid var(--border-hairline)',
                      }}
                    >
                      <div className="boo-skeleton" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-between" style={{ marginBottom: 8 }}>
                          <div className="row" style={{ gap: 6 }}>
                            <div className="boo-skeleton" style={{ width: 96, height: 14, borderRadius: 6 }} />
                            <div className="boo-skeleton" style={{ width: 68, height: 12, borderRadius: 6 }} />
                          </div>
                          <div className="boo-skeleton" style={{ width: 24, height: 12, borderRadius: 6 }} />
                        </div>
                        <div className="boo-skeleton" style={{ width: '94%', height: 13, borderRadius: 6, marginBottom: 6 }} />
                        <div className="boo-skeleton" style={{ width: idx % 2 === 0 ? '72%' : '58%', height: 13, borderRadius: 6, marginBottom: 10 }} />
                        {(idx === 1 || idx === 4) && (
                          <div className="boo-skeleton" style={{ width: '100%', height: 190, borderRadius: 14, marginBottom: 10 }} />
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', maxWidth: 260, paddingTop: 2 }}>
                          <div className="boo-skeleton" style={{ width: 30, height: 13, borderRadius: 999 }} />
                          <div className="boo-skeleton" style={{ width: 30, height: 13, borderRadius: 999 }} />
                          <div className="boo-skeleton" style={{ width: 30, height: 13, borderRadius: 999 }} />
                          <div className="boo-skeleton" style={{ width: 30, height: 13, borderRadius: 999 }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : list.length === 0 ? (
                <div className="section-pad" style={{ textAlign: 'center', padding: 36 }}>
                  <div style={{ fontWeight: 600 }}>No posts yet</div>
                  <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
                    {t.key === 'following'
                      ? 'Follow people in Search to see their posts here.'
                      : t.community
                        ? `Be the first to post in ${t.community.name}.`
                        : 'Share the first post with the community.'}
                  </p>
                </div>
              ) : (
                list.map((post) => (
                  <div key={post.id}>
                    {t.community && post.is_community_pinned && (
                      <div className="muted row" style={{ gap: 6, padding: '8px 16px 0', fontSize: 12, fontWeight: 600 }}>
                        <Pin size={12} /> Pinned by Community mods
                      </div>
                    )}
                    <PostCard
                      post={post}
                      currentUserId={user.id}
                      onOpenProfile={onOpenProfile}
                      onOpenPost={onOpenPost}
                      onOpenCommunity={onOpenCommunity}
                      onSharePost={onSharePost}
                      onClickHashtag={onClickHashtag}
                      onLike={handleLike}
                      onRepost={handleRepost}
                      onQuotePost={onQuotePost}
                      onBookmark={handleBookmark}
                      onEdit={async (postId, payload) => {
                        try {
                          await apiRequest(`/api/posts/${postId}`, { method: 'PATCH', body: payload });
                          await loadFeed(t.key, true);
                          onToast('Post updated.');
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Unable to edit post.', true);
                        }
                      }}
                      onDelete={async (postId) => {
                        try {
                          await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
                          await loadFeed(t.key, true);
                          onToast('Post deleted.');
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Unable to delete post.', true);
                        }
                      }}
                      onReportUser={onReportUser}
                      onRequestSubscribe={onRequestSubscribe}
                    />
                  </div>
                ))
              )}
            </div>
          );
        })}
      </SwipePager>

      {!composeOpen && (
        <button
          id="btn-home-new-post"
          type="button"
          aria-label="Create new post"
          onClick={() => setComposeOpen(true)}
          style={{
            position: 'fixed',
            bottom: 'calc(74px + env(safe-area-inset-bottom))',
            right: 'max(16px, calc((100vw - 580px) / 2 + 16px))',
            zIndex: 35,
            width: 52,
            height: 52,
            borderRadius: '50%',
            border: 'none',
            background: 'var(--safe-emerald)',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 6px 20px rgba(14, 124, 95, 0.36)',
            cursor: 'pointer',
          }}
        >
          <Plus size={24} strokeWidth={2.4} />
        </button>
      )}

      {(composeOpen || discoverOpen) && (
        <Suspense fallback={null}>
          {composeOpen && (
            <ProfileComposeModal
              user={user}
              open={composeOpen}
              defaultCommunity={activeCommunity}
              onClose={() => setComposeOpen(false)}
              onPublished={async () => {
                await loadFeed(resolvedKey, true);
              }}
              onToast={onToast}
            />
          )}

          {discoverOpen && (
            <CommunitiesDiscoverModal
              open={discoverOpen}
              user={user}
              onClose={() => setDiscoverOpen(false)}
              onJoinedChange={loadJoinedCommunities}
              onOpenCommunity={(cid) => {
                if (onOpenCommunity) onOpenCommunity(cid);
                else setActiveKey(`community:${cid}`);
              }}
              onToast={onToast}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
