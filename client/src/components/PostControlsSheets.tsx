import { useEffect, useState } from 'react';
import {
  AtSign,
  BadgeCheck,
  EyeOff,
  Globe,
  Handshake,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

export type ReplyPolicy =
  | 'everyone'
  | 'verified'
  | 'following'
  | 'mentioned'
  | 'following_of_following';

export type MediaSensitivityFlag = 'adult' | 'violence' | 'other';

export const REPLY_POLICY_OPTIONS: {
  id: ReplyPolicy;
  label: string;
  shortLabel: string;
  icon: typeof Globe;
}[] = [
  { id: 'everyone', label: 'Everyone', shortLabel: 'Everyone can reply', icon: Globe },
  { id: 'verified', label: 'Verified accounts', shortLabel: 'Verified accounts can reply', icon: BadgeCheck },
  { id: 'following', label: 'Accounts you follow', shortLabel: 'Accounts you follow can reply', icon: UserCheck },
  { id: 'mentioned', label: 'Only accounts you mention', shortLabel: 'Only mentioned accounts can reply', icon: AtSign },
  {
    id: 'following_of_following',
    label: 'Accounts you follow and who they follow',
    shortLabel: 'Followed & their network can reply',
    icon: Users,
  },
];

export function getReplyPolicyLabel(policy?: string): string {
  const found = REPLY_POLICY_OPTIONS.find((o) => o.id === policy);
  return found ? found.shortLabel : 'Everyone can reply';
}

function BooToggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        width: 48,
        height: 28,
        borderRadius: 999,
        padding: 3,
        border: checked ? '1.5px solid var(--safe-emerald)' : '1.5px solid var(--border-strong, rgba(255,255,255,0.22))',
        background: checked ? 'var(--safe-emerald)' : 'transparent',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: checked ? 'flex-end' : 'flex-start',
        cursor: 'pointer',
        transition: 'background 0.16s ease, border-color 0.16s ease',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: 20,
          height: 20,
          borderRadius: '50%',
          background: checked ? '#fff' : 'var(--ink-secondary)',
          display: 'block',
          transition: 'transform 0.16s ease',
        }}
      />
    </button>
  );
}

/* --------------------------------------------------------------------------
 * 1. Who Can Reply? Bottom Sheet (X-style, Boo emerald theme)
 * -------------------------------------------------------------------------- */
export function ReplyPolicySheet({
  open,
  value,
  onClose,
  onApply,
}: {
  open: boolean;
  value: ReplyPolicy;
  onClose: () => void;
  onApply: (next: ReplyPolicy) => void;
}) {
  const [draft, setDraft] = useState<ReplyPolicy>(value);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 1450, alignItems: 'flex-end', padding: 0 }}
      onClick={onClose}
    >
      <div
        className="modal-sheet"
        style={{
          width: '100%',
          maxWidth: 520,
          margin: '0 auto',
          borderRadius: '22px 22px 0 0',
          padding: '10px 20px calc(18px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--bg-elevated, var(--bg-canvas))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dd-sheet-handle" style={{ margin: '0 auto 12px' }} />
        <div
          className="row-between"
          style={{
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Who can reply?</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--ink-primary)',
              padding: 6,
              cursor: 'pointer',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '12px 0 18px' }}>
          {REPLY_POLICY_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const selected = draft === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDraft(opt.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  padding: '13px 4px',
                  background: 'none',
                  border: 'none',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span className="row" style={{ gap: 14, minWidth: 0 }}>
                  <Icon size={20} color={selected ? 'var(--safe-emerald)' : 'var(--ink-primary)'} style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.3 }}>{opt.label}</span>
                </span>
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    border: selected ? '2px solid var(--safe-emerald)' : '2px solid var(--ink-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {selected && (
                    <span
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: '50%',
                        background: 'var(--safe-emerald)',
                      }}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block"
          style={{ height: 46, borderRadius: 999, fontSize: 15.5, fontWeight: 800 }}
          onClick={() => {
            onApply(draft);
            onClose();
          }}
        >
          Apply
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * 2. Content Disclosures Bottom Sheet (Paid Partnership & Made with AI)
 * -------------------------------------------------------------------------- */
