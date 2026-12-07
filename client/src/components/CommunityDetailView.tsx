import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Edit3, Pin, Plus, Search, Send, Settings, Share2, Shield, Trash2, Users, X } from 'lucide-react';
import { apiRequest, type CommunitySummary, type FeedPost, type ProfileSummary, type User } from '../api';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';
import { SwipePager } from './SwipePager';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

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

  const [shareOpen, setShareOpen] = useState(false);
  const [shareProfiles, setShareProfiles] = useState<ProfileSummary[]>([]);
  const [shareQuery, setShareQuery] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [shareSentIds, setShareSentIds] = useState<string[]>([]);
  const [shareSendingId, setShareSendingId] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [joinModeDraft, setJoinModeDraft] = useState<'open' | 'restricted'>('open');
  const [rulesDraft, setRulesDraft] = useState<string[]>([]);
  const [newRuleDraft, setNewRuleDraft] = useState('');
  const [onlyModsPostDraft, setOnlyModsPostDraft] = useState(false);
  const [isDisabledDraft, setIsDisabledDraft] = useState(false);
  const [confirmDeleteCommunity, setConfirmDeleteCommunity] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const handleShare = () => {
    if (!community) return;
    setShareOpen(true);
    setShareQuery('');
    setShareNote('');
    setShareSentIds([]);
    if (shareProfiles.length === 0) {
      apiRequest<{ profiles: ProfileSummary[] }>('/api/profiles')
        .then((res) => setShareProfiles((res.profiles || []).filter((p) => p.id !== user.id)))
        .catch(() => {});
    }
  };

  const openCommunitySettings = () => {
    if (!community) return;
    setBioDraft(community.description || '');
    setJoinModeDraft(community.join_mode === 'restricted' ? 'restricted' : 'open');
    setRulesDraft(Array.isArray(community.rules) ? [...community.rules] : []);
    setNewRuleDraft('');
    setOnlyModsPostDraft(Boolean(community.only_mods_post));
    setIsDisabledDraft(Boolean(community.is_disabled));
    setConfirmDeleteCommunity(false);
    setSettingsOpen(true);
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
      <div
        className="row-between"
        style={{
          padding: 'calc(10px + var(--safe-top, 0px)) 14px 10px',
          borderBottom: '1px solid var(--border-hairline)',
          position: 'sticky',
          top: 0,
          zIndex: 25,
          background: 'var(--bg-canvas)',
        }}
      >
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
                  <div className="row" style={{ gap: 10, marginTop: community.description ? 6 : 2, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 26, fontSize: 12, color: '#10B981', padding: '0 6px', border: 'none', background: 'transparent' }}
                      onClick={() => {
                        setBioDraft(community.description || '');
                        setEditingBio(true);
                      }}
                    >
                      <Edit3 size={12} /> {community.description ? 'Edit bio' : 'Add community bio'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 26, fontSize: 12, color: '#10B981', padding: '0 6px', border: 'none', background: 'transparent' }}
                      onClick={openCommunitySettings}
                    >
                      <Settings size={12} /> Rules &amp; settings
                    </button>
                  </div>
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
              <div className="row-between" style={{ marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Community Rules</h3>
                {isMod && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 28, fontSize: 12, color: '#10B981' }}
                    onClick={openCommunitySettings}
                  >
                    <Edit3 size={12} /> Edit rules
                  </button>
                )}
              </div>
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
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {m.status === 'pending' && (
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleMemberAction(m.id, 'approve')}>
                            Approve
                          </button>
                        )}
                        {community.my_role === 'admin' && m.status === 'active' && m.role !== 'admin' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleMemberAction(m.id, 'promote_admin')}
                          >
                            Make Admin
                          </button>
                        )}
                        {community.my_role === 'admin' && m.status === 'active' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleMemberAction(m.id, m.role === 'moderator' || m.role === 'admin' ? 'demote_member' : 'promote_mod')}
                          >
                            {m.role === 'moderator' || m.role === 'admin' ? 'Demote' : 'Make Mod'}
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

      {/* Share Community Modal */}
      {shareOpen && community && (
        <div className="modal-backdrop" onClick={() => setShareOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Share community</h2>
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => setShareOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="card-subtle" style={{ padding: '10px 12px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  overflow: 'hidden',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-hairline)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                {community.avatar_url ? (
                  <img src={community.avatar_url} alt={community.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <Users size={18} color="#10B981" />
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {community.name}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {community.member_count.toLocaleString()} {community.member_count === 1 ? 'member' : 'members'} · {community.join_mode === 'restricted' ? 'Restricted' : 'Open'}
                </div>
              </div>
            </div>

            <input
              className="input"
              style={{ marginBottom: 10 }}
              placeholder="Add a message (optional)…"
              value={shareNote}
              onChange={(e) => setShareNote(e.target.value)}
            />

            <div
              className="row"
              style={{
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 'var(--radius-sm)',
                padding: '0 10px',
                height: 36,
                marginBottom: 10,
              }}
            >
              <Search size={14} color="#8C93A0" />
              <input
                type="text"
                placeholder="Search people to send in DMs…"
                value={shareQuery}
                onChange={(e) => setShareQuery(e.target.value)}
                style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 13.5 }}
              />
            </div>

            <div style={{ maxHeight: 220, overflowY: 'auto', margin: '0 -4px', padding: '0 4px' }}>
              {(() => {
                const q = shareQuery.trim().toLowerCase();
                const list = q
                  ? shareProfiles.filter((p) => p.display_alias.toLowerCase().includes(q) || p.username.toLowerCase().includes(q))
                  : shareProfiles.slice(0, 12);
                if (list.length === 0) {
                  return <div className="muted" style={{ textAlign: 'center', padding: 16, fontSize: 13 }}>No matching members.</div>;
                }
                return list.map((p) => {
                  const isSent = shareSentIds.includes(p.id);
                  const isBusy = shareSendingId === p.id;
                  return (
                    <div key={p.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border-hairline)' }}>
                      <div className="row" style={{ gap: 10, minWidth: 0, overflow: 'hidden' }}>
                        <Avatar name={p.display_alias} avatarUrl={p.avatar_url} size={36} />
                        <div style={{ minWidth: 0, overflow: 'hidden' }}>
                          <div className="row" style={{ gap: 4, fontSize: 13.5, fontWeight: 600 }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.display_alias}</span>
                            {(p.kyc_status === 'VERIFIED' || p.org_verified) && (
                              <VerifiedBadge size={12} isOrg={Boolean(p.org_verified)} />
                            )}
                            {p.affiliated_org && <AffiliateBadge org={p.affiliated_org} size={12} />}
                          </div>
                          <div className="muted" style={{ fontSize: 12 }}>@{p.username}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${isSent ? 'btn-secondary' : 'btn-primary'}`}
                        disabled={isSent || isBusy}
                        onClick={async () => {
                          setShareSendingId(p.id);
                          const shareUrl = `${window.location.origin}/c/${community.slug || community.id}`;
                          const body = shareNote.trim()
                            ? `${shareNote.trim()}\n\nJoin ${community.name} on Boo:\n${shareUrl}`
                            : `Check out ${community.name} on Boo:\n${shareUrl}`;
                          try {
                            await apiRequest('/api/messages', {
                              method: 'POST',
                              body: { recipientId: p.id, body },
                            });
                            setShareSentIds((prev) => [...prev, p.id]);
                            onToast(`Shared with @${p.username}`);
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to send message.', true);
                          } finally {
                            setShareSendingId(null);
                          }
                        }}
                      >
                        {isSent ? <><Check size={13} /> Sent</> : isBusy ? 'Sending…' : <><Send size={13} /> Send</>}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="row" style={{ gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={async () => {
                  const shareUrl = `${window.location.origin}/c/${community.slug || community.id}`;
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    onToast('Community link copied!');
                  } catch {
                    onToast(shareUrl);
                  }
                }}
              >
                <Copy size={14} /> Copy link
              </button>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    const shareUrl = `${window.location.origin}/c/${community.slug || community.id}`;
                    try {
                      await navigator.share({
                        title: `${community.name} on Boo`,
                        text: community.description || `Join ${community.name} on Boo`,
                        url: shareUrl,
                      });
                    } catch {
                      // cancelled
                    }
                  }}
                >
                  <Share2 size={14} /> Share…
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Community Rules & Settings Modal (Admins & Mods) */}
      {settingsOpen && community && isMod && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460, maxHeight: '88dvh', overflowY: 'auto' }}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Community Rules &amp; Settings</h2>
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => setSettingsOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Community bio</label>
                <textarea
                  className="textarea"
                  rows={3}
                  maxLength={500}
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  placeholder="Describe what this community is about…"
                  style={{ width: '100%', borderRadius: 10, fontSize: 13.5 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Join policy</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${joinModeDraft === 'open' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      width: '100%',
                      minWidth: 0,
                      borderRadius: 10,
                      whiteSpace: 'normal',
                      textAlign: 'center',
                      lineHeight: 1.25,
                      height: 'auto',
                      minHeight: 38,
                      padding: '8px 10px',
                      fontSize: 12.5,
                    }}
                    onClick={() => setJoinModeDraft('open')}
                  >
                    Open (Anyone joins)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${joinModeDraft === 'restricted' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      width: '100%',
                      minWidth: 0,
                      borderRadius: 10,
                      whiteSpace: 'normal',
                      textAlign: 'center',
                      lineHeight: 1.25,
                      height: 'auto',
                      minHeight: 38,
                      padding: '8px 10px',
                      fontSize: 12.5,
                    }}
                    onClick={() => setJoinModeDraft('restricted')}
                  >
                    Restricted (Approval)
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  Community rules ({rulesDraft.length}/10)
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                  {rulesDraft.map((rule, idx) => (
                    <div key={idx} className="row" style={{ gap: 6 }}>
                      <span className="muted" style={{ fontSize: 12, fontWeight: 700, width: 18 }}>{idx + 1}.</span>
                      <input
                        className="input"
                        value={rule}
                        maxLength={140}
                        onChange={(e) => {
                          const next = [...rulesDraft];
                          next[idx] = e.target.value;
                          setRulesDraft(next);
                        }}
                        style={{ flex: 1, height: 36, borderRadius: 10, fontSize: 13 }}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => setRulesDraft(rulesDraft.filter((_, i) => i !== idx))}
                        title="Remove rule"
                      >
                        <Trash2 size={14} color="#D92D20" />
                      </button>
                    </div>
                  ))}
                </div>
                {rulesDraft.length < 10 && (
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      className="input"
                      placeholder="Add a rule (e.g. Be respectful)…"
                      value={newRuleDraft}
                      maxLength={140}
                      onChange={(e) => setNewRuleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newRuleDraft.trim()) {
                          e.preventDefault();
                          setRulesDraft([...rulesDraft, newRuleDraft.trim()]);
                          setNewRuleDraft('');
                        }
                      }}
                      style={{ flex: 1, height: 36, borderRadius: 10, fontSize: 13 }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!newRuleDraft.trim()}
                      onClick={() => {
                        if (!newRuleDraft.trim()) return;
                        setRulesDraft([...rulesDraft, newRuleDraft.trim()]);
                        setNewRuleDraft('');
                      }}
                    >
                      <Plus size={14} /> Add
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Permissions</label>
                <button
                  type="button"
                  onClick={() => setOnlyModsPostDraft((v) => !v)}
                  className="row-between"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                    color: 'var(--ink-primary)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                  }}
                >
                  <span>Only admins &amp; mods can post</span>
                  <span style={{ fontWeight: 700, color: onlyModsPostDraft ? '#10B981' : 'var(--ink-muted)' }}>
                    {onlyModsPostDraft ? 'On' : 'Off'}
                  </span>
                </button>
              </div>

              {community.my_role === 'admin' && (
                <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#D92D20' }}>Admin Controls</label>
                  <button
                    type="button"
                    onClick={() => setIsDisabledDraft((v) => !v)}
                    className="row-between"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--border-hairline)',
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                      fontSize: 13.5,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Disable community</span>
                    <span style={{ fontWeight: 700, color: isDisabledDraft ? '#D92D20' : 'var(--ink-muted)' }}>
                      {isDisabledDraft ? 'Disabled' : 'Active'}
                    </span>
                  </button>
                  {!confirmDeleteCommunity ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: '#D92D20', justifyContent: 'flex-start', padding: '6px 4px' }}
                      onClick={() => setConfirmDeleteCommunity(true)}
                    >
                      <Trash2 size={14} /> Delete community permanently
                    </button>
                  ) : (
                    <div className="row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        style={{ flex: 1, borderRadius: 999 }}
                        disabled={savingSettings}
                        onClick={async () => {
                          setSavingSettings(true);
                          try {
                            await apiRequest(`/api/communities/${encodeURIComponent(community.id)}`, { method: 'DELETE' });
                            setSettingsOpen(false);
                            onJoinedChange();
                            onToast('Community deleted.');
                            onBack();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to delete community.', true);
                          } finally {
                            setSavingSettings(false);
                          }
                        }}
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmDeleteCommunity(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="row" style={{ gap: 8, marginTop: 4 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setSettingsOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1, borderRadius: 999 }}
                  disabled={savingSettings}
                  onClick={async () => {
                    setSavingSettings(true);
                    const finalRules = [
                      ...rulesDraft.map((r) => r.trim()).filter(Boolean),
                      ...(newRuleDraft.trim() ? [newRuleDraft.trim()] : []),
                    ].slice(0, 10);
                    try {
                      await apiRequest(`/api/communities/${encodeURIComponent(community.id)}`, {
                        method: 'PATCH',
                        body: {
                          description: bioDraft.trim(),
                          joinMode: joinModeDraft,
                          rules: finalRules,
                          onlyModsPost: onlyModsPostDraft,
                          ...(community.my_role === 'admin' ? { isDisabled: isDisabledDraft } : {}),
                        },
                      });
                      setSettingsOpen(false);
                      await load();
                      onToast('Community settings updated.');
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to update settings.', true);
                    } finally {
                      setSavingSettings(false);
                    }
                  }}
                >
                  {savingSettings ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
