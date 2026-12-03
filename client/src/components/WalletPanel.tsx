import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Building2, Clock, Lock, Unlock } from 'lucide-react';
import { apiRequest, formatNgn, formatRelativeTime, type WalletInfo, type WalletTransaction } from '../api';
import { Dropdown } from './Dropdown';

interface WalletPanelProps {
  onToast: (msg: string, isError?: boolean) => void;
}

const DEPOSIT_CHANNELS = [
  { value: 'Bank Transfer (NIP)', label: 'Bank Transfer (NIP)', sublabel: 'Instant Nigerian interbank transfer' },
  { value: 'Virtual Account', label: 'Dedicated Virtual Account', sublabel: 'Transfer from any Nigerian bank app' },
  { value: 'USSD (*737# / *901#)', label: 'USSD (*737# / *901#)', sublabel: 'Works offline without mobile data' },
  { value: 'Paystack Transfer', label: 'Paystack Transfer', sublabel: 'Verified bank transfer checkout' },
];

const NIGERIAN_BANKS = [
  { value: 'GTBank', label: 'GTBank (Guaranty Trust)' },
  { value: 'Access Bank', label: 'Access Bank' },
  { value: 'Zenith Bank', label: 'Zenith Bank' },
  { value: 'Kuda Bank', label: 'Kuda Microfinance Bank' },
  { value: 'OPay', label: 'OPay Digital Services' },
  { value: 'Moniepoint', label: 'Moniepoint MFB' },
  { value: 'UBA', label: 'United Bank for Africa (UBA)' },
  { value: 'First Bank', label: 'First Bank of Nigeria' },
];

const QUICK_AMOUNTS = [10000, 25000, 50000, 100000];

