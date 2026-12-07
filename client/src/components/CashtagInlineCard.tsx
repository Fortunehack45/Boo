import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Maximize2, Minimize2, PenLine, TrendingUp, X } from 'lucide-react';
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

function formatChartTimestamp(ts?: number): string {
  const d = ts ? new Date(ts) : new Date();
  const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${datePart} at ${timePart}`;
}

export function CashtagInlineCard({
  symbol,
  compact = false,
  toggleable = false,
  defaultExpanded,
  cardSurface = false,
  onDarkBubble = false,
  onExpand,
  onDismiss,
  onPostChart,
  onModeChange,
}: {
  symbol: string;
  compact?: boolean;
  toggleable?: boolean;
  defaultExpanded?: boolean;
  cardSurface?: boolean;
  onDarkBubble?: boolean;
  onExpand?: (sym: string) => void;
  onDismiss?: () => void;
  onPostChart?: (sym: string) => void;
  onModeChange?: (mode: 'compact' | 'chart') => void;
}) {
  const cleanSym = symbol.replace(/^\$/, '').toUpperCase();
  const [expanded, setExpanded] = useState<boolean>(() =>
    defaultExpanded !== undefined ? defaultExpanded : !compact
  );
  const isCompact = toggleable ? !expanded : compact;
  const [range, setRange] = useState<(typeof RANGES)[number]>('1D');
  const [quote, setQuote] = useState<InlineQuote | null>(null);
  const [hoverPoint, setHoverPoint] = useState<MarketPoint | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (defaultExpanded !== undefined) {
      setExpanded(defaultExpanded);
    }
  }, [defaultExpanded, cleanSym]);

  useEffect(() => {
    if (!cleanSym) return;
    let cancelled = false;
    setFailed(false);
    setHoverPoint(null);
    apiRequest<InlineQuote>(`/api/markets/quote/${encodeURIComponent(cleanSym)}?range=${isCompact ? '1D' : range}`)
      .then((res) => {
        if (!cancelled && res && res.price != null) setQuote(res);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cleanSym, range, isCompact]);

  // Keep the price live while the card is on screen
  useEffect(() => {
    if (!cleanSym) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      apiRequest<InlineQuote>(`/api/markets/quote/${encodeURIComponent(cleanSym)}?range=${isCompact ? '1D' : range}`)
        .then((res) => {
          if (res && res.price != null) setQuote(res);
        })
        .catch(() => {});
    }, 30_000);
    return () => window.clearInterval(id);
  }, [cleanSym, range, isCompact]);

  if (failed || (!quote && isCompact)) return null;
  if (!quote) {
    return (
      <div
        style={{
          margin: cardSurface ? '8px 0 0' : '8px 14px',
          padding: '14px',
          borderRadius: 16,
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

  const handleToggleMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !expanded;
    setExpanded(next);
    onModeChange?.(next ? 'chart' : 'compact');
  };

  // Mode 1: Compact Pill (default when typing $TICKER in composer / edit post, or inline in feed)
  if (isCompact) {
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
          padding: '9px 12px',
          borderRadius: 14,
          background: onDarkBubble ? 'rgba(0,0,0,0.22)' : 'var(--bg-subtle)',
          color: onDarkBubble ? '#FFFFFF' : 'var(--ink-primary)',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
          {quote.image ? (
            <img src={quote.image} alt={cleanSym} style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
          ) : (
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: onDarkBubble ? 'rgba(255,255,255,0.14)' : 'var(--bg-canvas)',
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
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                lineHeight: 1.2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {quote.name}
            </div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                color: onDarkBubble ? 'rgba(255,255,255,0.72)' : 'var(--ink-muted)',
                lineHeight: 1.2,
                marginTop: 1,
              }}
            >
              {quote.symbol}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {quote.series.length >= 2 && (
            <MarketSparkline values={quote.series.map((s) => s.p)} positive={isUp} width={44} height={18} />
          )}
          <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.2 }}>${formatMarketPrice(quote.price)}</div>
            <div style={{ fontSize: 11, fontWeight: 700, color: pctColor, lineHeight: 1.2, marginTop: 1 }}>
              {isUp ? '+' : ''}
              {quote.changePct.toFixed(2)}%
            </div>
          </div>
          {toggleable && (
            <button
              type="button"
              title="Expand to full chart card"
              aria-label="Expand to full chart card"
              onClick={handleToggleMode}
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                border: 'none',
                background: onDarkBubble ? 'rgba(255,255,255,0.14)' : 'var(--bg-canvas)',
                color: onDarkBubble ? '#FFFFFF' : 'var(--ink-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Maximize2 size={12} />
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              title="Remove market preview"
              aria-label="Remove market preview"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                border: 'none',
                background: onDarkBubble ? 'rgba(255,255,255,0.14)' : 'var(--bg-canvas)',
                color: onDarkBubble ? '#FFFFFF' : 'var(--ink-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Mode 2: Square Chart Card (shared via "Post Chart" from Search, toggled open, or expanded post)
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        marginTop: cardSurface ? 8 : 0,
        padding: cardSurface ? '14px 16px' : '14px 16px 16px',
        borderRadius: cardSurface ? 16 : 0,
        borderBottom: cardSurface ? 'none' : '1px solid var(--border-hairline)',
        background: cardSurface ? 'var(--bg-subtle)' : 'var(--bg-canvas)',
        color: 'var(--ink-primary)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <div
          role="button"
          tabIndex={0}
          onClick={openModal}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openModal();
            }
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, cursor: 'pointer' }}
        >
          {quote.image ? (
            <img src={quote.image} alt={cleanSym} style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
          ) : (
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: cardSurface ? 'var(--bg-canvas)' : 'var(--bg-subtle)',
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
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-primary)', lineHeight: 1.2 }}>{quote.name}</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 1 }}>
              {quote.symbol} · {quote.exchange}
              {quote.marketCap != null ? ` · ${formatCompactNumber(quote.marketCap)} MC` : ''} · {quote.currency}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {onPostChart && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPostChart(cleanSym);
              }}
              style={{
                height: 30,
                padding: '0 12px',
                borderRadius: 999,
                border: 'none',
                background: 'var(--ink-primary)',
                color: 'var(--bg-canvas)',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                whiteSpace: 'nowrap',
              }}
            >
              <PenLine size={12} />
              Post Chart
            </button>
          )}
          {toggleable ? (
            <button
              type="button"
              title="Switch to compact preview"
              aria-label="Switch to compact preview"
              onClick={handleToggleMode}
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: 'none',
                background: cardSurface ? 'var(--bg-canvas)' : 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Minimize2 size={14} />
            </button>
          ) : (
            <button
              type="button"
              title="Open full market details"
              aria-label="Open full market details"
              onClick={openModal}
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: 'none',
                background: cardSurface ? 'var(--bg-canvas)' : 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Maximize2 size={14} />
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              title="Remove market preview"
              aria-label="Remove market preview"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: 'none',
                background: cardSurface ? 'var(--bg-canvas)' : 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Price & Delta */}
      <div style={{ marginBottom: 4 }}>
        <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: -0.7, fontVariantNumeric: 'tabular-nums', lineHeight: 1.15, color: 'var(--ink-primary)' }}>
          ${formatMarketPrice(displayPrice)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 3, fontSize: 12.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: isUp ? '#10B981' : '#EF4444' }}>
          {isUp ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
          <span>
            {delta >= 0 ? '+' : '-'}${formatMarketPrice(Math.abs(delta))} ({deltaPct >= 0 ? '+' : ''}
            {deltaPct.toFixed(2)}%)
          </span>
          <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
            · {formatChartTimestamp(hoverPoint?.t)}
          </span>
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
                background: active ? (cardSurface ? 'var(--bg-canvas)' : 'var(--bg-subtle)') : 'transparent',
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
