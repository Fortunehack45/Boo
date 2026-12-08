import { useEffect, useRef, useState } from 'react';

interface SwipePagerProps {
  activeIndex: number;
  onChangeIndex: (index: number) => void;
  children: React.ReactNode[];
  disabled?: boolean;
}

/**
 * 60fps axis-locked horizontal swipe pager.
 * Locks to horizontal only when |dx| > |dy| beyond 10px, keeping vertical scrolling native and stutter-free.
 */
export function SwipePager({ activeIndex, onChangeIndex, children, disabled = false }: SwipePagerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const touchState = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    locked: 'none' | 'horizontal' | 'vertical';
  }>({
    startX: 0,
    startY: 0,
    startTime: 0,
    locked: 'none',
  });

  const count = children.length;
  const safeIndex = Math.max(0, Math.min(count - 1, activeIndex));

  useEffect(() => {
    setDragOffset(0);
    setIsDragging(false);
  }, [safeIndex, count]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (disabled || count <= 1 || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchState.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      locked: 'none',
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (disabled || count <= 1 || e.touches.length !== 1) return;
    const st = touchState.current;
    if (st.locked === 'vertical') return;

    const t = e.touches[0];
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;

    if (st.locked === 'none') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        st.locked = 'vertical';
        return;
      }
      st.locked = 'horizontal';
      setIsDragging(true);
    }

    // Rubber-band resistance at edges
    const atStart = safeIndex === 0 && dx > 0;
    const atEnd = safeIndex === count - 1 && dx < 0;
    const dampened = atStart || atEnd ? dx * 0.25 : dx;
    setDragOffset(dampened);
  };

  const handleTouchEnd = () => {
    const st = touchState.current;
    if (st.locked !== 'horizontal') {
      st.locked = 'none';
      return;
    }
    const width = containerRef.current?.clientWidth || window.innerWidth || 360;
    const elapsed = Math.max(1, Date.now() - st.startTime);
    const velocity = Math.abs(dragOffset) / elapsed; // px/ms
    const threshold = width * 0.24;

    let next = safeIndex;
    if (dragOffset < -threshold || (dragOffset < -30 && velocity > 0.38)) {
      next = Math.min(count - 1, safeIndex + 1);
    } else if (dragOffset > threshold || (dragOffset > 30 && velocity > 0.38)) {
      next = Math.max(0, safeIndex - 1);
    }

    st.locked = 'none';
    setIsDragging(false);
    setDragOffset(0);
    if (next !== safeIndex) {
      onChangeIndex(next);
    }
  };

  const trackTransform = `translate3d(calc(${-safeIndex * 100}% + ${dragOffset}px), 0, 0)`;

  return (
    <div
      ref={containerRef}
      className="swipe-pager"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{
        overflow: 'hidden',
        width: '100%',
        touchAction: 'pan-y',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          width: '100%',
          transform: trackTransform,
          transition: isDragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
        }}
      >
        {children.map((child, idx) => {
          const isActive = idx === safeIndex;
          return (
            <div
              key={idx}
              style={{
                flex: '0 0 100%',
                width: '100%',
                minWidth: 0,
                ...(!isActive && !isDragging
                  ? { height: 0, overflow: 'hidden', pointerEvents: 'none' }
                  : {}),
              }}
            >
              {child}
            </div>
          );
        })}
      </div>
    </div>
  );
}
