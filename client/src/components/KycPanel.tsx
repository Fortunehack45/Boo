import { useState } from 'react';
import { BadgeCheck, CheckCircle2, Send, ShieldCheck } from 'lucide-react';
import { apiRequest, type HealthPass, type KycSubmission, type User } from '../api';
import { Dropdown } from './Dropdown';

interface KycPanelProps {
  user: User;
  kyc: KycSubmission | null;
  healthPass?: HealthPass | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const VERIFICATION_CATEGORIES = [
  { value: 'CREATOR', label: 'Creator / Influencer', sublabel: 'Content creators, artists & entertainers' },
  { value: 'PUBLIC_FIGURE', label: 'Public Figure', sublabel: 'Notable personalities & community leaders' },
  { value: 'BRAND', label: 'Brand / Business', sublabel: 'Companies, startups & official teams' },
  { value: 'COMMUNITY', label: 'Community Member', sublabel: 'Active Boo community contributor' },
  { value: 'JOURNALIST', label: 'Journalist / Media', sublabel: 'Reporters, writers & news outlets' },
  { value: 'DEVELOPER', label: 'Developer / Builder', sublabel: 'Engineers, founders & open-source builders' },
];

export function KycPanel({ user, kyc, onRefresh, onToast }: KycPanelProps) {
  const isDevBuild = import.meta.env.DEV;
  const [category, setCategory] = useState<'CREATOR' | 'PUBLIC_FIGURE' | 'BRAND' | 'COMMUNITY' | 'JOURNALIST' | 'DEVELOPER'>('CREATOR');
  const [reason, setReason] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/kyc/submit', {
        method: 'POST',
        body: {
          category,
          reason: reason.trim(),
          referenceUrl: referenceUrl.trim(),
        },
      });
      setReason('');
      setReferenceUrl('');
      await onRefresh();
      onToast(res.message || 'Verification request sent to Boo Admin.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send verification request.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxApprove = async () => {
    if (!isDevBuild) return;
    setBusy(true);
    try {
      await apiRequest('/api/kyc/sandbox-approve', { method: 'POST' });
      await onRefresh();
      onToast('Verification approved (dev only).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Approval failed.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ fontSize: 18 }}>Account Verification</h2>
        <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>
          Request a verified badge on Boo. Requests are reviewed directly by the Boo Admin team.
        </p>
      </div>

      <div className={user.kyc_status === 'VERIFIED' ? 'card-safe' : 'card'}>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <div className="row" style={{ fontWeight: 700, gap: 6 }}>
            <ShieldCheck size={17} color={user.kyc_status === 'VERIFIED' ? 'var(--safe-emerald)' : '#525866'} />
            Verification Status
          </div>
          <span className={`badge ${user.kyc_status === 'VERIFIED' ? 'badge-safe' : user.kyc_status === 'PENDING' ? 'badge-warn' : 'badge-neutral'}`}>
            {user.kyc_status === 'PENDING' ? 'UNDER REVIEW' : user.kyc_status}
          </span>
        </div>
        <div className="row-between" style={{ fontSize: 13 }}>
          <span className="muted">Account</span>
          <strong>{user.display_alias} (@{user.username})</strong>
        </div>
        {(user.precise_location || user.city) && (
          <div className="row-between" style={{ fontSize: 13, marginTop: 4 }}>
            <span className="muted">Location</span>
            <span>{user.precise_location || user.city}</span>
          </div>
        )}
        {kyc && (
          <>
            <div className="divider" />
            <div className="row-between" style={{ fontSize: 12.5 }}>
              <span className="muted">Category</span>
              <span className="mono">{kyc.document_type.replace(/_/g, ' ')}</span>
            </div>
            {kyc.submitted_at && (
              <div className="row-between" style={{ fontSize: 12.5, marginTop: 4 }}>
                <span className="muted">Submitted</span>
                <span>{new Date(kyc.submitted_at).toLocaleDateString()}</span>
              </div>
            )}
          </>
        )}
        {isDevBuild && user.kyc_status === 'PENDING' && (
          <button className="btn btn-safe btn-sm btn-block" style={{ marginTop: 12 }} onClick={handleSandboxApprove} disabled={busy}>
            <CheckCircle2 size={14} /> Approve Request (Dev Only)
          </button>
        )}
      </div>

      {user.kyc_status === 'VERIFIED' ? (
        <div className="card-subtle" style={{ fontSize: 13.5 }}>
          <div className="row" style={{ gap: 8, fontWeight: 700, marginBottom: 4 }}>
            <BadgeCheck size={17} color="var(--safe-emerald)" />
            Your account is verified
          </div>
          <p className="muted" style={{ margin: 0 }}>
            Your verified badge is active across your profile, posts, replies, and messages.
          </p>
        </div>
      ) : (
        <div className="card">
          <div className="row" style={{ fontWeight: 700, gap: 6, marginBottom: 12 }}>
            <BadgeCheck size={16} color="var(--safe-emerald)" />
            {user.kyc_status === 'PENDING' ? 'Update Verification Request' : 'Request Verification from Admin'}
          </div>
          <form className="form-stack" onSubmit={handleSubmit} autoComplete="off">
            <div className="field">
              <label>Account Category</label>
              <Dropdown
                id="dd-kyc-type"
                value={category}
                options={VERIFICATION_CATEGORIES}
                onChange={(v) => setCategory(v as typeof category)}
              />
            </div>
            <div className="field">
              <label htmlFor="verify-reason">Tell Boo Admin about your account</label>
              <textarea
                id="verify-reason"
                className="textarea"
                rows={3}
                maxLength={500}
                placeholder="Briefly describe who you are or why you're requesting verification…"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="verify-link">Website or Social Link (optional)</label>
              <input
                id="verify-link"
                className="input"
                type="url"
                maxLength={240}
                placeholder="https://yourwebsite.com"
                value={referenceUrl}
                onChange={(e) => setReferenceUrl(e.target.value)}
              />
            </div>
            <button id="btn-kyc-submit" className="btn btn-primary btn-block" type="submit" disabled={busy}>
              <Send size={14} /> {busy ? 'Sending request…' : 'Send Verification Request'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
