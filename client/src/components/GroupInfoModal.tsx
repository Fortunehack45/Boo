import { useState } from 'react';
import { ArrowLeft, Bell, BellOff, Check, Clock, Copy, Edit3, EyeOff, Link2, Lock, LogOut, Pin, Plus, Search, Send, Share2, Shield, Trash2, UserPlus, Users, X } from 'lucide-react';
import { apiRequest, getPublicOrigin, type GroupChatSummary, type ProfileSummary, type User } from '../api';
import { Avatar } from './Avatar';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

interface GroupMember {
  id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  kyc_status: string;
  org_verified?: boolean | number;
  role: 'admin' | 'moderator' | 'member';
}

const DISAPPEARING_OPTIONS = [
  { seconds: 0, label: 'Off' },
  { seconds: 86400, label: '24 hours' },
  { seconds: 604800, label: '7 days' },
  { seconds: 2592000, label: '30 days' },
];

export function GroupInfoModal({
  group,
  members,
  currentUser,
  onClose,
  onRefresh,
  onLeftGroup,
  onOpenProfile,
  onShareLinkAsPost: _onShareLinkAsPost,
  onToast,
}: {
  group: GroupChatSummary;
  members: GroupMember[];
  currentUser: User;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onLeftGroup: () => void;
  onOpenProfile: (username: string) => void;
  onShareLinkAsPost?: (url: string, groupName: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ id: string; display_alias: string; username: string; avatar_url: string }>>([]);
  const [ttlMenuOpen, setTtlMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(group.name || '');
  const [descDraft, setDescDraft] = useState(group.description || '');
  const [rulesDraft, setRulesDraft] = useState<string[]>(Array.isArray(group.rules) ? [...group.rules] : []);
  const [newRuleDraft, setNewRuleDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareProfiles, setShareProfiles] = useState<ProfileSummary[]>([]);
  const [shareQuery, setShareQuery] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [shareSentIds, setShareSentIds] = useState<string[]>([]);
  const [shareSendingId, setShareSendingId] = useState<string | null>(null);

  const isAdmin = group.my_role === 'admin';
  const canInvite = isAdmin || group.allow_member_invites !== false;
  const inviteUrl = `${getPublicOrigin()}/g/${group.invite_code}`;

  const updateSettings = async (patch: Record<string, unknown>) => {
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/settings`, {
        method: 'PATCH',
        body: patch,
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update settings.', true);
    }
  };

  const handleSearchUsers = async (q: string) => {
    setSearchQ(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await apiRequest<{ users: Array<{ id: string; display_alias: string; username: string; avatar_url: string }> }>(
        `/api/search?q=${encodeURIComponent(q.trim())}`
      );
      const existingIds = new Set(members.map((m) => m.id));
      setSearchResults((res.users || []).filter((u) => !existingIds.has(u.id)));
    } catch {
      setSearchResults([]);
    }
  };

  const handleAddMember = async (uid: string) => {
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members`, {
        method: 'POST',
        body: { userId: uid },
      });
      onToast('Member added.');
      setAddOpen(false);
      setSearchQ('');
      setSearchResults([]);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add member.', true);
    }
  };

  const handleLeave = async () => {
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(currentUser.id)}`, {
        method: 'DELETE',
      });
      onToast(`Left ${group.name}.`);
      onLeftGroup();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to leave group.', true);
    }
  };

  const currentTtlLabel =
    DISAPPEARING_OPTIONS.find((o) => o.seconds === Number(group.disappearing_seconds || 0))?.label || 'Off';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 165,
        background: 'var(--bg-canvas)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        className="row-between"
        style={{
          padding: 'calc(12px + var(--safe-top, 0px)) 14px 12px',
          borderBottom: '1px solid var(--border-hairline)',
          flexShrink: 0,
        }}
      >
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <strong style={{ fontSize: 15.5 }}>Group Info</strong>
        <div style={{ width: 36 }} />
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingBottom: 'calc(36px + var(--safe-bottom, 0px))' }}>
        {/* Group Header */}
        <div style={{ textAlign: 'center', padding: '20px 16px 14px' }}>
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: '50%',
              margin: '0 auto 10px',
              overflow: 'hidden',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            {group.avatar_url ? (
              <img src={group.avatar_url} alt={group.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <Users size={28} color="#10B981" />
            )}
          </div>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{group.name}</h2>
          <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
          {group.description && (
            <p className="muted" style={{ margin: '8px auto 0', maxWidth: 340, fontSize: 13 }}>
              {group.description}
            </p>
          )}

          {/* Quick Action Buttons */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: 18, marginTop: 18, flexWrap: 'wrap' }}>
            {canInvite && (
              <button
                type="button"
                onClick={() => setAddOpen((v) => !v)}
                style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                  <UserPlus size={18} />
                </span>
                Add
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setNameDraft(group.name || '');
                  setDescDraft(group.description || '');
                  setRulesDraft(Array.isArray(group.rules) ? [...group.rules] : []);
                  setNewRuleDraft('');
                  setEditOpen((v) => !v);
                }}
                style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                  <Edit3 size={18} />
                </span>
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShareOpen(true);
                setShareQuery('');
                setShareNote('');
                setShareSentIds([]);
                if (shareProfiles.length === 0) {
                  apiRequest<{ profiles: ProfileSummary[] }>('/api/profiles')
                    .then((res) => setShareProfiles((res.profiles || []).filter((p) => p.id !== currentUser.id)))
                    .catch(() => {});
                }
              }}
              style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
            >
              <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                <Share2 size={18} />
              </span>
              Share
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ muted: !group.my_muted })}
              style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
            >
              <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                {group.my_muted ? <Bell size={18} color="#10B981" /> : <BellOff size={18} />}
              </span>
              {group.my_muted ? 'Unmute' : 'Mute'}
            </button>
            {group.creator_id !== currentUser.id && (
              <button
                type="button"
                onClick={handleLeave}
                style={{ background: 'none', border: 'none', color: '#D92D20', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                  <LogOut size={18} />
                </span>
                Leave
              </button>
            )}
          </div>
        </div>

        {/* Edit Group Name, Description & Rules (Admin) */}
        {editOpen && isAdmin && (
          <div style={{ margin: '0 14px 14px', padding: 14, borderRadius: 14, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="row-between">
              <strong style={{ fontSize: 13.5 }}>Edit Group Details &amp; Rules</strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setEditOpen(false)}><X size={15} /></button>
            </div>
            <div>
              <label className="muted" style={{ display: 'block', fontSize: 11.5, marginBottom: 4 }}>Group name</label>
              <input
                className="input"
                value={nameDraft}
                maxLength={60}
                onChange={(e) => setNameDraft(e.target.value)}
                style={{ width: '100%', height: 36, borderRadius: 10, fontSize: 13.5 }}
              />
            </div>
            <div>
              <label className="muted" style={{ display: 'block', fontSize: 11.5, marginBottom: 4 }}>Description</label>
              <textarea
                className="textarea"
                rows={2}
                maxLength={300}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                placeholder="What is this group about?"
                style={{ width: '100%', borderRadius: 10, fontSize: 13 }}
              />
            </div>
            <div>
              <label className="muted" style={{ display: 'block', fontSize: 11.5, marginBottom: 4 }}>
                Group rules ({rulesDraft.length}/10)
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 6 }}>
                {rulesDraft.map((rule, idx) => (
                  <div key={idx} className="row" style={{ gap: 6 }}>
                    <span className="muted" style={{ fontSize: 12, width: 16 }}>{idx + 1}.</span>
                    <input
                      className="input"
                      value={rule}
                      maxLength={140}
                      onChange={(e) => {
                        const next = [...rulesDraft];
                        next[idx] = e.target.value;
                        setRulesDraft(next);
                      }}
                      style={{ flex: 1, height: 34, borderRadius: 8, fontSize: 12.5 }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setRulesDraft(rulesDraft.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={13} color="#D92D20" />
                    </button>
                  </div>
                ))}
              </div>
              {rulesDraft.length < 10 && (
                <div className="row" style={{ gap: 6 }}>
                  <input
                    className="input"
                    placeholder="Add a rule…"
                    value={newRuleDraft}
                    maxLength={140}
                    onChange={(e) => setNewRuleDraft(e.target.value)}
                    style={{ flex: 1, height: 34, borderRadius: 8, fontSize: 12.5 }}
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
                    <Plus size={13} /> Add
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ borderRadius: 999 }}
              disabled={savingEdit || nameDraft.trim().length < 2}
              onClick={async () => {
                setSavingEdit(true);
                const finalRules = [
                  ...rulesDraft.map((r) => r.trim()).filter(Boolean),
                  ...(newRuleDraft.trim() ? [newRuleDraft.trim()] : []),
                ].slice(0, 10);
                await updateSettings({
                  name: nameDraft.trim(),
                  description: descDraft.trim(),
                  rules: finalRules,
                });
                setSavingEdit(false);
                setEditOpen(false);
                onToast('Group details updated.');
              }}
            >
              {savingEdit ? 'Saving…' : 'Save details'}
            </button>
          </div>
        )}

        {/* Group Rules Card (when present) */}
        {Array.isArray(group.rules) && group.rules.length > 0 && (
          <div style={{ margin: '0 14px 14px', padding: 12, borderRadius: 14, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>Group Rules</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {group.rules.map((r, i) => (
                <div key={i} style={{ fontSize: 13 }}>
                  <strong style={{ color: '#10B981', marginRight: 6 }}>{i + 1}.</strong>
                  {r}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Settings & Permissions Card */}
        <div
          style={{
            margin: '8px 14px 16px',
            borderRadius: 14,
            border: '1px solid var(--border-hairline)',
            background: 'var(--bg-subtle)',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            onClick={() => isAdmin && setTtlMenuOpen((v) => !v)}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <Clock size={17} className="muted" />
              Disappearing messages
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{currentTtlLabel}</span>
          </button>

          {ttlMenuOpen && isAdmin && (
            <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {DISAPPEARING_OPTIONS.map((opt) => (
                <button
                  key={opt.seconds}
                  type="button"
                  className={`btn btn-sm ${Number(group.disappearing_seconds) === opt.seconds ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ borderRadius: 999 }}
                  onClick={() => {
                    updateSettings({ disappearingSeconds: opt.seconds });
                    setTtlMenuOpen(false);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => isAdmin && updateSettings({ blockScreenshots: !group.block_screenshots })}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <EyeOff size={17} className="muted" />
              Block screenshots
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{group.block_screenshots ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => isAdmin && updateSettings({ onlyAdminsSend: !group.only_admins_send })}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <Lock size={17} className="muted" />
              Only admins can send messages
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{group.only_admins_send ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => isAdmin && updateSettings({ onlyAdminsPin: !group.only_admins_pin })}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <Pin size={17} className="muted" />
              Only admins can pin messages
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{group.only_admins_pin ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => isAdmin && updateSettings({ allowMemberInvites: group.allow_member_invites === false })}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <UserPlus size={17} className="muted" />
              Members can add friends
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{group.allow_member_invites === false ? 'Off' : 'On'}</span>
          </button>

          <div
            className="row-between"
            style={{ padding: '13px 14px', color: 'var(--ink-primary)' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <Link2 size={17} className="muted" />
              Group invite link
            </span>
            <div className="row" style={{ gap: 8 }}>
              {group.invite_enabled && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ height: 26, fontSize: 12, color: '#10B981' }}
                  onClick={async () => {
                    await navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                    onToast('Invite link copied!');
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ height: 26, fontSize: 12, borderRadius: 999 }}
                  onClick={() => updateSettings({ inviteEnabled: !group.invite_enabled })}
                >
                  {group.invite_enabled ? 'On' : 'Off'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Add Members Search */}
        {addOpen && canInvite && (
          <div style={{ margin: '0 14px 14px', padding: 12, borderRadius: 14, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong style={{ fontSize: 13.5 }}>Add Members</strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setAddOpen(false)}><X size={15} /></button>
            </div>
            <input
              type="text"
              className="input"
              placeholder="Search @username…"
              value={searchQ}
              onChange={(e) => handleSearchUsers(e.target.value)}
              style={{ width: '100%', height: 38, borderRadius: 10, marginBottom: 8 }}
            />
            {searchResults.map((u) => (
              <div key={u.id} className="row-between" style={{ padding: '6px 0' }}>
                <div className="row" style={{ gap: 8 }}>
                  <Avatar name={u.display_alias} avatarUrl={u.avatar_url || undefined} size={32} />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{u.display_alias}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>@{u.username}</div>
                  </div>
                </div>
                <button type="button" className="btn btn-primary btn-sm" style={{ borderRadius: 999 }} onClick={() => handleAddMember(u.id)}>
                  <Check size={12} /> Add
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Members List */}
        <div style={{ padding: '0 14px' }}>
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
          <div style={{ borderRadius: 14, border: '1px solid var(--border-hairline)', overflow: 'hidden', background: 'var(--bg-subtle)' }}>
            {members.map((m) => (
              <div
                key={m.id}
                className="row-between clickable"
                onClick={() => onOpenProfile(m.username)}
                style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-hairline)', gap: 8 }}
              >
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <Avatar name={m.display_alias} avatarUrl={m.avatar_url || undefined} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 5, fontWeight: 600, fontSize: 14 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.display_alias}</span>
                      {(m.kyc_status === 'VERIFIED' || m.org_verified) && (
                        <VerifiedBadge isOrg={Boolean(m.org_verified)} size={13} />
                      )}
                      {(m.role === 'admin' || m.role === 'moderator') && (
                        <span className="badge" style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.16)', color: '#10B981' }}>
                          <Shield size={10} /> {m.role === 'admin' ? 'Admin' : 'Mod'}
                        </span>
                      )}
                    </div>
                    <div className="muted" style={{ fontSize: 12 }}>@{m.username}</div>
                  </div>
                </div>
                {isAdmin && m.id !== group.creator_id && m.id !== currentUser.id && (
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
                    {m.role !== 'admin' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                        onClick={async () => {
                          await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(m.id)}/role`, {
                            method: 'POST',
                            body: { role: 'admin' },
                          });
                          await onRefresh();
                          onToast(`Made @${m.username} an admin.`);
                        }}
                      >
                        Admin
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                      onClick={async () => {
                        const nextRole = m.role === 'moderator' || m.role === 'admin' ? 'member' : 'moderator';
                        await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(m.id)}/role`, {
                          method: 'POST',
                          body: { role: nextRole },
                        });
                        await onRefresh();
                      }}
                    >
                      {m.role === 'moderator' || m.role === 'admin' ? 'Demote' : 'Mod'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: '#D92D20', fontSize: 11.5, height: 26, padding: '0 6px' }}
                      onClick={async () => {
                        await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(m.id)}`, {
                          method: 'DELETE',
                        });
                        await onRefresh();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Admin Danger Zone: Disable / Delete Group */}
        {isAdmin && (
          <div style={{ margin: '16px 14px 0', padding: 12, borderRadius: 14, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#D92D20' }}>Admin Controls</div>
            <button
              type="button"
              className="row-between"
              onClick={() => updateSettings({ isDisabled: !group.is_disabled })}
              style={{ width: '100%', padding: '6px 2px', background: 'transparent', border: 'none', color: 'var(--ink-primary)', fontSize: 13.5, cursor: 'pointer' }}
            >
              <span>Disable group chat</span>
              <span style={{ fontWeight: 700, color: group.is_disabled ? '#D92D20' : 'var(--ink-muted)' }}>
                {group.is_disabled ? 'Disabled' : 'Active'}
              </span>
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: '#D92D20', justifyContent: 'flex-start', padding: '4px 2px' }}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} /> Delete group permanently
              </button>
            ) : (
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  style={{ flex: 1, borderRadius: 999 }}
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}`, { method: 'DELETE' });
                      onToast('Group deleted.');
                      onClose();
                      onLeftGroup();
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Unable to delete group.', true);
                    }
                  }}
                >
                  Confirm Delete
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Share Group Modal (Send in DMs, Copy Link, Native Share) */}
      {shareOpen && (
        <div className="modal-backdrop" style={{ zIndex: 185 }} onClick={() => setShareOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Share group</h2>
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => setShareOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="card-subtle" style={{ padding: '10px 12px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  overflow: 'hidden',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-hairline)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                {group.avatar_url ? (
                  <img src={group.avatar_url} alt={group.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <Users size={18} color="#10B981" />
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {group.name}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {members.length} {members.length === 1 ? 'member' : 'members'}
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
                          const body = shareNote.trim()
                            ? `${shareNote.trim()}\n\nJoin ${group.name} on Boo:\n${inviteUrl}`
                            : `Join ${group.name} on Boo:\n${inviteUrl}`;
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
                  try {
                    await navigator.clipboard.writeText(inviteUrl);
                    onToast('Group link copied!');
                  } catch {
                    onToast(inviteUrl);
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
                    try {
                      await navigator.share({
                        title: `${group.name} on Boo`,
                        text: group.description || `Join ${group.name} on Boo`,
                        url: inviteUrl,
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
    </div>
  );
}