export function WalletPanel({ onToast }: WalletPanelProps) {
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'deposit' | 'withdraw' | null>(null);
  const [busy, setBusy] = useState(false);

  // Deposit form
  const [depAmount, setDepAmount] = useState('25000');
  const [depChannel, setDepChannel] = useState('Bank Transfer (NIP)');

  // Withdraw form
  const [wdrAmount, setWdrAmount] = useState('20000');
  const [wdrBank, setWdrBank] = useState('GTBank');
  const [wdrAccountNum, setWdrAccountNum] = useState('');
  const [wdrAccountName, setWdrAccountName] = useState('');

  const loadWallet = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ wallet: WalletInfo; transactions: WalletTransaction[] }>('/api/wallet');
      setWallet(res.wallet);
      setTransactions(res.transactions);
      if (res.wallet.bank_name) setWdrBank(res.wallet.bank_name);
      if (res.wallet.account_name) setWdrAccountName(res.wallet.account_name);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load wallet.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWallet();
  }, []);

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const amountNgn = Number(depAmount);
      const res = await apiRequest<{ reference: string }>('/api/wallet/deposit', {
        method: 'POST',
        body: { amountNgn, channel: depChannel },
      });
      setModal(null);
      await loadWallet(true);
      onToast(`Deposited ${formatNgn(amountNgn)} · Ref ${res.reference}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Deposit failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const amountNgn = Number(wdrAmount);
      const res = await apiRequest<{ reference: string }>('/api/wallet/withdraw', {
        method: 'POST',
        body: {
          amountNgn,
          bankName: wdrBank,
          accountNumber: wdrAccountNum.trim(),
          accountName: wdrAccountName.trim(),
        },
      });
      setModal(null);
      setWdrAccountNum('');
      await loadWallet(true);
      onToast(`Withdrawal of ${formatNgn(amountNgn)} sent · Ref ${res.reference}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Withdrawal failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleReleasePending = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ released: number }>('/api/wallet/release-pending', { method: 'POST' });
      await loadWallet(true);
      onToast(`Released ${formatNgn(res.released)} from pending escrow to available balance.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not release escrow.', true);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !wallet) {
    return <div className="section-pad muted">Loading wallet…</div>;
  }

  return (
    <div>
      {/* Balance Header */}
      <div className="section-pad" style={{ borderBottom: '1px solid var(--border-hairline)' }}>
        <div className="row-between">
          <div>
            <h1 className="page-title">Wallet</h1>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>
              NGN balance, booking safety escrow, and instant bank payouts.
            </p>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 12 }}>
          <div className="card" style={{ background: 'var(--bg-dark)', color: '#FFFFFF', borderColor: 'var(--bg-dark)' }}>
            <div style={{ fontSize: 12, opacity: 0.72, fontWeight: 500 }}>Available Balance</div>
            <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.03em', marginTop: 6 }}>
              {formatNgn(wallet?.available_balance_ngn ?? 0)}
            </div>
            <div style={{ fontSize: 11.5, opacity: 0.7, marginTop: 6 }}>Ready for withdrawal</div>
          </div>

          <div className="card" style={{ background: 'var(--bg-subtle)' }}>
            <div className="row" style={{ gap: 5, fontSize: 12, color: 'var(--ink-secondary)', fontWeight: 600 }}>
              <Clock size={13} /> Pending Escrow
            </div>
            <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.03em', marginTop: 6 }}>
              {formatNgn(wallet?.pending_balance_ngn ?? 0)}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 6 }}>Releases on safe check-out</div>
          </div>
        </div>

        <div className="row-wrap" style={{ gap: 8 }}>
          <button id="btn-open-deposit" className="btn btn-primary" style={{ flex: 1 }} onClick={() => setModal('deposit')}>
            <ArrowDownLeft size={16} /> Deposit
          </button>
          <button id="btn-open-withdraw" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setModal('withdraw')}>
            <ArrowUpRight size={16} /> Withdraw
          </button>
          {(wallet?.pending_balance_ngn ?? 0) > 0 && (
            <button
              id="btn-release-escrow"
              className="btn btn-safe btn-block"
              disabled={busy}
              onClick={handleReleasePending}
            >
              <Unlock size={15} /> Release Pending Escrow ({formatNgn(wallet!.pending_balance_ngn)})
            </button>
          )}
        </div>

        {wallet?.bank_name && (
          <div className="row-between card-subtle" style={{ padding: '10px 12px' }}>
            <div className="row" style={{ gap: 8, minWidth: 0 }}>
              <Building2 size={16} color="#525866" />
              <div style={{ fontSize: 13, minWidth: 0 }}>
                <strong style={{ whiteSpace: 'nowrap' }}>{wallet.bank_name}</strong>{' '}
                <span className="mono muted">•••• {wallet.account_last4}</span>
              </div>
            </div>
            <span className="badge badge-safe">Payout Account</span>
          </div>
        )}
      </div>

      {/* Transaction History */}
      <div>
        <div className="section-heading" style={{ padding: '14px 16px 4px', margin: 0 }}>
          Transaction History
        </div>
        {transactions.length === 0 ? (
          <div className="section-pad muted" style={{ fontSize: 13.5 }}>
            No wallet transactions yet.
          </div>
        ) : (
          transactions.map((tx) => {
            const isCredit = tx.type === 'DEPOSIT' || tx.type === 'ESCROW_RELEASE';
            const isPending = tx.status === 'PENDING';
            return (
              <div key={tx.id} className="list-row">
                <div className="row-between" style={{ alignItems: 'flex-start', gap: 12 }}>
                  <div className="row" style={{ alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        background: isPending ? 'var(--warn-amber-bg)' : isCredit ? 'var(--safe-emerald-bg)' : 'var(--bg-subtle)',
                        color: isPending ? 'var(--warn-amber)' : isCredit ? 'var(--safe-emerald)' : 'var(--ink-primary)',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {isPending ? <Lock size={15} /> : isCredit ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13.5, wordBreak: 'break-word' }}>{tx.description}</div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                        {tx.channel} · <span className="mono" style={{ fontSize: 11.5 }}>{tx.reference}</span>
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 14,
                        color: isPending ? 'var(--warn-amber)' : isCredit ? 'var(--safe-emerald)' : 'var(--ink-primary)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isPending ? '' : isCredit ? '+' : '-'}{formatNgn(tx.amount_ngn)}
                    </div>
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                      {isPending ? 'Pending' : formatRelativeTime(tx.created_at)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Deposit Modal */}
      {modal === 'deposit' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 4 }}>Deposit NGN</h2>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
              Fund your wallet via Nigerian bank transfer, virtual account, or USSD.
            </p>
            <form className="form-stack" onSubmit={handleDeposit} autoComplete="off">
              <div className="field">
                <label>Funding Method</label>
                <Dropdown
                  id="dd-deposit-channel"
                  value={depChannel}
                  options={DEPOSIT_CHANNELS}
                  onChange={setDepChannel}
                />
              </div>
              <div className="field">
                <label htmlFor="input-dep-amount">Amount (NGN)</label>
                <input
                  id="input-dep-amount"
                  className="input mono"
                  type="number"
                  min={1000}
                  step={500}
                  value={depAmount}
                  onChange={(e) => setDepAmount(e.target.value)}
                  required
                />
              </div>
              <div className="row-wrap" style={{ gap: 6 }}>
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`btn btn-sm ${Number(depAmount) === amt ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setDepAmount(String(amt))}
                  >
                    {formatNgn(amt)}
                  </button>
                ))}
              </div>
              <div className="grid-2" style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button>
                <button id="btn-confirm-deposit" type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Processing…' : `Deposit ${formatNgn(Number(depAmount) || 0)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Withdraw Modal */}
      {modal === 'withdraw' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 4 }}>Withdraw to Bank</h2>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
              Available: <strong>{formatNgn(wallet?.available_balance_ngn ?? 0)}</strong> · Instant NIP payout.
            </p>
            <form className="form-stack" onSubmit={handleWithdraw} autoComplete="off">
              <div className="field">
                <label>Nigerian Bank</label>
                <Dropdown
                  id="dd-withdraw-bank"
                  value={wdrBank}
                  options={NIGERIAN_BANKS}
                  onChange={setWdrBank}
                />
              </div>
              <div className="field">
                <label htmlFor="input-wdr-nuban">10-Digit NUBAN Account Number</label>
                <input
                  id="input-wdr-nuban"
                  className="input mono"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={10}
                  placeholder="0123456789"
                  value={wdrAccountNum}
                  onChange={(e) => setWdrAccountNum(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="input-wdr-name">Account Holder Name</label>
                <input
                  id="input-wdr-name"
                  className="input"
                  autoComplete="off"
                  placeholder="e.g. Amara V."
                  value={wdrAccountName}
                  onChange={(e) => setWdrAccountName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="input-wdr-amount">Withdrawal Amount (NGN)</label>
                <input
                  id="input-wdr-amount"
                  className="input mono"
                  type="number"
                  min={1000}
                  max={wallet?.available_balance_ngn ?? 0}
                  value={wdrAmount}
                  onChange={(e) => setWdrAmount(e.target.value)}
                  required
                />
              </div>
              <div className="grid-2" style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button>
                <button id="btn-confirm-withdraw" type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Sending…' : `Withdraw ${formatNgn(Number(wdrAmount) || 0)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
