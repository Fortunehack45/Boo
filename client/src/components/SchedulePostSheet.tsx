import { useMemo, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Repeat, X } from 'lucide-react';
import type { RepeatRule } from '../api';

export interface ScheduleResult {
  scheduledFor: string; // ISO string
  repeatRule: RepeatRule;
}

interface SchedulePostSheetProps {
  initialScheduledFor?: string | null;
  initialRepeatRule?: RepeatRule;
  zIndex?: number;
  onConfirm: (result: ScheduleResult) => void;
  onClear?: () => void;
  onClose: () => void;
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const REPEAT_OPTIONS: { value: RepeatRule; label: string }[] = [
  { value: 'once', label: 'Once' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

export function formatScheduleSummary(iso: string, repeatRule: RepeatRule = 'once'): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const isToday =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const isTomorrow =
    dt.getFullYear() === tomorrow.getFullYear() &&
    dt.getMonth() === tomorrow.getMonth() &&
    dt.getDate() === tomorrow.getDate();

  const timeStr = dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayStr = isToday
    ? `Today at ${timeStr}`
    : isTomorrow
      ? `Tomorrow at ${timeStr}`
      : `${dt.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${timeStr}`;

  if (repeatRule && repeatRule !== 'once') {
    const labelMap: Record<RepeatRule, string> = {
      once: '',
      hourly: 'Repeats hourly',
      daily: 'Repeats daily',
      weekly: 'Repeats weekly',
      monthly: 'Repeats monthly',
      yearly: 'Repeats yearly',
    };
    return `${dayStr} · ${labelMap[repeatRule]}`;
  }
  return dayStr;
}

export function SchedulePostSheet({
  initialScheduledFor,
  initialRepeatRule = 'once',
  zIndex = 1400,
  onConfirm,
  onClear,
  onClose,
}: SchedulePostSheetProps) {
  const defaultDate = useMemo(() => {
    if (initialScheduledFor) {
      const parsed = new Date(initialScheduledFor);
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) return parsed;
    }
    const d = new Date(Date.now() + 60 * 60_000); // default +1 hour
    d.setSeconds(0, 0);
    return d;
  }, [initialScheduledFor]);

  const [step, setStep] = useState<'date' | 'time'>('date');
  const [viewYear, setViewYear] = useState(defaultDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(defaultDate.getMonth());
  const [selectedDate, setSelectedDate] = useState<Date>(
    new Date(defaultDate.getFullYear(), defaultDate.getMonth(), defaultDate.getDate())
  );

  const initHours24 = defaultDate.getHours();
  const [hour12, setHour12] = useState<number>(initHours24 % 12 === 0 ? 12 : initHours24 % 12);
  const [minute, setMinute] = useState<number>(defaultDate.getMinutes());
  const [ampm, setAmpm] = useState<'AM' | 'PM'>(initHours24 >= 12 ? 'PM' : 'AM');
  const [repeatRule, setRepeatRule] = useState<RepeatRule>(initialRepeatRule);
  const [error, setError] = useState<string | null>(null);

  const tzLabel = useMemo(() => {
    try {
      const parts = new Intl.DateTimeFormat(undefined, { timeZoneName: 'long' }).formatToParts(new Date());
      return parts.find((p) => p.type === 'timeZoneName')?.value || Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return 'Local Time';
    }
  }, []);

  const todayStart = useMemo(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  }, []);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDayOfMonth; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const buildScheduledDate = () => {
    let h24 = hour12 % 12;
    if (ampm === 'PM') h24 += 12;
    return new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate(),
      h24,
      minute,
      0,
      0
    );
  };

