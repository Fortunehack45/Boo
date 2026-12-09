import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { apiRequest } from '../api';
import { Avatar } from './Avatar';
import { resolveParticipantShape, type CollabAvatarUser } from './CollabAvatarStack';
import { RichDisplayName } from './RichPostText';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

export function CollabParticipantsSheet({
  open,
  participants,
  currentUserId,
  onClose,
  onOpenProfile,
}: {
  open: boolean;
  participants: CollabAvatarUser[];
  currentUserId?: string;
  onClose: () => void;
  onOpenProfile: (usernameOrId: string) => void;
}) {
  const [followMap, setFollowMap] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const init: Record<string, boolean> = {};
    for (const p of participants) {
      init[p.id] = Boolean(p.is_following);
    }
    setFollowMap(init);
  }, [open, participants]);

  if (!open) return null;

  const toggleFollow = async (p: CollabAvatarUser) => {
    if (busyId || !p.username) return;
    const prev = Boolean(followMap[p.id]);
    setFollowMap((m) => ({ ...m, [p.id]: !prev }));
    setBusyId(p.id);
    try {
      const res = await apiRequest<{ following?: boolean }>(`/api/users/${encodeURIComponent(p.username)}/follow`, {
        method: 'POST',
      });
      if (typeof res?.following === 'boolean') {
        setFollowMap((m) => ({ ...m, [p.id]: res.following! }));
      }
    } catch {
      setFollowMap((m) => ({ ...m, [p.id]: prev }));
    } finally {
      setBusyId(null);
    }
  };

  const sheet = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="In this collab"
      className="modal-backdrop"
      style={{ zIndex: 1450, alignItems: 'flex-end', padding: 0 }}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="modal-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '78dvh',
          margin: '0 auto',
          background: 'var(--bg-canvas)',
          borderTop: '1px solid var(--border-hairline)',
          borderRadius: '22px 22px 0 0',
          boxShadow: 'var(--shadow-modal)',
          padding: '10px 20px calc(18px + env(safe-area-inset-bottom, 0px))',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="dd-sheet-handle" style={{ margin: '0 auto 12px', flexShrink: 0 }} />

        <div
          className="row-between"
          style={{ paddingBottom: 10 }}
        >
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--ink-primary)' }}>
            In this collab ({participants.length})
          </h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--ink-muted)',
              padding: 6,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ overflowY: 'auto', paddingTop: 2 }}>
          {participants.map((p) => {
            const shape = resolveParticipantShape(p);
            const isVerified = p.kyc_status === 'VERIFIED' || Boolean(p.org_verified);
            const isFollowing = Boolean(followMap[p.id]);
            const isSelf = currentUserId && p.id === currentUserId;

            return (
              <div
                key={p.id}
                className="row-between"
                style={{
                  padding: '10px 0',
                  gap: 12,
                  alignItems: 'center',
                }}
              >
                <div
                  className="row"
                  style={{ gap: 12, flex: 1, minWidth: 0, cursor: 'pointer', alignItems: 'center' }}
                  onClick={() => {
                    onClose();
                    onOpenProfile(p.username || p.id);
                  }}
                >
                  <Avatar
                    name={p.display_alias}
                    avatarUrl={p.avatar_url}
                    size={42}
                    shape={shape}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 4, alignItems: 'center', minWidth: 0 }}>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: 14.5,
                          color: 'var(--ink-primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <RichDisplayName name={p.display_alias} emojiSize={15} />
                      </span>
                      {isVerified && <VerifiedBadge size={14} isOrg={Boolean(p.org_verified)} />}
                      {p.affiliated_org && (
                        <AffiliateBadge
                          org={p.affiliated_org}
                          size={14}
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onOpenProfile(p.affiliated_org!.username);
                          }}
                        />
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 13,
                        color: 'var(--ink-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      @{p.username}
                    </div>
                  </div>
                </div>

                {!isSelf && (
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    className={`btn btn-sm ${isFollowing ? 'btn-secondary' : 'btn-primary'}`}
                    style={{ height: 32, padding: '0 14px', fontSize: 13, flexShrink: 0 }}
                    onClick={() => void toggleFollow(p)}
                  >
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return createPortal(sheet, document.body);
}
