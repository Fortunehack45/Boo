import { useRef, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  children: ReactNode;
}

const THRESHOLD = 68;
const MAX_PULL = 112;

export function PullToRefresh({ onRefresh, children }: PullToRefreshProps) {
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
            position: 'fixed',
            top: `calc(env(safe-area-inset-top) + ${Math.max(8, pullDistance - 24)}px)`,
            left: '50%',
            transform: `translateX(-50%) scale(${refreshing ? 1 : 0.7 + progress * 0.3})`,
            width: 36,
            height: 36,
            borderRadius: '999px',
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border-hairline)',
            boxShadow: 'var(--shadow-popover)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: progress >= 1 || refreshing ? 'var(--safe-emerald)' : 'var(--ink-secondary)',
            zIndex: 46,
            pointerEvents: 'none',
            transition: pullingRef.current ? 'none' : 'top 0.2s ease, transform 0.2s ease, opacity 0.2s ease',
          }}
        >
          <RefreshCw
            size={18}
            style={{
              transform: refreshing ? undefined : `rotate(${progress * 270}deg)`,
              animation: refreshing ? 'spin 0.8s linear infinite' : undefined,
            }}
          />
        </div>
      )}
      <div
        style={{
          transform: pullDistance > 0 ? `translateY(${pullDistance}px)` : undefined,
          transition: pullingRef.current ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
}
