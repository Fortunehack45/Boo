import { createPortal } from 'react-dom';
import { Edit3, Repeat2 } from 'lucide-react';

interface RepostSheetProps {
  open: boolean;
  reposted: boolean;
  onClose: () => void;
  onRepost: () => void;
  onQuote: () => void;
}

export function RepostSheet({
  open,
  reposted,
  onClose,
  onRepost,
  onQuote,
}: RepostSheetProps) {
  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Repost options"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 150,
        background: 'rgba(10, 13, 18, 0.48)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 580,
          background: 'var(--bg-canvas)',
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          borderTop: '1px solid var(--border-strong)',
          padding: '10px 16px calc(16px + env(safe-area-inset-bottom))',
          boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.22)',
        }}
      >
        {/* Drag Handle */}
        <div
          style={{
            width: 38,
            height: 4,
            borderRadius: 999,
            background: 'var(--border-strong)',
            margin: '0 auto 14px',
          }}
        />

        <div className="stack" style={{ gap: 4 }}>
          <button
            type="button"
            onClick={() => {
              onClose();
              onRepost();
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '14px 12px',
              border: 'none',
              borderRadius: 'var(--radius-md)',
              background: 'transparent',
              color: reposted ? 'var(--safe-emerald)' : 'var(--ink-primary)',
              fontSize: 15.5,
              fontWeight: 600,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <Repeat2 size={20} />
            <span>{reposted ? 'Undo Repost' : 'Repost'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onQuote();
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '14px 12px',
              border: 'none',
              borderRadius: 'var(--radius-md)',
              background: 'transparent',
              color: 'var(--ink-primary)',
              fontSize: 15.5,
              fontWeight: 600,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <Edit3 size={19} />
            <span>Quote</span>
          </button>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          style={{
            width: '100%',
            marginTop: 10,
            borderRadius: 999,
            height: 42,
            fontSize: 14.5,
            fontWeight: 600,
          }}
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </div>,
    document.body
  );
}
