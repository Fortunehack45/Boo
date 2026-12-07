import { useId, useMemo, useRef, useState } from 'react';

export interface MarketPoint {
  t: number;
  p: number;
}

export function formatMarketPrice(price: number | null | undefined): string {
  if (price == null || !Number.isFinite(price)) return '—';
  if (price >= 1000) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (price >= 1) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (price >= 0.01) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  }
  return price.toLocaleString('en-US', { minimumFractionDigits: 6, maximumFractionDigits: 6 });
}

export function formatCompactNumber(num: number | null | undefined): string {
  if (num == null || !Number.isFinite(num)) return '—';
  if (num >= 1e12) return `$${(num / 1e12).toFixed(2)}T`;
  if (num >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `$${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return num.toLocaleString('en-US');
}

export function MarketSparkline({
  values,
  positive,
  width = 64,
  height = 24,
}: {
  values: number[];
  positive: boolean;
  width?: number;
  height?: number;
}) {
  const path = useMemo(() => {
    if (!values || values.length < 2) return '';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const pad = 2;
    const w = width - pad * 2;
    const h = height - pad * 2;
    return values
      .map((v, i) => {
        const x = pad + (i / (values.length - 1)) * w;
        const y = pad + h - ((v - min) / span) * h;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [values, width, height]);

  if (!path) return null;
  const stroke = positive ? '#10B981' : '#EF4444';

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', flexShrink: 0 }}>
      <path d={path} fill="none" stroke={stroke} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MarketChart({
  series,
  prevClose,
  positive,
  onHoverPoint,
}: {
  series: MarketPoint[];
  prevClose?: number | null;
  positive: boolean;
  onHoverPoint?: (pt: MarketPoint | null) => void;
}) {
  const gradId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 360;
  const H = 180;
  const PAD_X = 4;
  const PAD_Y = 12;

  const { linePath, areaPath, points, refY } = useMemo(() => {
    if (!series || series.length < 2) {
      return { linePath: '', areaPath: '', points: [] as { x: number; y: number; t: number; p: number }[], refY: null as number | null };
    }
    const vals = series.map((s) => s.p);
    if (prevClose != null && Number.isFinite(prevClose)) vals.push(prevClose);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || max * 0.01 || 1;
    const innerW = W - PAD_X * 2;
    const innerH = H - PAD_Y * 2;

    const pts = series.map((s, i) => ({
      x: PAD_X + (i / (series.length - 1)) * innerW,
      y: PAD_Y + innerH - ((s.p - min) / span) * innerH,
      t: s.t,
      p: s.p,
    }));

    const line = pts
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
      .join(' ');
    const area = `${line} L${pts[pts.length - 1].x.toFixed(2)},${H} L${pts[0].x.toFixed(2)},${H} Z`;

    const rY =
      prevClose != null && Number.isFinite(prevClose)
        ? PAD_Y + innerH - ((prevClose - min) / span) * innerH
        : null;

    return { linePath: line, areaPath: area, points: pts, refY: rY };
  }, [series, prevClose]);

  const stroke = positive ? '#10B981' : '#EF4444';

  const handlePointer = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || points.length < 2) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].x - relX);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    setHoverIdx(best);
    onHoverPoint?.(series[best]);
  };

  const clearHover = () => {
    setHoverIdx(null);
    onHoverPoint?.(null);
  };

  const activePt = hoverIdx != null ? points[hoverIdx] : null;

  if (!linePath) {
    return (
      <div
        style={{
          height: 180,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: 13,
        }}
      >
        Chart data unavailable
      </div>
    );
  }

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: '100%', height: 184, display: 'block', touchAction: 'none', cursor: 'crosshair', userSelect: 'none' }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        handlePointer(e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.buttons > 0 || e.pointerType === 'mouse') {
          handlePointer(e.clientX);
        }
      }}
      onPointerUp={clearHover}
      onPointerLeave={clearHover}
      onPointerCancel={clearHover}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {refY != null && (
        <line
          x1={PAD_X}
          y1={refY}
          x2={W - PAD_X}
          y2={refY}
          stroke="var(--text-muted)"
          strokeOpacity="0.35"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
      )}

      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

      {activePt && (
        <>
          <line
            x1={activePt.x}
            y1={0}
            x2={activePt.x}
            y2={H}
            stroke="var(--text-secondary)"
            strokeOpacity="0.45"
            strokeWidth="1"
            strokeDasharray="2 3"
          />
          <circle cx={activePt.x} cy={activePt.y} r="7" fill={stroke} fillOpacity="0.22" />
          <circle cx={activePt.x} cy={activePt.y} r="4" fill={stroke} stroke="var(--bg-surface, #fff)" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}
