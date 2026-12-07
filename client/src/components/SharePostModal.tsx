import { useMemo, useState } from 'react';
import { Check, Link2, Search, Send, Share2, X } from 'lucide-react';
import { VerifiedBadge, AffiliateBadge } from './VerifiedBadge';
import { apiRequest, getPublicOrigin, type FeedPost, type ProfileSummary } from '../api';
import { Avatar } from './Avatar';

interface SharePostModalProps {
  post: FeedPost;
  profiles: ProfileSummary[];
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function SharePostModal({ post, profiles, onClose, onToast }: SharePostModalProps) {
  const target = post.post_type === 'REPOST' && post.original_post ? post.original_post : post;
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.display_alias.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q)
    );
  }, [profiles, query]);

  const postUrl = `${getPublicOrigin()}/p/${encodeURIComponent(target.id)}`;

  const handleSendDm = async (recipient: ProfileSummary) => {
    if (sendingId || sentIds.includes(recipient.id)) return;
    setSendingId(recipient.id);
    try {
      await apiRequest(`/api/posts/${target.id}/share-dm`, {
        method: 'POST',
        body: { recipientId: recipient.id, note: note.trim() },
      });
      setSentIds((prev) => [...prev, recipient.id]);
      onToast(`Shared post with ${recipient.display_alias} in DMs.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to share post.', true);
    } finally {
      setSendingId(null);
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(postUrl).catch(() => {});
    onToast('Post link copied to clipboard.');
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${target.author_alias} (@${target.author_username}) on Boo`,
          text: target.content.slice(0, 120),
          url: postUrl,
        });
      } catch {
        // User cancelled native share
      }
    } else {
      handleCopyLink();
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2 style={{ fontSize: 17, fontWeight: 600 }}>Share post</h2>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Compact Post Preview */}
        <div className="card-subtle" style={{ padding: '10px 12px', marginBottom: 12 }}>
          <div className="row" style={{ gap: 5, fontSize: 13 }}>
            <strong>{target.author_alias}</strong>
            {(target.author_kyc === 'VERIFIED' || target.author_org_verified) && (
              <VerifiedBadge size={12} isOrg={Boolean(target.author_org_verified)} />
            )}
            {target.author_affiliated_org && (
              <AffiliateBadge org={target.author_affiliated_org} size={12} />
            )}
            <span className="muted">@{target.author_username}</span>
          </div>
          <div
            className="muted"
            style={{
              fontSize: 13,
              marginTop: 3,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {target.content}
          </div>
        </div>

        {/* Optional Note */}
        <input
          className="input"
          style={{ marginBottom: 10 }}
          placeholder="Add a message (optional)…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        {/* Search Members */}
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 13.5 }}
          />
        </div>

        {/* Recipient List */}
        <div style={{ maxHeight: 220, overflowY: 'auto', margin: '0 -4px', padding: '0 4px' }}>
          {filtered.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: 16, fontSize: 13 }}>
              No matching members.
            </div>
          ) : (
            filtered.map((p) => {
              const isSent = sentIds.includes(p.id);
              const isBusy = sendingId === p.id;
              return (
                <div key={p.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border-hairline)' }}>
                  <div className="row" style={{ gap: 10, minWidth: 0, overflow: 'hidden' }}>
                    <Avatar name={p.display_alias} avatarUrl={p.avatar_url} shape={p.avatar_shape === 'square' ? 'square' : p.avatar_shape === 'circle' ? 'circle' : undefined} size={36} />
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
                    className={`btn btn-sm ${isSent ? 'btn-safe' : 'btn-primary'}`}
                    disabled={isSent || isBusy}
                    onClick={() => handleSendDm(p)}
                  >
                    {isSent ? <><Check size={13} /> Sent</> : isBusy ? 'Sending…' : <><Send size={12} /> Send</>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* External Share Actions */}
        <div className="grid-2" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyLink}>
            <Link2 size={14} /> Copy link
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleNativeShare}>
            <Share2 size={14} /> Share externally
          </button>
        </div>
      </div>
    </div>
  );
}
