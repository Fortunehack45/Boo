import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Edit3, Pin, Plus, Share2, Shield, Users } from 'lucide-react';
import { apiRequest, type CommunitySummary, type FeedPost, type User } from '../api';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';
import { SwipePager } from './SwipePager';
import { VerifiedBadge } from './VerifiedBadge';

interface CommunityMemberItem {
  id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  kyc_status: string;
  org_verified?: boolean | number;
  role: 'admin' | 'moderator' | 'member';
  status: 'active' | 'pending';
}

export function CommunityDetailView({
  communityId,
  user,
  onBack,
  onComposeInCommunity,
  onOpenProfile,
  onOpenPost,
  onJoinedChange,
  onToast,
}: {
  communityId: string;
  user: User;
  onBack: () => void;
  onComposeInCommunity: (community: CommunitySummary) => void;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onJoinedChange: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [community, setCommunity] = useState<CommunitySummary | null>(null);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [members, setMembers] = useState<CommunityMemberItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tabIdx, setTabIdx] = useState(0);
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        community: CommunitySummary;
        posts: FeedPost[];
        members: CommunityMemberItem[];
      }>(`/api/communities/${encodeURIComponent(communityId)}`);
      setCommunity(res.community);
      setPosts(res.posts || []);
      setMembers(res.members || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load community.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [communityId]);

  const handleJoinLeave = async () => {
    if (!community) return;
    try {
      if (community.my_status === 'active') {
        await apiRequest(`/api/communities/${encodeURIComponent(community.id)}/leave`, { method: 'POST' });
        onToast(`Left ${community.name}.`);
      } else {
        const res = await apiRequest<{ status: string }>(`/api/communities/${encodeURIComponent(community.id)}/join`, {
          method: 'POST',
        });
        onToast(res.status === 'pending' ? 'Join request sent.' : `Joined ${community.name}!`);
      }
      onJoinedChange();
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed.', true);
    }
  };

  const handleShare = async () => {
    if (!community) return;
    const url = `${window.location.origin}/c/${community.slug || community.id}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Community link copied! Paste it in a post to share.');
    } catch {
      onToast(url);
    }
  };

  const handlePinPost = async (postId: string) => {
    if (!community) return;
    try {
      const res = await apiRequest<{ pinned: boolean }>(
        `/api/communities/${encodeURIComponent(community.id)}/pin/${encodeURIComponent(postId)}`,
        { method: 'POST' }
      );
      onToast(res.pinned ? 'Pinned post in community.' : 'Unpinned post.');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to pin post.', true);
    }
  };

  const handleMemberAction = async (targetId: string, action: string) => {
    if (!community) return;
    try {
      await apiRequest(`/api/communities/${encodeURIComponent(community.id)}/members/${encodeURIComponent(targetId)}`, {
        method: 'POST',
        body: { action },
      });
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed.', true);
    }
  };

  const isMod = community?.my_role === 'admin' || community?.my_role === 'moderator';

  return (
    <div>
      <div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-hairline)', position: 'sticky', top: 0, zIndex: 25, background: 'var(--bg-canvas)' }}>
        <div className="row" style={{ gap: 10 }}>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onBack} aria-label="Back">
            <ArrowLeft size={20} />
          </button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 15.5 }}>{community?.name || 'Community'}</div>
            {community && (
              <div className="muted" style={{ fontSize: 12 }}>
                {community.member_count.toLocaleString()} {community.member_count === 1 ? 'member' : 'members'}
              </div>
            )}
          </div>
        </div>
        {community && (
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn btn-ghost btn-icon" onClick={handleShare} title="Share community link">
              <Share2 size={17} />
            </button>
            {community.my_status === 'active' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 999, height: 32 }}
                onClick={() => onComposeInCommunity(community)}
              >
                <Plus size={14} /> Post
              </button>
            )}
          </div>
        )}
      </div>

      {loading && !community ? (
        <div className="muted" style={{ textAlign: 'center', padding: 40 }}>Loading community…</div>
      ) : community ? (
        <>
          {community.banner_url && (
            <div style={{ height: 120, background: '#111', overflow: 'hidden' }}>
              <img src={community.banner_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            </div>
          )}

          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
            <div className="row-between" style={{ gap: 12, alignItems: 'flex-start' }}>
              <div className="row" style={{ gap: 12, alignItems: 'center', minWidth: 0 }}>
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 14,
                    overflow: 'hidden',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {community.avatar_url ? (
                    <img src={community.avatar_url} alt={community.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Users size={24} color="#10B981" />
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{community.name}</h2>
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                    {community.member_count.toLocaleString()} {community.member_count === 1 ? 'member' : 'members'} · {community.join_mode === 'restricted' ? 'Restricted' : 'Open'}
                  </div>
                </div>
              </div>
              {community.creator_id !== user.id && (
                <button
                  type="button"
                  className={`btn btn-sm ${community.my_status === 'active' ? 'btn-secondary' : 'btn-primary'}`}
                  style={{ borderRadius: 999 }}
                  onClick={handleJoinLeave}
                >
                  {community.my_status === 'active' ? <><Check size={13} /> Joined</> : community.my_status === 'pending' ? 'Pending' : 'Join'}
                </button>
              )}
            </div>
            {editingBio && isMod ? (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <textarea
                  className="textarea"
                  rows={3}
                  maxLength={500}
                  placeholder="Write a bio for this community…"
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  style={{ width: '100%', borderRadius: 10, fontSize: 13.5 }}
                />
                <div className="row-between">
                  <span className="muted" style={{ fontSize: 11.5 }}>{bioDraft.length}/500</span>
                  <div className="row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingBio(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={savingBio}
                      style={{ borderRadius: 999 }}
                      onClick={async () => {
                        setSavingBio(true);
                        try {
                          await apiRequest(`/api/communities/${encodeURIComponent(community.id)}`, {
                            method: 'PATCH',
                            body: { description: bioDraft.trim() },
                          });
                          setEditingBio(false);
                          await load();
                          onToast('Community bio updated.');
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Unable to update bio.', true);
                        } finally {
                          setSavingBio(false);
                        }
                      }}
                    >
                      {savingBio ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: 10 }}>
                {community.description && (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                    {community.description}
                  </p>
                )}
                {isMod && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 26, fontSize: 12, color: '#10B981', padding: '0 4px', marginTop: community.description ? 4 : 0 }}
                    onClick={() => {
                      setBioDraft(community.description || '');
                      setEditingBio(true);
                    }}
                  >
                    <Edit3 size={12} /> {community.description ? 'Edit bio' : 'Add community bio'}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="underline-tabs static-tabs" role="tablist">
            {['Posts', 'Rules', 'Members'].map((label, i) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={tabIdx === i}
                className={`underline-tab ${tabIdx === i ? 'active' : ''}`}
                onClick={() => setTabIdx(i)}
              >
                {label}
              </button>
            ))}
          </div>

          <SwipePager activeIndex={tabIdx} onChangeIndex={setTabIdx}>
            <div>
              {posts.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: 36 }}>
                  No posts in this community yet.
                </div>
              ) : (
                posts.map((p) => (
                  <div key={p.id}>
                    {p.is_community_pinned && (
                      <div className="muted row" style={{ gap: 6, padding: '8px 16px 0', fontSize: 12, fontWeight: 600 }}>
                        <Pin size={12} /> Pinned by Community mods
                      </div>
                    )}
                    <PostCard
                      post={p}
                      currentUserId={user.id}
                      onOpenProfile={onOpenProfile}
                      onOpenPost={onOpenPost}
                      onPinChanged={load}
                      onSharePost={() => {}}
                      onLike={async (pid) => {
                        setPosts((prev) =>
                          prev.map((item) => {
                            if (item.id !== pid) return item;
                            const next = !item.liked_by_me;
                            return { ...item, liked_by_me: next, likes_count: Math.max(0, (item.likes_count || 0) + (next ? 1 : -1)) };
                          })
                        );
                        try {
                          await apiRequest(`/api/posts/${encodeURIComponent(pid)}/like`, { method: 'POST' });
                        } catch {
                          await load();
                        }
                      }}
                      onRepost={async (pid) => {
                        setPosts((prev) =>
                          prev.map((item) => {
                            if (item.id !== pid) return item;
                            const next = !item.reposted_by_me;
                            return { ...item, reposted_by_me: next, reposts_count: Math.max(0, (item.reposts_count || 0) + (next ? 1 : -1)) };
                          })
                        );
                        try {
                          await apiRequest(`/api/posts/${encodeURIComponent(pid)}/repost`, { method: 'POST' });
                        } catch {
                          await load();
                        }
                      }}
                      onToast={onToast}
                    />
                    {isMod && (
                      <div style={{ padding: '0 16px 8px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ fontSize: 11.5, height: 26, color: 'var(--ink-muted)' }}
                          onClick={() => handlePinPost(p.id)}
                        >
                          <Pin size={11} /> {p.is_community_pinned ? 'Unpin from community' : 'Pin as mod'}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div style={{ padding: 16 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>Community Rules</h3>
              {community.rules.length === 0 ? (
                <div className="muted" style={{ fontSize: 13.5 }}>No specific rules set. Follow Boo&apos;s community guidelines.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {community.rules.map((r, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--bg-subtle)',
                        fontSize: 13.5,
                      }}
                    >
                      <strong style={{ color: '#10B981', marginRight: 8 }}>{idx + 1}.</strong>
                      {r}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              {members.map((m) => (
                <div key={m.id} className="list-row" style={{ padding: '10px 16px' }}>
                  <div className="row-between" style={{ gap: 10 }}>
                    <div
                      className="row"
                      style={{ gap: 10, cursor: 'pointer', minWidth: 0 }}
                      onClick={() => onOpenProfile(m.username)}
                    >
                      <Avatar name={m.display_alias} avatarUrl={m.avatar_url || undefined} size={38} />
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ gap: 4, fontWeight: 700, fontSize: 14 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.display_alias}</span>
                          {(m.kyc_status === 'VERIFIED' || m.org_verified) && (
                            <VerifiedBadge isOrg={Boolean(m.org_verified)} size={13} />
                          )}
                          {(m.role === 'admin' || m.role === 'moderator') && (
                            <span className="badge" style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.14)', color: '#10B981' }}>
                              <Shield size={10} /> {m.role === 'admin' ? 'Admin' : 'Mod'}
                            </span>
                          )}
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>@{m.username}</div>
                      </div>
                    </div>
                    {isMod && m.id !== community.creator_id && m.id !== user.id && (
                      <div className="row" style={{ gap: 6 }}>
                        {m.status === 'pending' && (
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleMemberAction(m.id, 'approve')}>
                            Approve
                          </button>
                        )}
                        {community.my_role === 'admin' && m.status === 'active' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleMemberAction(m.id, m.role === 'moderator' ? 'demote_member' : 'promote_mod')}
                          >
                            {m.role === 'moderator' ? 'Demote' : 'Make Mod'}
                          </button>
                        )}
                        <button type="button" className="btn btn-ghost btn-sm" style={{ color: '#D92D20' }} onClick={() => handleMemberAction(m.id, 'remove')}>
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </SwipePager>
        </>
      ) : null}
    </div>
  );
}
