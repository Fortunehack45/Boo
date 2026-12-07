import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Maximize2, TrendingUp } from 'lucide-react';
import { apiRequest } from '../api';
import { MarketChart, MarketSparkline, formatCompactNumber, formatMarketPrice, type MarketPoint } from './MarketSparkline';

interface InlineQuote {
  symbol: string;
  name: string;
  assetType: string;
  exchange: string;
  currency: string;
  price: number;
  change: number;
  changePct: number;
  prevClose: number | null;
  volume24h: number | null;
  marketCap: number | null;
  image: string | null;
  series: MarketPoint[];
}

const RANGES = ['1D', '1W', '1M', '1Y', 'ALL'] as const;

export function extractFirstCashtag(text: string | null | undefined, requireComplete = false): string | null {
  if (!text || typeof text !== 'string') return null;
  const rx = requireComplete
    ? /(?:^|\s)\$([A-Za-z]{1,10})(?=\s|[.,!?;:]|$)/
    : /(?:^|\s)\$([A-Za-z]{1,10})\b/;
  const m = text.match(rx);
  return m ? m[1].toUpperCase() : null;
}

export function CashtagInlineCard({
  symbol,
  compact = false,
  onDarkBubble = false,
  onExpand,
  onDismiss,
}: {
  symbol: string;
  compact?: boolean;
  onDarkBubble?: boolean;
  onExpand?: (sym: string) => void;
  onDismiss?: () => void;
}) {
  const cleanSym = symbol.replace(/^\$/, '').toUpperCase();
  const [range, setRange] = useState<(typeof RANGES)[number]>('1D');
  const [quote, setQuote] = useState<InlineQuote | null>(null);
  const [hoverPoint, setHoverPoint] = useState<MarketPoint | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!cleanSym) return;
    let cancelled = false;
    setFailed(false);
    setHoverPoint(null);
    apiRequest<InlineQuote>(`/api/markets/quote/${encodeURIComponent(cleanSym)}?range=${compact ? '1D' : range}`)
      .then((res) => {
        if (!cancelled && res && res.price != null) setQuote(res);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cleanSym, range, compact]);

  // Keep the price live while the card is on screen
  useEffect(() => {
    if (!cleanSym) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      apiRequest<InlineQuote>(`/api/markets/quote/${encodeURIComponent(cleanSym)}?range=${compact ? '1D' : range}`)
        .then((res) => {
          if (res && res.price != null) setQuote(res);
        })
        .catch(() => {});
    }, 30_000);
    return () => window.clearInterval(id);
  }, [cleanSym, range, compact]);

  if (failed || (!quote && compact)) return null;
  if (!quote) {
    return (
      <div
        style={{
          margin: '8px 14px',
          padding: '14px',
          borderRadius: 14,
          border: '1px solid var(--border-hairline)',
          background: 'var(--bg-subtle)',
          fontSize: 13,
          color: 'var(--ink-muted)',
        }}
      >
        Loading ${cleanSym} market chart…
      </div>
    );
  }

  const displayPrice = hoverPoint ? hoverPoint.p : quote.price;
  const base = quote.prevClose ?? (quote.series?.[0]?.p ?? quote.price);
  const delta = hoverPoint ? hoverPoint.p - base : quote.change;
  const deltaPct = hoverPoint && base ? ((hoverPoint.p - base) / base) * 100 : quote.changePct;
  const isUp = deltaPct >= 0;

  const openModal = () => {
    if (onExpand) {
      onExpand(cleanSym);
    } else {
      window.dispatchEvent(new CustomEvent('boo:open-cashtag', { detail: { symbol: cleanSym } }));
    }
  };

  if (compact) {
    const pctColor = onDarkBubble
      ? isUp
        ? '#6EE7B7'
        : '#FCA5A5'
      : isUp
        ? '#10B981'
        : '#EF4444';

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          openModal();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            openModal();
          }
        }}
        style={{
          marginTop: 8,
          width: '100%',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '8px 11px',
          borderRadius: 12,
          border: onDarkBubble ? '1px solid rgba(255,255,255,0.22)' : '1px solid var(--border-hairline)',
          background: onDarkBubble ? 'rgba(0,0,0,0.22)' : 'var(--bg-subtle)',
          color: onDarkBubble ? '#FFFFFF' : 'var(--ink-primary)',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          {quote.image ? (
            <img src={quote.image} alt={cleanSym} style={{ width: 26, height: 26, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
          ) : (
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                background: onDarkBubble ? 'rgba(255,255,255,0.14)' : 'var(--bg-canvas)',
                border: onDarkBubble ? '1px solid rgba(255,255,255,0.2)' : '1px solid var(--border-hairline)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: onDarkBubble ? '#6EE7B7' : '#10B981',
                flexShrink: 0,
              }}
            >
              <TrendingUp size={13} />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
              <span>${quote.symbol}</span>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: onDarkBubble ? 'rgba(255,255,255,0.78)' : 'var(--ink-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {quote.name}
              </span>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {quote.series.length >= 2 && (
            <MarketSparkline values={quote.series.map((s) => s.p)} positive={isUp} width={44} height={18} />
          )}
          <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>${formatMarketPrice(quote.price)}</div>
            <div style={{ fontSize: 11, fontWeight: 700, color: pctColor }}>
              {isUp ? '+' : ''}
              {quote.changePct.toFixed(2)}%
            </div>
          </div>
          {onDismiss && (
            <button
              type="button"
              aria-label="Remove preview"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: onDarkBubble ? 'rgba(255,255,255,0.75)' : 'var(--ink-muted)',
                cursor: 'pointer',
                padding: 2,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 15,
                lineHeight: 1,
              }}
            >
              ×
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '14px 16px',
        borderBottom: '1px solid var(--border-hairline)',
        background: 'var(--bg-canvas)',
        color: 'var(--ink-primary)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          {quote.image ? (
            <img src={quote.image} alt={cleanSym} style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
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
                color: '#10B981',
                flexShrink: 0,
              }}
            >
              {cleanSym.slice(0, 3)}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--ink-primary)' }}>{quote.name}</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              {quote.symbol} · {quote.exchange}
              {quote.marketCap != null ? ` · ${formatCompactNumber(quote.marketCap)} MC` : ''} · {quote.currency}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          title="Open full market details"
          aria-label="Open full market details"
          onClick={openModal}
          style={{ width: 32, height: 32, borderRadius: '50%' }}
        >
          <Maximize2 size={15} />
        </button>
      </div>

      {/* Price & Delta */}
      <div style={{ marginBottom: 4 }}>
        <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: -0.7, fontVariantNumeric: 'tabular-nums', lineHeight: 1.15, color: 'var(--ink-primary)' }}>
          ${formatMarketPrice(displayPrice)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: isUp ? '#10B981' : '#EF4444' }}>
          {isUp ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
          <span>
            {delta >= 0 ? '+' : '-'}${formatMarketPrice(Math.abs(delta))} ({deltaPct >= 0 ? '+' : ''}
            {deltaPct.toFixed(2)}%)
          </span>
          {quote.volume24h != null && (
            <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>· Vol: {formatCompactNumber(quote.volume24h)}</span>
          )}
        </div>
      </div>

      {/* Interactive SVG Chart */}
      <div style={{ margin: '6px -4px' }}>
        <MarketChart
          series={quote.series}
          prevClose={range === '1D' ? quote.prevClose : quote.series?.[0]?.p}
          positive={isUp}
          onHoverPoint={setHoverPoint}
        />
      </div>

      {/* Timeframe Pills */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6 }}>
        {RANGES.map((r) => {
          const active = r === range;
          return (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              style={{
                flex: 1,
                height: 28,
                borderRadius: 999,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                background: active ? 'var(--bg-subtle)' : 'transparent',
                color: active ? 'var(--ink-primary)' : 'var(--ink-muted)',
              }}
            >
              {r}
            </button>
          );
        })}
      </div>
    </div>
  );
}
