import { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

interface HoldSosButtonProps {
  onTrigger: () => void;
  disabled?: boolean;
}

const HOLD_DURATION_MS = 1400;

export function HoldSosButton({ onTrigger, disabled }: HoldSosButtonProps) {
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const firedRef = useRef<boolean>(false);

  const cancelHold = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setProgress(0);
  };

  const startHold = () => {
    if (disabled) return;
    firedRef.current = false;
    startRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startRef.current;
      const pct = Math.min(1, elapsed / HOLD_DURATION_MS);
      setProgress(pct);
      if (pct >= 1 && !firedRef.current) {
        firedRef.current = true;
        cancelHold();
        onTrigger();
      }
    }, 40);
  };

  useEffect(() => {
    return () => cancelHold();
  }, []);

  return (
    <div className="sos-hold-wrap">
      <div className="sos-hold-fill" style={{ transform: `scaleX(${progress})` }} />
      <button
        id="btn-hold-sos"
        type="button"
        className="sos-hold-btn"
        disabled={disabled}
        onMouseDown={startHold}
        onMouseUp={cancelHold}
        onMouseLeave={cancelHold}
        onTouchStart={(e) => {
          e.preventDefault();
          startHold();
        }}
        onTouchEnd={cancelHold}
        onTouchCancel={cancelHold}
      >
        <div>
          <div className="sos-hold-title">
            {progress > 0 ? 'Keep holding to dispatch SOS…' : 'Hold 1.5s for Emergency SOS'}
          </div>
          <div className="sos-hold-sub">
            Alerts all trusted contacts via SMS & WhatsApp with live GPS
          </div>
        </div>
        <ShieldAlert size={28} strokeWidth={2.2} />
      </button>
    </div>
  );
}
