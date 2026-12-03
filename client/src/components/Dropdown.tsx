import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
  sublabel?: string;
  swatch?: string;
}

interface DropdownProps {
  id?: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  compact?: boolean;
  inline?: boolean;
  alignRight?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

export function Dropdown({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  compact = false,
  inline = false,
  alignRight = false,
  disabled = false,
  ariaLabel,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState<number>(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value) || null;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % Math.max(1, options.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i <= 0 ? options.length - 1 : i - 1));
      } else if (e.key === 'Enter' && highlightIdx >= 0 && options[highlightIdx]) {
        e.preventDefault();
        onChange(options[highlightIdx].value);
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, highlightIdx, options, onChange]);

  return (
    <div
      ref={rootRef}
      className={`dd-root ${compact ? 'dd-compact' : ''} ${inline ? 'dd-inline' : ''}`}
    >
      <button
        id={id}
        type="button"
        className="dd-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            const idx = options.findIndex((o) => o.value === value);
            setHighlightIdx(idx >= 0 ? idx : 0);
          }
        }}
      >
        <span className="dd-trigger-label">
          {selected?.swatch && <span className="dd-swatch" style={{ background: selected.swatch }} />}
          <span>{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown size={15} className="dd-chevron" />
      </button>

      {open && (
        <div
          role="listbox"
          className={`dd-menu ${alignRight ? 'dd-align-right' : ''}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value || '__empty__'}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`dd-option ${isSelected ? 'selected' : ''} ${idx === highlightIdx ? 'highlighted' : ''}`}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="row" style={{ gap: 8, minWidth: 0 }}>
                  {opt.swatch && <span className="dd-swatch" style={{ background: opt.swatch }} />}
                  <span className="dd-option-text">
                    <span>{opt.label}</span>
                    {opt.sublabel && <span className="dd-option-sub">{opt.sublabel}</span>}
                  </span>
                </span>
                {isSelected && <Check size={14} color="#0F1115" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
