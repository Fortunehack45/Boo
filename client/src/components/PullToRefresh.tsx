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
      pullingRef.current = true;
      const damped = Math.min(MAX_PULL, delta * 0.48);
      setPullDistance(damped);
    } else if (delta <= 0) {
      pullingRef.current = false;
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (refreshing) return;
    const wasPulling = pullingRef.current;
    const dist = pullDistance;
    startYRef.current = null;
    pullingRef.current = false;

    if (wasPulling && dist >= THRESHOLD) {
      setRefreshing(true);
      setPullDistance(52);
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
  const visible = pullDistance > 4 || refreshing;
  const rawHeight = refreshing ? 46 : Math.max(0, pullDistance * 0.72);

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{ minHeight: '100%' }}
    >
      {visible && (
        <div
          aria-hidden="true"
          style={{
            height: safeTop ? `calc(${rawHeight}px + var(--safe-top, 0px))` : rawHeight,
            paddingTop: safeTop ? 'var(--safe-top, 0px)' : 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            opacity: refreshing ? 1 : Math.min(1, progress * 1.15),
            transform: `scale(${refreshing ? 1 : 0.76 + progress * 0.24})`,
            transition: pullingRef.current ? 'none' : 'height 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease',
          }}
        >
          <BooLogo height={22} loop={refreshing} />
        </div>
      )}
      <div>
        {children}
      </div>
    </div>
  );
}
