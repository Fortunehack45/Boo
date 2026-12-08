import { useEffect, useMemo, useRef, useState } from 'react';
import emojiGroupsRaw from 'unicode-emoji-json/data-by-group.json';
import {
  Clock,
  Flag,
  Hash,
  Heart,
  ImagePlus,
  Lightbulb,
  Loader2,
  PawPrint,
  Plane,
  Plus,
  Search,
  Smile,
  Sparkles,
  Trash2,
  Trophy,
  Utensils,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, getAuthState, type CustomEmoji } from '../api';
import { convertShortVideoToGifEmoji, isVideoUploadFile } from '../utils/videoToGifEmoji';

interface UnicodeEmojiEntry {
  emoji: string;
  name: string;
  slug: string;
}

interface UnicodeEmojiGroup {
  name: string;
  slug?: string;
  emojis: UnicodeEmojiEntry[];
}

const EMOJI_GROUPS = emojiGroupsRaw as UnicodeEmojiGroup[];
const RECENT_KEY = 'boo_recent_emojis_v1';
const CUSTOM_EMOJI_CACHE_KEY = 'boo_custom_emojis_v1';

let cachedEmojis: CustomEmoji[] | null = (() => {
  try {
    const raw = localStorage.getItem(CUSTOM_EMOJI_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
})();
let cachedIsPremium = false;
let emojisLoadedFromServer = false;
const listeners = new Set<(list: CustomEmoji[]) => void>();
const premiumListeners = new Set<(val: boolean) => void>();

export function getCachedCustomEmojis(): CustomEmoji[] {
  return cachedEmojis || [];
}

export function areCustomEmojisLoaded(): boolean {
  return emojisLoadedFromServer || (Array.isArray(cachedEmojis) && cachedEmojis.length > 0);
}

export async function loadCustomEmojis(force = false): Promise<CustomEmoji[]> {
  if (emojisLoadedFromServer && cachedEmojis && !force) return cachedEmojis;
  try {
    const res = await apiRequest<{ emojis: CustomEmoji[]; isPremium?: boolean }>('/api/emojis');
    cachedEmojis = res.emojis || [];
    cachedIsPremium = Boolean(res.isPremium);
    emojisLoadedFromServer = true;
    try {
      localStorage.setItem(CUSTOM_EMOJI_CACHE_KEY, JSON.stringify(cachedEmojis));
    } catch {
      // ignore storage quota errors
    }
    listeners.forEach((fn) => fn(cachedEmojis!));
    premiumListeners.forEach((fn) => fn(cachedIsPremium));
    return cachedEmojis;
  } catch {
    emojisLoadedFromServer = true;
    return cachedEmojis || [];
  }
}

export function subscribeCustomEmojis(fn: (list: CustomEmoji[]) => void): () => void {
  listeners.add(fn);
  if (!cachedEmojis) {
    loadCustomEmojis().catch(() => {});
  } else {
    fn(cachedEmojis);
  }
  return () => {
    listeners.delete(fn);
  };
}

function getRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 24) : [];
  } catch {
    return [];
  }
}