  const previewDate = buildScheduledDate();
  const previewLabel = `${previewDate.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })} at ${previewDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const stepHour = (delta: number) => {
    setHour12((h) => {
      const next = ((h - 1 + delta + 12) % 12) + 1;
      return next;
    });
    setError(null);
  };

  const stepMinute = (delta: number) => {
    setMinute((m) => (m + delta + 60) % 60);
    setError(null);
  };

  const handleConfirm = () => {
    const dt = buildScheduledDate();
    if (dt.getTime() < Date.now() + 45_000) {
      setError('Pick a time at least 1 minute from now.');
      return;
    }
    onConfirm({ scheduledFor: dt.toISOString(), repeatRule });
  };

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const prevHour = ((hour12 - 2 + 12) % 12) + 1;
  const nextHour = (hour12 % 12) + 1;
  const prevMin = (minute + 59) % 60;
  const nextMin = (minute + 1) % 60;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex,
        background: 'rgba(0, 0, 0, 0.56)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={step === 'date' ? 'Schedule post' : 'Pick a time'}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 460,
          background: 'var(--bg-canvas)',
          color: 'var(--ink-primary)',
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
          border: '1px solid var(--border-hairline)',
          borderBottom: 'none',
          padding: '16px 18px calc(18px + var(--safe-bottom, 0px))',
          boxShadow: '0 -12px 40px rgba(0,0,0,0.28)',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 12,
            borderBottom: '1px solid var(--border-hairline)',
            marginBottom: 14,
          }}
        >
          {step === 'time' ? (
            <button
              type="button"
              aria-label="Back to calendar"
              onClick={() => {
                setError(null);
                setStep('date');
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-primary)',
                cursor: 'pointer',
                padding: 4,
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <ChevronLeft size={20} />
            </button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={18} style={{ color: 'var(--safe-emerald)' }} />
              <span style={{ fontSize: 17, fontWeight: 700 }}>Schedule post</span>
            </div>
          )}

          {step === 'time' && (
            <span style={{ fontSize: 17, fontWeight: 700 }}>Pick a time</span>
          )}

          <button
            type="button"
            aria-label="Close schedule sheet"
            onClick={onClose}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--ink-primary)',
              cursor: 'pointer',
              padding: 4,
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {step === 'date' ? (
          <div>
            {/* Month switcher */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <span style={{ fontSize: 16, fontWeight: 700 }}>
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={goPrevMonth}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                    color: 'var(--ink-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={goNextMonth}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                    color: 'var(--ink-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* Weekday headers */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                textAlign: 'center',
                marginBottom: 8,
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--ink-muted)',
              }}
            >
              {WEEKDAYS.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>

            {/* Day grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                rowGap: 6,
                textAlign: 'center',
                marginBottom: 18,
              }}
            >
              {calendarCells.map((day, idx) => {
                if (day === null) return <div key={`empty-${idx}`} />;
                const cellTs = new Date(viewYear, viewMonth, day).getTime();
                const isPast = cellTs < todayStart;
                const isSelected =
                  selectedDate.getFullYear() === viewYear &&
                  selectedDate.getMonth() === viewMonth &&
                  selectedDate.getDate() === day;

                return (
                  <button
                    key={day}
                    type="button"
                    disabled={isPast}
                    onClick={() => setSelectedDate(new Date(viewYear, viewMonth, day))}
                    style={{
                      width: 38,
                      height: 38,
                      margin: '0 auto',
                      borderRadius: '50%',
                      border: 'none',
                      background: isSelected ? 'var(--ink-primary)' : 'transparent',
                      color: isSelected
                        ? 'var(--bg-canvas)'
                        : isPast
                          ? 'var(--ink-muted)'
                          : 'var(--ink-primary)',
                      opacity: isPast ? 0.35 : 1,
                      fontWeight: isSelected ? 700 : 500,
                      fontSize: 14,
                      cursor: isPast ? 'default' : 'pointer',
                    }}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setStep('time')}
              style={{
                width: '100%',
                height: 46,
                borderRadius: 999,
                border: 'none',
                background: 'var(--ink-primary)',
                color: 'var(--bg-canvas)',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Next
            </button>

            {initialScheduledFor && onClear && (
              <button
                type="button"
                onClick={onClear}
                style={{
                  width: '100%',
                  marginTop: 8,
                  padding: '8px 0',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--sos-crimson)',
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Clear schedule
              </button>
            )}
          </div>
        ) : (
          <div>
            <p
              style={{
                textAlign: 'center',
                fontSize: 14,
                color: 'var(--ink-secondary)',
                margin: '0 0 14px',
                lineHeight: 1.4,
              }}
            >
              Your post will be sent on <strong style={{ color: 'var(--ink-primary)' }}>{previewLabel}</strong>.
            </p>

            {/* Wheel-style Hour : Minute : AM/PM Picker */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr auto 1fr 1fr',
                alignItems: 'center',
                maxWidth: 270,
                margin: '0 auto 12px',
                textAlign: 'center',
                userSelect: 'none',
              }}
            >
              {/* Hours */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <button type="button" onClick={() => stepHour(-1)} style={wheelMutedBtnStyle}>
                  {prevHour}
                </button>
                <div style={wheelActiveRowStyle}>{hour12}</div>
                <button type="button" onClick={() => stepHour(1)} style={wheelMutedBtnStyle}>
                  {nextHour}
                </button>
              </div>

              <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink-primary)', padding: '0 4px' }}>:</div>

              {/* Minutes */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <button type="button" onClick={() => stepMinute(-1)} style={wheelMutedBtnStyle}>
                  {pad2(prevMin)}
                </button>
                <div style={wheelActiveRowStyle}>{pad2(minute)}</div>
                <button type="button" onClick={() => stepMinute(1)} style={wheelMutedBtnStyle}>
                  {pad2(nextMin)}
                </button>
              </div>

              {/* AM / PM */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setAmpm('AM')}
                  style={ampm === 'AM' ? wheelActivePillStyle : wheelMutedBtnStyle}
                >
                  AM
                </button>
                <button
                  type="button"
                  onClick={() => setAmpm('PM')}
                  style={ampm === 'PM' ? wheelActivePillStyle : wheelMutedBtnStyle}
                >
                  PM
                </button>
              </div>
            </div>

            <div style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 14 }}>
              {tzLabel}
            </div>

            {/* Repeat cadence selector */}
            <div
              style={{
                borderTop: '1px solid var(--border-hairline)',
                paddingTop: 12,
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--ink-secondary)',
                  marginBottom: 8,
                }}
              >
                <Repeat size={13} />
                <span>Repeat</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {REPEAT_OPTIONS.map((opt) => {
                  const active = repeatRule === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setRepeatRule(opt.value)}
                      style={{
                        padding: '6px 13px',
                        borderRadius: 999,
                        border: 'none',
                        background: active ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                        color: active ? 'var(--bg-canvas)' : 'var(--ink-primary)',
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--sos-crimson)',
                  textAlign: 'center',
                  marginBottom: 10,
                }}
              >
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleConfirm}
              style={{
                width: '100%',
                height: 46,
                borderRadius: 999,
                border: 'none',
                background: 'var(--ink-primary)',
                color: 'var(--bg-canvas)',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Set schedule
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const wheelMutedBtnStyle: React.CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: 'var(--ink-muted)',
  fontSize: 16,
  fontWeight: 500,
  padding: '6px 14px',
  cursor: 'pointer',
  borderRadius: 8,
};

const wheelActiveRowStyle: React.CSSProperties = {
  fontSize: 21,
  fontWeight: 700,
  color: 'var(--ink-primary)',
  padding: '6px 16px',
  borderTop: '1px solid var(--border-hairline)',
  borderBottom: '1px solid var(--border-hairline)',
  minWidth: 58,
};

const wheelActivePillStyle: React.CSSProperties = {
  border: '1px solid var(--border-strong)',
  background: 'var(--bg-subtle)',
  color: 'var(--ink-primary)',
  fontSize: 15,
  fontWeight: 700,
  padding: '6px 14px',
  borderRadius: 10,
  cursor: 'pointer',
};
