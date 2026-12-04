import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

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
  title?: string;
  searchable?: boolean;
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
  title,
  searchable,
  compact = false,
  inline = false,
  alignRight = false,
  disabled = false,
  ariaLabel,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState<number>(-1);
  const [isMobileSheet, setIsMobileSheet] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 640 : false
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value) || null;
  const showSearch = searchable ?? options.length > 8;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    const onResize = () => setIsMobileSheet(window.innerWidth <= 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (showSearch) {
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [open, showSearch]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (!isMobileSheet && rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % Math.max(1, filteredOptions.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i <= 0 ? filteredOptions.length - 1 : i - 1));
      } else if (e.key === 'Enter' && highlightIdx >= 0 && filteredOptions[highlightIdx]) {
        e.preventDefault();
        onChange(filteredOptions[highlightIdx].value);
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, isMobileSheet, highlightIdx, filteredOptions, onChange]);

  const renderOptionsList = () => (
    <>
      {showSearch && (
        <div className="dd-search-wrap">
          <Search size={14} className="dd-search-icon" />
          <input
            ref={searchInputRef}
            type="text"
            className="dd-search-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightIdx(0);
            }}
            placeholder="Search…"
          />
          {query && (
            <button
              type="button"
              className="dd-search-clear"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      <div className="dd-options-scroll">
        {filteredOptions.length === 0 ? (
          <div className="dd-empty">No matches found</div>
        ) : (
          filteredOptions.map((opt, idx) => {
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
                <span className="row" style={{ gap: 10, minWidth: 0 }}>
                  {opt.swatch && <span className="dd-swatch" style={{ background: opt.swatch }} />}
                  <span className="dd-option-text">
                    <span>{opt.label}</span>
                    {opt.sublabel && <span className="dd-option-sub">{opt.sublabel}</span>}
                  </span>
                </span>
                {isSelected && <Check size={16} color="var(--safe-emerald)" strokeWidth={2.4} />}
              </button>
            );
          })
        )}
      </div>
    </>
  );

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
        aria-label={ariaLabel || title}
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
        <ChevronDown size={16} className="dd-chevron" />
      </button>

      {open && !isMobileSheet && (
        <div
          role="listbox"
          className={`dd-menu ${alignRight ? 'dd-align-right' : ''}`}
        >
          {renderOptionsList()}
        </div>
      )}

      {open && isMobileSheet && createPortal(
        <div
          className="dd-sheet-backdrop"
          onClick={() => setOpen(false)}
        >
          <div
            role="listbox"
            className="dd-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-sheet-handle" />
            <div className="dd-sheet-header">
              <span className="dd-sheet-title">{title || ariaLabel || 'Select an option'}</span>
              <button
                type="button"
                className="dd-sheet-close"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {renderOptionsList()}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
