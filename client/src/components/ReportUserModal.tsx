import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { apiRequest } from '../api';

export interface ReportTarget {
  id: string;
  display_alias: string;
  username: string;
  postId?: string;
  kind?: 'user' | 'post';
}

interface ReportUserModalProps {
  target: ReportTarget | null;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const USER_REPORT_REASONS = [
  'Scam or fraudulent payment request',
  'Harassment, threats, or abuse',
  'Fake, catfish, or AI-generated profile',
  'Non-consensual or leaked private media',
  'Underage or safety concern',
  'Spam or impersonation',
];

const POST_REPORT_REASONS = [
  'Non-consensual or leaked private media',
  'Scam or misleading post',
  'Harassment, threats, or abuse',
  'Fake or AI-generated media',
  'Underage or safety concern',
  'Spam or unwanted content',
];

export function ReportUserModal({ target, onClose, onToast }: ReportUserModalProps) {
  const isPostReport = Boolean(target?.kind === 'post' || target?.postId);
  const reasons = isPostReport ? POST_REPORT_REASONS : USER_REPORT_REASONS;
  const [reason, setReason] = useState(reasons[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!target) return null;

  const activeReason = reasons.includes(reason) ? reason : reasons[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReason.trim()) return;
    setSubmitting(true);
    try {
      const fullDetails = target.postId
        ? `[Post ${target.postId}] ${details.trim()}`.trim()
        : details.trim();
      await apiRequest(`/api/users/${encodeURIComponent(target.id)}/report`, {
        method: 'POST',
        body: { reason: activeReason, details: fullDetails },
      });
      onToast(
        isPostReport
          ? `Post by @${target.username} reported. Our safety team will review it.`
          : `Report submitted for @${target.username}. Our safety team will review it.`
      );
      setDetails('');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit report.', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isPostReport ? `Report post by @${target.username}` : `Report @${target.username}`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        background: 'rgba(10, 13, 18, 0.62)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 400,
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-modal)',
          overflow: 'hidden',
        }}
      >
        <div
          className="row-between"
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div className="row" style={{ gap: 7, fontWeight: 700, fontSize: 15, color: 'var(--sos-crimson)' }}>
            <Flag size={15} />
            <span>{isPostReport ? 'Report Post' : `Report @${target.username}`}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close report dialog"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 16 }}>
          <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
            {isPostReport ? (
              <>
                Why are you reporting this post by <strong>@{target.username}</strong>? Reports are confidential.
              </>
            ) : (
              <>
                Why are you reporting <strong>{target.display_alias}</strong>? Reports are confidential.
              </>
            )}
          </div>

          <div className="stack" style={{ gap: 6, marginBottom: 12 }}>
            {reasons.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setReason(opt)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${activeReason === opt ? 'var(--sos-crimson)' : 'var(--border-hairline)'}`,
                  background: activeReason === opt ? 'var(--sos-crimson-bg)' : 'var(--bg-subtle)',
                  color: activeReason === opt ? 'var(--sos-crimson)' : 'var(--ink-primary)',
                  fontSize: 13.5,
                  fontWeight: activeReason === opt ? 600 : 500,
                  cursor: 'pointer',
                }}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="report-details" style={{ fontSize: 12.5 }}>
              Additional details (optional)
            </label>
            <textarea
              id="report-details"
              rows={2}
              maxLength={450}
              className="input"
              style={{ resize: 'none', height: 'auto', padding: '8px 10px' }}
              placeholder="Share any context that helps our safety review…"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>

          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>
              Cancel
            </button>
            <button
              id="btn-submit-report"
              type="submit"
              className="btn btn-sos"
              style={{ flex: 1.3 }}
              disabled={submitting}
            >
              {submitting ? 'Submitting…' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
