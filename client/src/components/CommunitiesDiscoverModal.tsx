import { useEffect, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Lock, Plus, Search, ShieldCheck, Users, X } from 'lucide-react';
import { apiRequest, type CommunitySummary, type User } from '../api';
import { analyzeAndPrepareImage } from '../utils/mediaAuthenticity';

export function CommunitiesDiscoverModal({
  open,
  user,
  onClose,
  onJoinedChange,
  onOpenCommunity,
  onToast,
}: {
  open: boolean;
  user: User;
  onClose: () => void;
  onJoinedChange: () => void;
  onOpenCommunity: (communityIdOrSlug: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [communities, setCommunities] = useState<CommunitySummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [joinMode, setJoinMode] = useState<'open' | 'restricted'>('open');
  const [rules, setRules] = useState<string[]>(['Be respectful and stay on topic']);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const isVerified = user.kyc_status === 'VERIFIED' || Boolean(user.org_verified);

  const loadList = async (q = '') => {
    setLoading(true);
    try {
      const res = await apiRequest<{ communities: CommunitySummary[] }>(
        `/api/communities${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`
      );
      setCommunities(res.communities || []);
    } catch {
      setCommunities([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    loadList(query);
  }, [open]);

  if (!open) return null;

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const res = await analyzeAndPrepareImage(file, { requireFace: false });
    if (!res.ok || !res.dataUrl) {
      onToast(res.error || 'Unable to use image.', true);
      return;
    }
    setAvatarUrl(res.dataUrl);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{ community: CommunitySummary }>('/api/communities', {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim(),
          avatarUrl,
          joinMode,
          rules: rules.map((r) => r.trim()).filter(Boolean),
        },
      });
      onToast(`Created ${res.community.name}!`);
      setCreating(false);
      setName('');
      setDescription('');
      setAvatarUrl('');
      setRules(['Be respectful and stay on topic']);
      onJoinedChange();
      await loadList(query);
      onOpenCommunity(res.community.id);
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create community.', true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinToggle = async (c: CommunitySummary, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (c.my_status === 'active') {
        await apiRequest(`/api/communities/${encodeURIComponent(c.id)}/leave`, { method: 'POST' });
        onToast(`Left ${c.name}.`);
      } else {
        const res = await apiRequest<{ status: string }>(`/api/communities/${encodeURIComponent(c.id)}/join`, {
          method: 'POST',
        });
        onToast(res.status === 'pending' ? `Requested to join ${c.name}.` : `Joined ${c.name}!`);
      }
      onJoinedChange();
      await loadList(query);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed.', true);
    }
  };

  return (
    <div
      className="drawer-backdrop"
      style={{ zIndex: 170, alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Communities"
        className="sheet-slide-up"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 560,
          height: '86dvh',
          background: 'var(--bg-canvas)',
          borderTop: '1px solid var(--border-hairline)',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingBottom: 'var(--safe-bottom, 0px)',
        }}
      >
        <div className="row-between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
          <strong style={{ fontSize: 16.5, fontWeight: 800 }}>
            {creating ? 'Create Community' : 'Communities'}
          </strong>
          <div className="row" style={{ gap: 8 }}>
            {isVerified && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 999, height: 32, fontSize: 12.5 }}
                onClick={() => setCreating((v) => !v)}
              >
                {creating ? 'Back' : <><Plus size={14} /> Create</>}
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        {creating ? (
          <form onSubmit={handleCreate} style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="row" style={{ gap: 12 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: 62, height: 62, borderRadius: 14, padding: 0, overflow: 'hidden', flexShrink: 0 }}
                onClick={() => avatarInputRef.current?.click()}
              >
                {avatarUrl ? (
                  <img src={avatarUrl} alt="Community icon" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <ImageIcon size={22} />
                )}
              </button>
              <input ref={avatarInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarFile} />
              <div style={{ flex: 1 }}>
                <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Community Name</label>
                <input
                  type="text"
                  className="input"
                  maxLength={60}
                  placeholder="e.g. Web Developers"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  style={{ width: '100%', height: 42, borderRadius: 10 }}
                />
              </div>
            </div>

            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Community Bio</label>
              <textarea
                className="textarea"
                rows={3}
                maxLength={500}
                placeholder="Write a bio for your community…"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                style={{ width: '100%', borderRadius: 10 }}
              />
            </div>

            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>Membership</label>
              <div className="row" style={{ gap: 8 }}>
                {(['open', 'restricted'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn btn-sm ${joinMode === m ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ borderRadius: 999, flex: 1 }}
                    onClick={() => setJoinMode(m)}
                  >
                    {m === 'open' ? 'Open (Anyone can join)' : <><Lock size={13} /> Restricted (Approval)</>}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <label className="muted" style={{ fontSize: 12 }}>Community Rules ({rules.length}/10)</label>
                {rules.length < 10 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ fontSize: 12, color: '#10B981' }}
                    onClick={() => setRules((prev) => [...prev, ''])}
                  >
                    <Plus size={13} /> Add rule
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {rules.map((r, idx) => (
                  <div key={idx} className="row" style={{ gap: 8 }}>
                    <span className="muted" style={{ fontSize: 12.5, width: 18 }}>{idx + 1}.</span>
                    <input
                      type="text"
                      className="input"
                      maxLength={160}
                      placeholder={`Rule ${idx + 1}`}
                      value={r}
                      onChange={(e) => setRules((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))}
                      style={{ flex: 1, height: 38, borderRadius: 10, fontSize: 13.5 }}
                    />
                    {rules.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting || !name.trim()} style={{ borderRadius: 999, height: 44 }}>
              {submitting ? 'Creating…' : 'Create Community'}
            </button>
          </form>
        ) : (
          <>
            <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
              <div
                className="row"
                style={{
                  gap: 8,
                  padding: '0 12px',
                  height: 38,
                  borderRadius: 999,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <Search size={15} className="muted" />
                <input
                  type="text"
                  placeholder="Search communities…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    loadList(e.target.value);
                  }}
                  style={{ flex: 1, border: 'none', background: 'transparent', color: 'var(--ink-primary)', outline: 'none', fontSize: 13.5 }}
                />
              </div>
              {!isVerified && (
                <div className="muted row" style={{ gap: 6, fontSize: 11.5, marginTop: 8 }}>
                  <ShieldCheck size={13} color="#10B981" /> Verified accounts can create new communities.
                </div>
              )}
            </div>

            <div style={{ flex: 1, overflowY: 'auto' }}>
              {loading && communities.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: 32 }}>Loading communities…</div>
              ) : communities.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: 32 }}>No communities found.</div>
              ) : (
                communities.map((c) => (
                  <div
                    key={c.id}
                    className="list-row clickable"
                    onClick={() => {
                      onOpenCommunity(c.id);
                      onClose();
                    }}
                    style={{ padding: '12px 16px' }}
                  >
                    <div className="row" style={{ gap: 12, alignItems: 'center' }}>
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 12,
                          overflow: 'hidden',
                          background: 'var(--bg-subtle)',
                          border: '1px solid var(--border-hairline)',
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {c.avatar_url ? (
                          <img src={c.avatar_url} alt={c.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Users size={20} color="#10B981" />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14.5 }}>{c.name}</div>
                        {c.description && (
                          <div className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.description}
                          </div>
                        )}
                        <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                          {c.member_count.toLocaleString()} {c.member_count === 1 ? 'member' : 'members'} · {c.join_mode === 'restricted' ? 'Restricted' : 'Open'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${c.my_status === 'active' ? 'btn-secondary' : 'btn-primary'}`}
                        style={{ borderRadius: 999, flexShrink: 0 }}
                        onClick={(e) => handleJoinToggle(c, e)}
                      >
                        {c.my_status === 'active' ? <><Check size={13} /> Joined</> : c.my_status === 'pending' ? 'Pending' : 'Join'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