function pushRecentEmoji(token: string) {
  try {
    const next = [token, ...getRecentEmojis().filter((t) => t !== token)].slice(0, 24);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function groupIcon(name: string) {
  switch (name) {
    case 'Smileys & Emotion':
      return <Smile size={16} />;
    case 'People & Body':
      return <Users size={16} />;
    case 'Animals & Nature':
      return <PawPrint size={16} />;
    case 'Food & Drink':
      return <Utensils size={16} />;
    case 'Travel & Places':
      return <Plane size={16} />;
    case 'Activities':
      return <Trophy size={16} />;
    case 'Objects':
      return <Lightbulb size={16} />;
    case 'Symbols':
      return <Hash size={16} />;
    case 'Flags':
      return <Flag size={16} />;
    default:
      return <Heart size={16} />;
  }
}

export function EmojiPickerModal({
  open,
  currentUserId,
  onClose,
  onSelect,
  onToast,
  zIndex = 95,
}: {
  open: boolean;
  currentUserId?: string;
  onClose: () => void;
  onSelect: (token: string) => void;
  onToast?: (msg: string, isError?: boolean) => void;
  zIndex?: number;
}) {
  const [activeCategory, setActiveCategory] = useState<string>('custom');
  const [query, setQuery] = useState('');
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(() => getCachedCustomEmojis());
  const [isPremium, setIsPremium] = useState<boolean>(() => cachedIsPremium);
  const [recentTokens, setRecentTokens] = useState<string[]>(() => getRecentEmojis());
  const [creating, setCreating] = useState(false);
  const [shortcode, setShortcode] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [isAnimated, setIsAnimated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [convertingVideo, setConvertingVideo] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const onPremium = (val: boolean) => setIsPremium(val);
    premiumListeners.add(onPremium);
    return () => {
      premiumListeners.delete(onPremium);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setRecentTokens(getRecentEmojis());
    loadCustomEmojis(true).then((list) => {
      setCustomEmojis(list);
      setIsPremium(cachedIsPremium);
    });
  }, [open]);

  const trimmedQuery = query.trim().toLowerCase();
  const ownerId = currentUserId || getAuthState()?.activeUserId || '';

  const myCustomEmojis = useMemo(() => {
    if (!isPremium || !ownerId) return [];
    return customEmojis.filter((em) => em.creator_id === ownerId);
  }, [customEmojis, isPremium, ownerId]);

  const filteredCustom = useMemo(() => {
    if (!trimmedQuery) return myCustomEmojis;
    return myCustomEmojis.filter((em) => em.shortcode.toLowerCase().includes(trimmedQuery));
  }, [myCustomEmojis, trimmedQuery]);

  const filteredGroups = useMemo(() => {
    if (!trimmedQuery) return EMOJI_GROUPS;
    return EMOJI_GROUPS.map((g) => ({
      ...g,
      emojis: g.emojis.filter(
        (e) => e.name.toLowerCase().includes(trimmedQuery) || e.slug.toLowerCase().includes(trimmedQuery)
      ),
    })).filter((g) => g.emojis.length > 0);
  }, [trimmedQuery]);

  if (!open) return null;

  const handleSelectToken = (token: string) => {
    pushRecentEmoji(token);
    setRecentTokens(getRecentEmojis());
    onSelect(token);
  };

  const scrollToCategory = (key: string) => {
    setActiveCategory(key);
    const el = sectionRefs.current[key];
    if (el && scrollContainerRef.current) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isVideoUploadFile(file)) {
      setConvertingVideo(true);
      try {
        const gifDataUrl = await convertShortVideoToGifEmoji(file);
        setPreviewUrl(gifDataUrl);
        setIsAnimated(true);
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : 'Unable to convert video to GIF emoji.', true);
      } finally {
        setConvertingVideo(false);
      }
      return;
    }
    if (!file.type.startsWith('image/')) {
      onToast?.('Choose a PNG, WebP, GIF, or short video.', true);
      return;
    }
    if (file.size > 600 * 1024) {
      onToast?.('Custom emoji must be under 600 KB.', true);
      return;
    }
    const animated = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
    setIsAnimated(animated);
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleCreate = async () => {
    const clean = shortcode.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (clean.length < 2 || clean.length > 24) {
      onToast?.('Shortcode must be 2–24 letters, numbers, or underscores.', true);
      return;
    }
    if (!previewUrl) {
      onToast?.('Select an image or GIF first.', true);
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ emoji: CustomEmoji }>('/api/emojis', {
        method: 'POST',
        body: { shortcode: clean, imageUrl: previewUrl, isAnimated },
      });
      const updated = [res.emoji, ...customEmojis];
      cachedEmojis = updated;
      setCustomEmojis(updated);
      listeners.forEach((fn) => fn(updated));
      setCreating(false);
      setShortcode('');
      setPreviewUrl('');
      setIsAnimated(false);
      onToast?.(`Added :${res.emoji.shortcode}:`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to save custom emoji.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, shortcodeToRemove?: string) => {
    try {
      await apiRequest(`/api/emojis/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const updated = (customEmojis || []).filter((e) => e && e.id !== id);
      cachedEmojis = updated;
      setCustomEmojis(updated);
      if (shortcodeToRemove) {
        try {
          const nextRecent = getRecentEmojis().filter((t) => t !== `:${shortcodeToRemove}:`);
          localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent));
          setRecentTokens(nextRecent);
        } catch {
          // ignore storage errors
        }
      }
      listeners.forEach((fn) => {
        try {
          fn(updated);
        } catch {
          // ignore stale listener
        }
      });
      onToast?.('Custom emoji removed.');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Could not delete emoji.', true);
    }
  };

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex, alignItems: 'flex-end', background: 'rgba(0,0,0,0.52)' }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          height: '72dvh',
          maxHeight: 560,
          background: 'var(--bg-canvas)',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          borderTop: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingBottom: 'var(--safe-bottom, 0px)',
        }}
      >
        {/* Minimal Search & Close Header */}
        <div
          style={{
            padding: '12px 14px 10px',
            borderBottom: '1px solid var(--border-hairline)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: 'var(--bg-subtle)',
              borderRadius: 10,
              padding: '0 10px',
              height: 36,
            }}
          >
            <Search size={15} className="muted" style={{ flexShrink: 0 }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search emojis…"
              style={{
                flex: 1,
                minWidth: 0,
                width: '100%',
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-primary)',
                fontSize: 14,
                outline: 'none',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                style={{ border: 'none', background: 'transparent', padding: 2, color: 'var(--ink-muted)', cursor: 'pointer', flexShrink: 0 }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {isPremium && (
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              title="Create custom emoji"
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 10,
                border: '1px solid var(--border-hairline)',
                background: creating ? 'var(--safe-emerald)' : 'var(--bg-subtle)',
                color: creating ? '#fff' : 'var(--ink-primary)',
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                flexShrink: 0,
                whiteSpace: 'nowrap',
              }}
            >
              <Plus size={14} />
              Custom
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emoji picker"
            style={{
              width: 34,
              height: 36,
              borderRadius: 10,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink-muted)',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Custom Emoji Upload Drawer */}
        {isPremium && creating && (
          <div
            style={{
              padding: '12px 14px',
              borderBottom: '1px solid var(--border-hairline)',
              background: 'var(--bg-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 12,
                  border: '1px dashed var(--border-hairline)',
                  background: 'var(--bg-canvas)',
                  display: 'grid',
                  placeItems: 'center',
                  overflow: 'hidden',
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                {convertingVideo ? (
                  <Loader2 size={18} className="spin muted" />
                ) : previewUrl ? (
                  <img src={previewUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                ) : (
                  <ImagePlus size={18} className="muted" />
                )}
              </button>
              <input
                type="text"
                value={shortcode}
                onChange={(e) => setShortcode(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                placeholder="shortcode (e.g. boo_fire)"
                maxLength={24}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 38,
                  borderRadius: 10,
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--bg-canvas)',
                  color: 'var(--ink-primary)',
                  padding: '0 10px',
                  fontSize: 13.5,
                  outline: 'none',
                }}
              />
              <button
                type="button"
                disabled={saving || convertingVideo}
                onClick={() => void handleCreate()}
                className="btn btn-primary btn-sm"
                style={{ height: 38, borderRadius: 10, padding: '0 14px', fontWeight: 600, flexShrink: 0 }}
              >
                {convertingVideo ? 'Converting…' : saving ? 'Saving…' : 'Save'}
              </button>
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              Upload PNG, WebP, GIF, or a short video (auto-converted to a looping GIF emoji).
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/webp,image/gif,image/jpeg,video/*" style={{ display: 'none' }} onChange={(e) => void handleFile(e)} />
          </div>
        )}

        {/* Keyboard Category Icon Bar */}
        {!trimmedQuery && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 10px',
              borderBottom: '1px solid var(--border-hairline)',
              overflowX: 'auto',
              scrollbarWidth: 'none',
              gap: 2,
              flexShrink: 0,
            }}
          >
            {recentTokens.length > 0 && (
              <button
                type="button"
                title="Recently Used"
                onClick={() => scrollToCategory('recent')}
                style={{
                  width: 32,
                  height: 30,
                  borderRadius: 8,
                  border: 'none',
                  background: activeCategory === 'recent' ? 'var(--bg-subtle)' : 'transparent',
                  color: activeCategory === 'recent' ? 'var(--safe-emerald)' : 'var(--ink-muted)',
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Clock size={16} />
              </button>
            )}
            <button
              type="button"
              title="Custom Emojis"
              onClick={() => scrollToCategory('custom')}
              style={{
                width: 32,
                height: 30,
                borderRadius: 8,
                border: 'none',
                background: activeCategory === 'custom' ? 'var(--bg-subtle)' : 'transparent',
                color: activeCategory === 'custom' ? 'var(--safe-emerald)' : 'var(--ink-muted)',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Sparkles size={16} />
            </button>
            {EMOJI_GROUPS.map((g) => (
              <button
                key={g.name}
                type="button"
                title={g.name}
                onClick={() => scrollToCategory(g.name)}
                style={{
                  width: 32,
                  height: 30,
                  borderRadius: 8,
                  border: 'none',
                  background: activeCategory === g.name ? 'var(--bg-subtle)' : 'transparent',
                  color: activeCategory === g.name ? 'var(--safe-emerald)' : 'var(--ink-muted)',
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {groupIcon(g.name)}
              </button>
            ))}
          </div>
        )}

        {/* Scrollable Emoji Sections */}
        <div
          ref={scrollContainerRef}
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px 12px 18px',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {/* Recent */}
          {!trimmedQuery && recentTokens.length > 0 && (
            <div ref={(el) => { sectionRefs.current['recent'] = el; }} style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                Frequently Used
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 4 }}>
                {recentTokens.map((tok, i) => {
                  if (typeof tok !== 'string') return null;
                  const isCustomToken = tok.startsWith(':') && tok.endsWith(':');
                  const custom = isCustomToken
                    ? myCustomEmojis.find((c) => c && `:${c.shortcode}:` === tok)
                    : null;
                  if (isCustomToken && !custom) return null;
                  return (
                    <button
                      key={`${tok}-${i}`}
                      type="button"
                      onClick={() => handleSelectToken(tok)}
                      style={{
                        height: 40,
                        borderRadius: 8,
                        border: 'none',
                        background: 'transparent',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 22,
                        cursor: 'pointer',
                      }}
                    >
                      {custom ? (
                        <img
                          src={custom.image_url}
                          alt=""
                          draggable={false}
                          style={{
                            width: 26,
                            height: 26,
                            objectFit: 'contain',
                            userSelect: 'none',
                            WebkitUserSelect: 'none',
                            WebkitTouchCallout: 'none',
                            pointerEvents: 'none',
                          }}
                        />
                      ) : (
                        tok
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Custom Emojis */}
          {(filteredCustom.length > 0 || !trimmedQuery) && (
            <div ref={(el) => { sectionRefs.current['custom'] = el; }} style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                Boo Custom Emojis ({filteredCustom.length})
              </div>
              {!isPremium ? (
                <div className="muted" style={{ fontSize: 12.5, padding: '8px 2px' }}>
                  Custom emojis are exclusive to Verified (Premium) accounts.
                </div>
              ) : filteredCustom.length === 0 ? (
                <div className="muted" style={{ fontSize: 12.5, padding: '8px 2px' }}>
                  No custom emojis yet. Tap + Custom above to upload a PNG or animated GIF.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 6 }}>
                  {filteredCustom.map((em) => (
                    <div key={em.id} style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={() => handleSelectToken(`:${em.shortcode}:`)}
                        style={{
                          width: '100%',
                          height: 44,
                          borderRadius: 10,
                          border: 'none',
                          background: 'var(--bg-subtle)',
                          display: 'grid',
                          placeItems: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <img
                          src={em.image_url}
                          alt=""
                          draggable={false}
                          style={{
                            width: 28,
                            height: 28,
                            objectFit: 'contain',
                            userSelect: 'none',
                            WebkitUserSelect: 'none',
                            WebkitTouchCallout: 'none',
                            pointerEvents: 'none',
                          }}
                        />
                      </button>
                      {currentUserId && em.creator_id === currentUserId && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(em.id, em.shortcode);
                          }}
                          aria-label={`Delete ${em.shortcode}`}
                          style={{
                            position: 'absolute',
                            top: -4,
                            right: -4,
                            width: 18,
                            height: 18,
                            borderRadius: '50%',
                            border: 'none',
                            background: 'var(--bg-canvas)',
                            color: '#D92D20',
                            display: 'grid',
                            placeItems: 'center',
                            cursor: 'pointer',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                          }}
                        >
                          <Trash2 size={10} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Complete Standard Unicode Emoji Groups */}
          {filteredGroups.map((group) => (
            <div
              key={group.name}
              ref={(el) => {
                sectionRefs.current[group.name] = el;
              }}
              style={{ marginBottom: 14 }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--ink-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: 6,
                  position: 'sticky',
                  top: 0,
                  background: 'var(--bg-canvas)',
                  padding: '4px 0',
                  zIndex: 1,
                }}
              >
                {group.name}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 2 }}>
                {group.emojis.map((entry) => (
                  <button
                    key={entry.slug}
                    type="button"
                    title={entry.name}
                    onClick={() => handleSelectToken(entry.emoji)}
                    style={{
                      height: 38,
                      borderRadius: 8,
                      border: 'none',
                      background: 'transparent',
                      fontSize: 22,
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    {entry.emoji}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
