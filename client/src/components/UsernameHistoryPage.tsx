import { ArrowLeft } from 'lucide-react';
import { VerifiedBadge } from './VerifiedBadge';

export interface UsernameHistoryEntry {
  old_username: string;
  new_username: string;
  changed_at: string;
}

interface UsernameHistoryPageProps {
  displayAlias: string;
  currentUsername: string;
  kycStatus: string;
  createdAt: string;
  changeCount: number;
  history: UsernameHistoryEntry[];
  onBack: () => void;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const time = d.toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${date} · ${time}`;
}

export function UsernameHistoryPage({
  displayAlias,
  currentUsername,
  kycStatus,
  createdAt,
  history,
  onBack,
}: UsernameHistoryPageProps) {
  // Single clean chronological list (newest at top, original at bottom)
  const items: Array<{ handle: string; subtitle: string; tag?: string; active?: boolean }> = [];

  if (history.length === 0) {
    items.push({
      handle: currentUsername,
      subtitle: `Since ${formatDateTime(createdAt)}`,
      tag: 'Current',
      active: true,
    });
  } else {
    items.push({
      handle: currentUsername,
      subtitle: formatDateTime(history[0].changed_at),
      tag: 'Current',
      active: true,
    });
    history.forEach((entry, idx) => {
      items.push({
        handle: entry.old_username,
        subtitle: formatDateTime(entry.changed_at),
        tag: idx === history.length - 1 ? 'Original' : undefined,
      });
    });
  }

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-canvas)' }}>
      {/* Clean Sticky Header */}
      <div
        className="row"
        style={{
          padding: 'calc(var(--safe-top, 0px) + 10px) 12px 10px',
          borderBottom: '1px solid var(--border-hairline)',
          background: 'var(--bg-canvas)',
          position: 'sticky',
          top: 0,
          zIndex: 25,
          gap: 12,
        }}
      >
        <button
          id="btn-username-history-back"
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Back to profile"
          style={{ color: 'var(--ink-primary)' }}
          onClick={onBack}
        >
          <ArrowLeft size={20} />
        </button>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)' }}>
            Username history
          </div>
          <div className="row" style={{ gap: 4 }}>
            <span className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {displayAlias}
            </span>
            {kycStatus === 'VERIFIED' && <VerifiedBadge size={13} />}
          </div>
        </div>
      </div>

      {/* Single Clean Hairline List */}
      <div>
        {items.map((item, idx) => (
          <div key={`${item.handle}-${idx}`} className="uh-row">
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: item.active ? 600 : 500,
                  color: 'var(--ink-primary)',
                  wordBreak: 'break-all',
                }}
              >
                @{item.handle}
              </div>
              <div className="muted tabular" style={{ fontSize: 12.5, marginTop: 2 }}>
                {item.subtitle}
              </div>
            </div>
            {item.tag && (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: item.active ? 600 : 500,
                  color: item.active ? 'var(--safe-emerald)' : 'var(--ink-muted)',
                  flexShrink: 0,
                }}
              >
                {item.tag}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
