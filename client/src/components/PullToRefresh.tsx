import { useRef, useState, type ReactNode } from 'react';
import { BooLogo } from './BooLogo';

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  safeTop?: boolean;
  children: ReactNode;
}

const THRESHOLD = 68;
const MAX_PULL = 112;

export function PullToRefresh({ onRefresh, safeTop = false, children }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const startYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);

  const isAtTop = () => {
    if (window.scrollY > 2) return false;
    const el = document.scrollingElement;
    return !el || el.scrollTop <= 2;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (refreshing || e.touches.length !== 1) return;
    if (isAtTop()) {
      startYRef.current = e.touches[0].clientY;
      pullingRef.current = false;
    } else {
      startYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (refreshing || startYRef.current === null) return;
    const delta = e.touches[0].clientY - startYRef.current;
    if (delta > 6 && isAtTop()) {
      if (!pullingRef.current) {
        pullingRef.current = true;
        setIsPulling(true);
      }
      const damped = Math.min(MAX_PULL, delta * 0.48);
      setPullDistance(damped);
    } else if (delta <= 0) {
      if (pullingRef.current) {
        pullingRef.current = false;
        setIsPulling(false);
      }
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (refreshing) return;
    const wasPulling = pullingRef.current;
    const dist = pullDistance;
    startYRef.current = null;
    pullingRef.current = false;
    setIsPulling(false);

    if (wasPulling && dist >= THRESHOLD) {
      setRefreshing(true);
      setPullDistance(56);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  const progress = Math.min(1, pullDistance / THRESHOLD);
  const active = pullDistance > 2 || refreshing;
  const rawHeight = refreshing ? 50 : Math.max(0, pullDistance * 0.72);
  const heightCss = active
    ? safeTop
      ? `calc(${rawHeight}px + var(--safe-top, 0px))`
      : `${rawHeight}px`
    : '0px';

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{ minHeight: '100%' }}
    >
      <div
        aria-hidden="true"
        style={{
          height: heightCss,
          paddingTop: active && safeTop ? 'var(--safe-top, 0px)' : 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          opacity: refreshing ? 1 : active ? Math.min(1, progress * 1.15) : 0,
          transition: isPulling
            ? 'none'
            : 'height 320ms cubic-bezier(0.22, 1, 0.36, 1), padding-top 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
          willChange: 'height, opacity',
        }}
      >
        <div
          style={{
            transform: `scale(${refreshing ? 1 : active ? 0.72 + progress * 0.28 : 0.6})`,
            transition: isPulling ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <BooLogo height={22} loop={refreshing} />
        </div>
      </div>
      <div>
        {children}
      </div>
    </div>
  );
}
