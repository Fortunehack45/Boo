import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, MessageSquarePlus, TrendingUp, X } from 'lucide-react';
import { apiRequest, type FeedPost } from '../api';
import { MarketChart, formatCompactNumber, formatMarketPrice, type MarketPoint } from './MarketSparkline';
import { Avatar } from './Avatar';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { RichPostText } from './RichPostText';

export interface CashtagTarget {
  symbol: string;
  type?: 'crypto' | 'stock' | 'etf' | 'auto';
  coinId?: string;
}

interface MarketQuote {
  symbol: string;
  name: string;
  assetType: string;
  exchange: string;
  currency: string;
  price: number;
  change: number;
  changePct: number;
  prevClose: number | null;
  high: number | null;
  low: number | null;
  volume24h: number | null;
  marketCap: number | null;
  image: string | null;
  range: string;
  series: MarketPoint[];
}

const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'ALL'] as const;

export function CashtagMarketModal({
  target,
  onClose,
  onComposeWithCashtag,
  onOpenPost,
}: {
  target: CashtagTarget | null;
  onClose: () => void;
  onComposeWithCashtag?: (symbol: string) => void;
  onOpenPost?: (postId: string) => void;
}) {
  const [range, setRange] = useState<(typeof RANGES)[number]>('1D');
  const [quote, setQuote] = useState<MarketQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hoverPoint, setHoverPoint] = useState<MarketPoint | null>(null);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);

  const symbol = target?.symbol?.replace(/^\$/, '').toUpperCase() || '';

  useEffect(() => {
    if (!symbol) return;
    setHoverPoint(null);
    setError('');
    setLoading(true);
    let cancelled = false;

    const qs = new URLSearchParams({ range });
    if (target?.type) qs.set('type', target.type);
    if (target?.coinId) qs.set('coinId', target.coinId);

    apiRequest<MarketQuote>(`/api/markets/quote/${encodeURIComponent(symbol)}?${qs.toString()}`)
      .then((res) => {
        if (!cancelled) setQuote(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setQuote(null);
          setError(err instanceof Error ? err.message : `Could not load $${symbol}`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol, range, target?.type, target?.coinId]);

  // Live refresh: silently re-pull the quote every 30s (matches server cache TTL)
  useEffect(() => {
    if (!symbol) return;
    const qs = new URLSearchParams({ range });
    if (target?.type) qs.set('type', target.type);
    if (target?.coinId) qs.set('coinId', target.coinId);
    const id = window.setInterval(() => {
      if (document.hidden) return;
      apiRequest<MarketQuote>(`/api/markets/quote/${encodeURIComponent(symbol)}?${qs.toString()}`)
        .then((res) => {
          if (res && res.price != null) setQuote(res);
        })
        .catch(() => {});
    }, 30_000);
    return () => window.clearInterval(id);
  }, [symbol, range, target?.type, target?.coinId]);

  useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    setPostsLoading(true);
    apiRequest<{ posts?: FeedPost[] }>(`/api/search?q=${encodeURIComponent('$' + symbol)}&type=posts`)
      .then((res) => {
        if (!cancelled) setPosts(res.posts || []);
      })
      .catch(() => {
        if (!cancelled) setPosts([]);
      })
      .finally(() => {
        if (!cancelled) setPostsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  if (!target || !symbol) return null;

  const displayPrice = hoverPoint ? hoverPoint.p : quote?.price ?? null;
  const basePrice = quote?.prevClose ?? (quote?.series?.[0]?.p ?? null);
  const displayChange =
    hoverPoint && basePrice != null
      ? hoverPoint.p - basePrice
      : quote?.change ?? 0;
  const displayChangePct =
    hoverPoint && basePrice
      ? ((hoverPoint.p - basePrice) / basePrice) * 100
      : quote?.changePct ?? 0;
  const isPositive = displayChangePct >= 0;

  const hoverTimeLabel = hoverPoint
    ? new Date(hoverPoint.t).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        ...(range === '1D' || range === '1W' ? { hour: 'numeric', minute: '2-digit' } : { year: 'numeric' }),
      })
    : `${range} performance`;

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(0, 0, 0, 0.48)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'var(--bg-canvas)',
          color: 'var(--ink-primary)',
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          borderTop: '1px solid var(--border-hairline)',
          boxShadow: '0 -12px 44px rgba(0, 0, 0, 0.36)',
          paddingBottom: 'calc(20px + var(--safe-bottom, 0px))',
        }}
      >
        {/* Top bar */}
        <div
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 5,
            background: 'var(--bg-canvas)',
            padding: '8px 16px 12px',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: 36,
              height: 4,
              borderRadius: 999,
              background: 'var(--border-strong)',
              margin: '0 auto 10px',
              opacity: 0.75,
            }}
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {quote?.image ? (
              <img
                src={quote.image}
                alt={symbol}
                style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
              />
            ) : (
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: 12,
                  color: 'var(--safe-emerald)',
                  flexShrink: 0,
                }}
              >
                {symbol.slice(0, 3)}
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 700, fontSize: 16 }}>${symbol}</span>
                {quote?.exchange && (
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                      border: '1px solid var(--border-hairline)',
                      letterSpacing: 0.3,
                    }}
                  >
                    {quote.exchange}
                  </span>
                )}
              </div>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--ink-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {quote?.name || (loading ? 'Loading market data…' : symbol)}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label="Close market sheet"
            onClick={onClose}
            style={{ width: 34, height: 34, borderRadius: '50%' }}
          >
            <X size={18} />
          </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: '14px 16px 0' }}>
          {loading && !quote ? (
            <div style={{ padding: '36px 0', textAlign: 'center', color: 'var(--ink-secondary)', fontSize: 14 }}>
              Fetching live market data for ${symbol}…
            </div>
          ) : error && !quote ? (
            <div style={{ padding: '28px 12px', textAlign: 'center' }}>
              <TrendingUp size={28} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} />
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>No live market data for ${symbol}</div>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{error}</div>
            </div>
          ) : quote ? (
            <>
              {/* Hero Price */}
              <div style={{ marginBottom: 8 }}>
                <div
                  style={{
                    fontSize: 32,
                    fontWeight: 800,
                    letterSpacing: -0.8,
                    fontVariantNumeric: 'tabular-nums',
                    lineHeight: 1.15,
                  }}
                >
                  ${formatMarketPrice(displayPrice)}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      fontSize: 13,
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                      color: isPositive ? '#10B981' : '#EF4444',
                    }}
                  >
                    {isPositive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                    {displayChange >= 0 ? '+' : '-'}${formatMarketPrice(Math.abs(displayChange))} ({displayChangePct >= 0 ? '+' : ''}
                    {displayChangePct.toFixed(2)}%)
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{hoverTimeLabel}</span>
                </div>
              </div>

              {/* Interactive Custom SVG Chart */}
              <div style={{ margin: '10px -4px 8px', opacity: loading ? 0.55 : 1, transition: 'opacity 150ms' }}>
                <MarketChart
                  series={quote.series}
                  prevClose={range === '1D' ? quote.prevClose : quote.series?.[0]?.p}
                  positive={isPositive}
                  onHoverPoint={setHoverPoint}
                />
              </div>

              {/* Timeframe Switcher */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                  padding: '4px',
                  borderRadius: 12,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  marginBottom: 14,
                }}
              >
                {RANGES.map((r) => {
                  const active = r === range;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      style={{
                        flex: 1,
                        height: 30,
                        borderRadius: 9,
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 12,
                        fontWeight: 700,
                        background: active ? 'var(--bg-canvas)' : 'transparent',
                        color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                        boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                      }}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>

              {/* Market Stats Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, 1fr)',
                  gap: 8,
                  marginBottom: 14,
                }}
              >
                {[
                  { label: 'High', value: quote.high != null ? `$${formatMarketPrice(quote.high)}` : '—' },
                  { label: 'Low', value: quote.low != null ? `$${formatMarketPrice(quote.low)}` : '—' },
                  { label: 'Volume', value: formatCompactNumber(quote.volume24h) },
                  {
                    label: quote.marketCap != null ? 'Market Cap' : 'Prev Close',
                    value:
                      quote.marketCap != null
                        ? formatCompactNumber(quote.marketCap)
                        : quote.prevClose != null
                        ? `$${formatMarketPrice(quote.prevClose)}`
                        : '—',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginBottom: 2 }}>{stat.label}</div>
                    <div style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{stat.value}</div>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {/* Discuss button */}
          {onComposeWithCashtag && (
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                onClose();
                onComposeWithCashtag(symbol);
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginBottom: 16,
              }}
            >
              <MessageSquarePlus size={16} />
              Post about ${symbol}
            </button>
          )}

          {/* Boo Posts mentioning $SYMBOL */}
          <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-secondary)', marginBottom: 10 }}>
              Posts mentioning ${symbol}
            </div>
            {postsLoading ? (
              <div style={{ fontSize: 13, color: 'var(--ink-muted)', padding: '12px 0' }}>Loading posts…</div>
            ) : posts.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--ink-muted)', padding: '10px 0 6px' }}>
                No posts about ${symbol} yet. Be the first to share your take!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {posts.slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      if (onOpenPost) {
                        onClose();
                        onOpenPost(p.id);
                      }
                    }}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      cursor: onOpenPost ? 'pointer' : 'default',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <Avatar name={p.author_alias || 'User'} avatarUrl={p.author_avatar || undefined} size={24} />
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{p.author_alias}</span>
                      {(p.author_kyc === 'VERIFIED' || p.author_org_verified) && (
                        <VerifiedBadge size={13} isOrg={Boolean(p.author_org_verified)} />
                      )}
                      {p.author_affiliated_org && <AffiliateBadge org={p.author_affiliated_org} size={13} />}
                      <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>@{p.author_username}</span>
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.4 }}>
                      <RichPostText text={p.content} disableLinks />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
