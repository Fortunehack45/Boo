import { useEffect, useState } from 'react';
import { Lock, Wallet, X } from 'lucide-react';
import { VerifiedBadge } from './VerifiedBadge';
import { apiRequest } from '../api';
import { Avatar } from './Avatar';

export interface SubscribeTarget {
  id: string;
  display_alias: string;
  username: string;
  avatar_url?: string;
  kyc_status?: string;
  price_ngn: number;
}

interface SubscribeModalProps {
  target: SubscribeTarget | null;
  onClose: () => void;
  onSubscribed: () => void;
  onOpenWallet: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function SubscribeModal({
  target,
  onClose,
  onSubscribed,
  onOpenWallet,
  onToast,
}: SubscribeModalProps) {
  const [balance, setBalance] = useState<number | null>(null);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setLoadingBalance(true);
    apiRequest<{ wallet: { available_balance_ngn: number } }>('/api/wallet')
      .then((res) => {
        if (!cancelled) setBalance(res.wallet.available_balance_ngn);
      })
      .catch(() => {
        if (!cancelled) setBalance(0);
      })
      .finally(() => {
        if (!cancelled) setLoadingBalance(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target?.id]);

  if (!target) return null;

  const price = Math.max(500, Number(target.price_ngn || 5000));
  const hasEnough = balance !== null && balance >= price;
  const shortfall = balance !== null ? Math.max(0, price - balance) : 0;

  const handleConfirmPay = async () => {
    setPaying(true);
    try {
      await apiRequest(`/api/users/${encodeURIComponent(target.id)}/subscribe`, {
        method: 'POST',
      });
      onToast(`Subscribed to @${target.username} for ₦${price.toLocaleString('en-NG')}/mo.`);
      onSubscribed();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to complete subscription.', true);
    } finally {
      setPaying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Subscribe to ${target.display_alias}`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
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
          maxWidth: 380,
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
          <div className="row" style={{ gap: 7, fontWeight: 700, fontSize: 15 }}>
            <Lock size={15} color="#0E7C5F" />
            <span>Paid Subscription</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </div>

        <div style={{ padding: 16 }}>
          <div className="row" style={{ gap: 12, marginBottom: 14 }}>
            <Avatar name={target.display_alias} avatarUrl={target.avatar_url} size={48} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="row" style={{ gap: 5 }}>
                <strong style={{ fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {target.display_alias}
                </strong>
                {target.kyc_status === 'VERIFIED' && <VerifiedBadge size={14} />}
              </div>
              <div className="muted" style={{ fontSize: 13 }}>@{target.username}</div>
            </div>
          </div>

          <div
            className="card-subtle"
            style={{
              padding: 14,
              marginBottom: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div className="row-between">
              <span className="muted" style={{ fontSize: 13 }}>Monthly access</span>
              <strong style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>
                ₦{price.toLocaleString('en-NG')}
                <span className="muted" style={{ fontSize: 12.5, fontWeight: 500 }}>/mo</span>
              </strong>
            </div>
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              Unlocks all subscriber-only posts, photos, and videos from @{target.username} for 30 days.
            </div>
          </div>

          <div
            className="row-between"
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              marginBottom: 14,
              fontSize: 13,
            }}
          >
            <span className="row muted" style={{ gap: 6 }}>
              <Wallet size={14} /> Your wallet balance
            </span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
              {loadingBalance || balance === null ? '…' : `₦${balance.toLocaleString('en-NG')}`}
            </strong>
          </div>

          {!loadingBalance && balance !== null && !hasEnough && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--warn-amber-bg)',
                color: 'var(--warn-amber)',
                fontSize: 12.5,
                marginBottom: 14,
              }}
            >
              You need ₦{shortfall.toLocaleString('en-NG')} more in your wallet to subscribe.
            </div>
          )}

          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ flex: 1 }}
              onClick={onClose}
            >
              Cancel
            </button>
            {!loadingBalance && balance !== null && !hasEnough ? (
              <button
                type="button"
                className="btn btn-safe"
                style={{ flex: 1.4 }}
                onClick={() => {
                  onClose();
                  onOpenWallet();
                }}
              >
                <Wallet size={14} /> Top Up Wallet
              </button>
            ) : (
              <button
                id="btn-confirm-paid-subscribe"
                type="button"
                className="btn btn-safe"
                style={{ flex: 1.4 }}
                disabled={paying || loadingBalance}
                onClick={handleConfirmPay}
              >
                {paying ? 'Processing…' : `Pay ₦${price.toLocaleString('en-NG')}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