export function ContentDisclosuresSheet({
  open,
  paidPartnership,
  madeWithAi,
  onChangePaidPartnership,
  onChangeMadeWithAi,
  onClose,
}: {
  open: boolean;
  paidPartnership: boolean;
  madeWithAi: boolean;
  onChangePaidPartnership: (v: boolean) => void;
  onChangeMadeWithAi: (v: boolean) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 1450, alignItems: 'flex-end', padding: 0 }}
      onClick={onClose}
    >
      <div
        className="modal-sheet"
        style={{
          width: '100%',
          maxWidth: 520,
          margin: '0 auto',
          borderRadius: '22px 22px 0 0',
          padding: '10px 20px calc(18px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--bg-elevated, var(--bg-canvas))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dd-sheet-handle" style={{ margin: '0 auto 12px' }} />
        <div
          className="row-between"
          style={{
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Content disclosures</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', padding: 6, cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: '18px 0 22px' }}>
          <div className="row-between" style={{ gap: 16, alignItems: 'center' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink-primary)' }}>Paid Partnership</div>
              <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginTop: 3, lineHeight: 1.4 }}>
                Let others know this post promotes a brand or business.
              </div>
            </div>
            <BooToggle
              checked={paidPartnership}
              onChange={onChangePaidPartnership}
              label="Toggle Paid Partnership"
            />
          </div>

          <div className="row-between" style={{ gap: 16, alignItems: 'center' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink-primary)' }}>Made with AI</div>
              <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginTop: 3, lineHeight: 1.4 }}>
                Let others know this post contains synthetically-generated content.
              </div>
            </div>
            <BooToggle
              checked={madeWithAi}
              onChange={onChangeMadeWithAi}
              label="Toggle Made with AI"
            />
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block"
          style={{ height: 46, borderRadius: 999, fontSize: 15.5, fontWeight: 800 }}
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * 3. Mark Media as Sensitive Sheet (Image & Video Studio)
 * -------------------------------------------------------------------------- */
export function MediaSensitivitySheet({
  open,
  flags,
  onChange,
  onClose,
}: {
  open: boolean;
  flags: MediaSensitivityFlag[];
  onChange: (next: MediaSensitivityFlag[]) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  const toggle = (flag: MediaSensitivityFlag) => {
    if (flags.includes(flag)) {
      onChange(flags.filter((f) => f !== flag));
    } else {
      onChange([...flags, flag]);
    }
  };

  const rows: { id: MediaSensitivityFlag; label: string }[] = [
    { id: 'adult', label: 'Adult content' },
    { id: 'violence', label: 'Graphic violence' },
    { id: 'other', label: 'Other' },
  ];

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 1500, alignItems: 'flex-end', padding: 0 }}
      onClick={onClose}
    >
      <div
        className="modal-sheet"
        style={{
          width: '100%',
          maxWidth: 520,
          margin: '0 auto',
          borderRadius: '22px 22px 0 0',
          padding: '10px 20px calc(18px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--bg-elevated, var(--bg-canvas))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dd-sheet-handle" style={{ margin: '0 auto 12px' }} />
        <div className="row-between" style={{ alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Mark media as sensitive</h3>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
              Add a warning so people can choose whether to view this media.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', padding: 6, cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '20px 0 22px' }}>
          {rows.map((r) => (
            <div key={r.id} className="row-between" style={{ gap: 16 }}>
              <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)' }}>{r.label}</span>
              <BooToggle
                checked={flags.includes(r.id)}
                onChange={() => toggle(r.id)}
                label={`Mark as ${r.label}`}
              />
            </div>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block"
          style={{ height: 46, borderRadius: 999, fontSize: 15.5, fontWeight: 800 }}
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * 4. Sensitive Media Warning Overlay (on PostCard / PostDetailView)
 * -------------------------------------------------------------------------- */
export function SensitiveMediaOverlay({
  flags,
  onReveal,
}: {
  flags: string[];
  onReveal: () => void;
}) {
  const labelMap: Record<string, string> = {
    adult: 'Adult content',
    violence: 'Graphic violence',
    other: 'Sensitive',
  };
  const primaryLabel =
    flags.length > 0 ? flags.map((f) => labelMap[f] || 'Sensitive').join(' · ') : 'Sensitive';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 8,
        background: 'rgba(10, 12, 16, 0.82)',
        backdropFilter: 'blur(26px)',
        WebkitBackdropFilter: 'blur(26px)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '18px 16px 14px',
        color: '#fff',
        borderRadius: 'inherit',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 4 }}>
        <EyeOff size={24} color="#fff" />
      </div>
      <div style={{ margin: '10px 0' }}>
        <div style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.3 }}>
          Content warning: {primaryLabel}
        </div>
        <div style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.82)', marginTop: 4, lineHeight: 1.4 }}>
          The post author flagged this post as showing sensitive content.
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReveal();
          }}
          style={{
            background: '#0F1419',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.22)',
            borderRadius: 999,
            padding: '7px 18px',
            fontSize: 14,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          Show
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * 5. Post Disclosure Bar ("✦ Made with AI" & "Paid partnership")
 * -------------------------------------------------------------------------- */
export function PostDisclosureBar({
  isAiGenerated,
  paidPartnership,
}: {
  isAiGenerated?: boolean;
  paidPartnership?: boolean;
}) {
  if (!isAiGenerated && !paidPartnership) return null;
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
        marginTop: 8,
        marginBottom: 2,
        fontSize: 12.5,
        fontWeight: 600,
        color: 'var(--ink-secondary)',
      }}
    >
      {isAiGenerated && (
        <span
          className="row"
          title="This post contains AI-generated or synthetically edited media"
          style={{
            gap: 5,
            color: 'var(--ink-secondary)',
            letterSpacing: '-0.005em',
          }}
        >
          <Sparkles size={13} color="var(--safe-emerald)" strokeWidth={2.2} />
          <span>Made with AI</span>
        </span>
      )}
      {paidPartnership && (
        <span
          className="row"
          title="This post promotes a brand or business"
          style={{
            gap: 5,
            color: 'var(--ink-secondary)',
            letterSpacing: '-0.005em',
          }}
        >
          <Handshake size={13} color="var(--safe-emerald)" strokeWidth={2.2} />
          <span>Paid partnership</span>
        </span>
      )}
    </div>
  );
}
