import { useState } from 'react';
import { CheckCircle2, FileCheck2, FlaskConical, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest, type HealthPass, type KycSubmission, type User } from '../api';
import { Dropdown } from './Dropdown';

interface KycPanelProps {
  user: User;
  kyc: KycSubmission | null;
  healthPass: HealthPass | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const DOC_TYPE_OPTIONS = [
  { value: 'NIN', label: 'National Identification Number (NIN)', sublabel: '11-digit Nigerian NIN' },
  { value: 'INTL_PASSPORT', label: 'Nigerian International Passport', sublabel: 'Standard e-Passport' },
  { value: 'DRIVERS_LICENSE', label: "FRSC Driver's License", sublabel: 'Federal Road Safety Corps ID' },
  { value: 'VOTERS_CARD', label: "INEC Permanent Voter's Card", sublabel: 'PVC verification' },
];

export function KycPanel({ user, kyc, healthPass, onRefresh, onToast }: KycPanelProps) {
  const isDevBuild = import.meta.env.DEV;
  const [documentType, setDocumentType] = useState<'NIN' | 'DRIVERS_LICENSE' | 'INTL_PASSPORT' | 'VOTERS_CARD'>('NIN');
  const [documentNumber, setDocumentNumber] = useState('');
  const [selfieLivenessConfirmed, setSelfieLivenessConfirmed] = useState(true);
  const [consentNdpa, setConsentNdpa] = useState(true);
  const [sandboxAutoApprove, setSandboxAutoApprove] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/kyc/submit', {
        method: 'POST',
        body: {
          documentType,
          documentNumber,
          selfieLivenessConfirmed,
          consentNdpa,
          ...(isDevBuild && sandboxAutoApprove ? { sandboxAutoApprove: true } : {}),
        },
      });
      setDocumentNumber('');
      await onRefresh();
      onToast(res.message);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'KYC submission failed.', true);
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
      onToast('Sandbox identity verification approved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Approval failed.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ fontSize: 18 }}>Identity &amp; Privacy</h2>
        <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>
          NDPA 2023 privacy-minimized verification. Legal names and raw ID numbers are never exposed publicly.
        </p>
      </div>

      <div className={user.kyc_status === 'VERIFIED' ? 'card-safe' : 'card'}>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <div className="row" style={{ fontWeight: 700 }}>
            <ShieldCheck size={17} color={user.kyc_status === 'VERIFIED' ? '#0B7A5C' : '#525866'} />
            Identity &amp; 18+ Status
          </div>
          <span className={`badge ${user.kyc_status === 'VERIFIED' ? 'badge-safe' : user.kyc_status === 'PENDING' ? 'badge-warn' : 'badge-neutral'}`}>
            {user.kyc_status}
          </span>
        </div>
        <div className="row-between" style={{ fontSize: 13 }}>
          <span className="muted">Public Alias</span>
          <strong>{user.display_alias}</strong>
        </div>
        <div className="row-between" style={{ fontSize: 13, marginTop: 4 }}>
          <span className="muted">Role · City</span>
          <span>{user.role === 'provider' ? 'Creator' : 'Verified Member'} · {user.city}</span>
        </div>
        {kyc && (
          <>
            <div className="divider" />
            <div className="row-between" style={{ fontSize: 12.5 }}>
              <span className="muted">Document (Hashed)</span>
              <span className="mono">{kyc.document_type} · ****{kyc.document_last4}</span>
            </div>
            <div className="row-between" style={{ fontSize: 12.5, marginTop: 4 }}>
              <span className="muted">Verification Ref</span>
              <span className="mono">{kyc.provider_ref}</span>
            </div>
          </>
        )}
        {isDevBuild && user.kyc_status === 'PENDING' && (
          <button className="btn btn-safe btn-sm btn-block" style={{ marginTop: 12 }} onClick={handleSandboxApprove} disabled={busy}>
            <CheckCircle2 size={14} /> Approve via Sandbox Provider (Dev Only)
          </button>
        )}
      </div>

      <div className="card">
        <div className="row" style={{ fontWeight: 700, marginBottom: 12 }}>
          <FileCheck2 size={16} /> {user.kyc_status === 'VERIFIED' ? 'Update Government ID' : 'Complete Government ID Verification'}
        </div>
        <form className="form-stack" onSubmit={handleSubmit} autoComplete="off">
          <div className="field">
            <label>Nigerian Document Type</label>
            <Dropdown
              id="dd-kyc-type"
              value={documentType}
              options={DOC_TYPE_OPTIONS}
              onChange={(v) => setDocumentType(v as typeof documentType)}
            />
          </div>
          <div className="field">
            <label htmlFor="kyc-num">Document Number (hashed immediately; never stored in plaintext)</label>
            <input
              id="kyc-num"
              className="input mono"
              autoComplete="off"
              placeholder={documentType === 'NIN' ? 'e.g. 12345678901' : 'Enter ID number'}
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              required
            />
          </div>
          <label className="row" style={{ fontSize: 13, alignItems: 'flex-start', cursor: 'pointer' }}>
            <input type="checkbox" checked={selfieLivenessConfirmed} onChange={(e) => setSelfieLivenessConfirmed(e.target.checked)} style={{ marginTop: 3 }} />
            <span>I confirm live selfie match &amp; age 18+ attestation.</span>
          </label>
          <label className="row" style={{ fontSize: 13, alignItems: 'flex-start', cursor: 'pointer' }}>
            <input type="checkbox" checked={consentNdpa} onChange={(e) => setConsentNdpa(e.target.checked)} style={{ marginTop: 3 }} />
            <span>I consent to privacy-minimized verification under NDPA 2023.</span>
          </label>
          {isDevBuild && (
            <label className="row" style={{ fontSize: 12.5, color: 'var(--ink-secondary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={sandboxAutoApprove} onChange={(e) => setSandboxAutoApprove(e.target.checked)} />
              <span>Sandbox Mode (Dev Only): Instant verification approval</span>
            </label>
          )}
          <button id="btn-kyc-submit" className="btn btn-primary btn-block" type="submit" disabled={busy}>
            <Lock size={14} /> {busy ? 'Verifying…' : 'Verify Identity Securely'}
          </button>
        </form>
      </div>

      <div className="card-subtle">
        <div className="row-between" style={{ marginBottom: 6 }}>
          <div className="row" style={{ fontWeight: 700, fontSize: 14 }}>
            <FlaskConical size={16} color="#0B7A5C" /> Sexual-Health Pass (Phase 2 Ready)
          </div>
          <span className={`badge ${healthPass?.status === 'VALID' ? 'badge-safe' : 'badge-neutral'}`}>
            {healthPass ? healthPass.status : 'SCHEMA READY'}
          </span>
        </div>
        {healthPass ? (
          <div style={{ fontSize: 13 }}>
            <p className="muted" style={{ margin: '0 0 8px' }}>
              Zero-disclosure pass: only validity status and accredited lab date are shared—never raw HIV/STI lab results.
            </p>
            <div className="row-between"><span className="muted">Accredited Lab</span><strong>{healthPass.lab_name}</strong></div>
            <div className="row-between" style={{ marginTop: 4 }}><span className="muted">Pass Code</span><span className="mono">{healthPass.pass_token}</span></div>
            <div className="row-between" style={{ marginTop: 4 }}><span className="muted">Valid Until</span><span className="mono">{new Date(healthPass.expires_at).toLocaleDateString()}</span></div>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Accredited lab integration tables (Synlab, Clina-Lancet, Afriglobal) are provisioned for Phase 2.
          </p>
        )}
      </div>
    </div>
  );
}
