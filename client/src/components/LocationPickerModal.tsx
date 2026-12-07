import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../api';

interface LocationPickerModalProps {
  open: boolean;
  initialValue: string;
  onCancel: () => void;
  onDone: (location: string) => void;
}

const INSTANT_WORLD_LOCATIONS = [
  'New York, USA',
  'Sydney, New South Wales',
  'New Orleans, LA',
  'New Jersey, USA',
  'New York, NY',
  'Auckland, New Zealand',
  'Newark, NJ',
  'New Hampshire, USA',
  'New Haven, CT',
  'Newark, DE',
  'New Brunswick, NJ',
  'Newcastle Upon Tyne, England',
  'Newton, MA',
  'Newport News, VA',
  'New Mexico, USA',
  'New Delhi, India',
  'London, England',
  'Los Angeles, CA',
  'San Francisco, CA',
  'Chicago, IL',
  'Miami, FL',
  'Atlanta, GA',
  'Houston, TX',
  'Austin, TX',
  'Seattle, WA',
  'Boston, MA',
  'Washington, DC',
  'Toronto, Canada',
  'Vancouver, Canada',
  'Paris, France',
  'Berlin, Germany',
  'Amsterdam, Netherlands',
  'Madrid, Spain',
  'Barcelona, Spain',
  'Rome, Italy',
  'Dublin, Ireland',
  'Tokyo, Japan',
  'Seoul, South Korea',
  'Singapore',
  'Hong Kong',
  'Dubai, UAE',
  'Riyadh, Saudi Arabia',
  'Istanbul, Turkey',
  'Lagos, Nigeria',
  'Abuja, Nigeria',
  'Accra, Ghana',
  'Nairobi, Kenya',
  'Cape Town, South Africa',
  'Johannesburg, South Africa',
  'Cairo, Egypt',
  'Mumbai, India',
  'Bengaluru, India',
  'Melbourne, Australia',
  'São Paulo, Brazil',
  'Mexico City, Mexico',
  'Earth',
  'Worldwide',
];

export function LocationPickerModal({
  open,
  initialValue,
  onCancel,
  onDone,
}: LocationPickerModalProps) {
  const [query, setQuery] = useState(initialValue);
  const [remoteResults, setRemoteResults] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(initialValue);
    setRemoteResults([]);
    const t = setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [open, initialValue]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{ locations: string[] }>(
          `/api/locations/search?q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setRemoteResults(Array.isArray(res.locations) ? res.locations : []);
        }
      } catch {
        if (!cancelled) setRemoteResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const local = q
      ? INSTANT_WORLD_LOCATIONS.filter((loc) => loc.toLowerCase().includes(q))
      : INSTANT_WORLD_LOCATIONS.slice(0, 16);
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const item of [...local, ...remoteResults]) {
      const key = item.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item.trim());
    }
    return merged.slice(0, 20);
  }, [query, remoteResults]);

  if (!open) return null;

  const trimmedQuery = query.trim();
  const hasExactMatch = suggestions.some((s) => s.toLowerCase() === trimmedQuery.toLowerCase());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit location"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        background: 'var(--bg-canvas)',
        display: 'flex',
        flexDirection: 'column',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Top Bar: Cancel | Location | Done */}
      <div
        style={{
          height: 54,
          padding: '0 16px',
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={onCancel}
          style={{
            justifySelf: 'start',
            background: 'none',
            border: 'none',
            color: 'var(--ink-primary)',
            fontSize: 16,
            fontWeight: 600,
            padding: '8px 4px',
            cursor: 'pointer',
          }}
        >
          Cancel
        </button>
        <span
          style={{
            fontSize: 17,
            fontWeight: 700,
            color: 'var(--ink-primary)',
            letterSpacing: '-0.015em',
          }}
        >
          Location
        </span>
        <button
          type="button"
          onClick={() => onDone(trimmedQuery)}
          style={{
            justifySelf: 'end',
            background: 'none',
            border: 'none',
            color: 'var(--safe-emerald)',
            fontSize: 16,
            fontWeight: 700,
            padding: '8px 4px',
            cursor: 'pointer',
          }}
        >
          Done
        </button>
      </div>

      {/* Boo-themed Search / Custom Location Input */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '8px 16px 12px',
          borderBottom: '1px solid var(--border-hairline)',
          flexShrink: 0,
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={query}
          maxLength={80}
          placeholder="Search city or type anything (e.g. Earth)"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onDone(trimmedQuery);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
          style={{
            flex: 1,
            background: 'transparent',
            border: 'none',
            outline: 'none',
            fontSize: 17,
            fontWeight: 600,
            color: 'var(--safe-emerald)',
            caretColor: 'var(--safe-emerald)',
            padding: '4px 0',
          }}
        />
        {query.length > 0 && (
          <button
            type="button"
            aria-label="Clear location"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              border: 'none',
              background: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={13} strokeWidth={2.5} />
          </button>
        )}
      </div>

      {/* Matching Worldwide Locations List */}
      <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {trimmedQuery && !hasExactMatch && (
          <button
            type="button"
            onClick={() => onDone(trimmedQuery)}
            style={{
              width: '100%',
              textAlign: 'left',
              background: 'none',
              border: 'none',
              borderBottom: '1px solid var(--border-hairline)',
              padding: '15px 16px',
              fontSize: 16,
              fontWeight: 600,
              color: 'var(--safe-emerald)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>Use &ldquo;{trimmedQuery}&rdquo;</span>
            <span style={{ fontSize: 12.5, fontWeight: 500, opacity: 0.8 }}>Custom</span>
          </button>
        )}

        {suggestions.map((loc) => (
          <button
            key={loc}
            type="button"
            onClick={() => onDone(loc)}
            style={{
              width: '100%',
              textAlign: 'left',
              background: 'none',
              border: 'none',
              padding: '15px 16px',
              fontSize: 16.5,
              fontWeight: 600,
              color: 'var(--ink-primary)',
              cursor: 'pointer',
              display: 'block',
            }}
          >
            {loc}
          </button>
        ))}

        {loading && suggestions.length === 0 && (
          <div style={{ padding: '18px 16px', fontSize: 14, color: 'var(--ink-secondary)' }}>
            Searching worldwide locations…
          </div>
        )}
      </div>
    </div>
  );
}
