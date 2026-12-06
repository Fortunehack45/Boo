import { useEffect, useRef, useState } from 'react';
import { Plus, Smile, Sparkles, Trash2, X } from 'lucide-react';
import { apiRequest, type CustomEmoji } from '../api';

const STANDARD_EMOJIS = [
  '😀', '😂', '🥹', '😍', '🤩', '😎', '🥳', '😭', '😤', '🤯',
  '🔥', '💯', '✨', '💚', '❤️', '👏', '🙌', '🤝', '🫡', '🙏',
  '👀', '💀', '🌚', '🤡', '🎉', '🚀', '⚡', '💎', '👑', '🫶',
  '✅', '❌', '⚠️', '💬', '📸', '🎬', '🎵', '🇳🇬', '🌍', '☕',
];

let cachedEmojis: CustomEmoji[] | null = null;
const listeners = new Set<(list: CustomEmoji[]) => void>();

export function getCachedCustomEmojis(): CustomEmoji[] {
  return cachedEmojis || [];
}

export async function loadCustomEmojis(force = false): Promise<CustomEmoji[]> {
  if (cachedEmojis && !force) return cachedEmojis;
  try {
    const res = await apiRequest<{ emojis: CustomEmoji[] }>('/api/emojis');
    cachedEmojis = res.emojis || [];
    listeners.forEach((fn) => fn(cachedEmojis!));
    return cachedEmojis;
  } catch {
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

export function EmojiPickerModal({
  open,
  currentUserId,
  onClose,
  onSelect,
  onToast,
}: {
  open: boolean;
  currentUserId?: string;
  onClose: () => void;
  onSelect: (token: string) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}) {
  const [tab, setTab] = useState<'standard' | 'custom'>('custom');
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(() => getCachedCustomEmojis());
  const [creating, setCreating] = useState(false);
  const [shortcode, setShortcode] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [isAnimated, setIsAnimated] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    loadCustomEmojis(true).then(setCustomEmojis);
  }, [open]);

  if (!open) return null;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast?.('Choose a PNG, WebP, or animated GIF.', true);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = shortcode.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (clean.length < 2 || !previewUrl || saving) {
      onToast?.('Enter a name (2+ letters/numbers) and pick an image/GIF.', true);
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/emojis', {
        method: 'POST',
        body: { shortcode: clean, imageUrl: previewUrl, isAnimated },
      });
      const fresh = await loadCustomEmojis(true);
      setCustomEmojis(fresh);
      setShortcode('');
      setPreviewUrl('');
      setIsAnimated(false);
      setCreating(false);
      onToast?.(`Created :${clean}: emoji!`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to create emoji.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await apiRequest(`/api/emojis/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const fresh = await loadCustomEmojis(true);
      setCustomEmojis(fresh);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to delete emoji.', true);
    }
  };

  return (
    <div
      className="drawer-backdrop"
      style={{ zIndex: 180, alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Emoji picker"
        className="sheet-slide-up"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '72dvh',
          background: 'var(--bg-canvas)',
          borderTop: '1px solid var(--border-hairline)',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingBottom: 'var(--safe-bottom, 0px)',
        }}
      >
        <div className="row-between" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'custom' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ borderRadius: 999, height: 30, fontSize: 12.5 }}
              onClick={() => setTab('custom')}
            >
              <Sparkles size={13} /> Custom & Live
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'standard' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ borderRadius: 999, height: 30, fontSize: 12.5 }}
              onClick={() => setTab('standard')}
            >
              <Smile size={13} /> Standard
            </button>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {tab === 'custom' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ borderRadius: 999, height: 30, fontSize: 12 }}
                onClick={() => setCreating((v) => !v)}
              >
                <Plus size={13} /> {creating ? 'Cancel' : 'Create'}
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          {tab === 'custom' ? (
            <>
              {creating && (
                <form
                  onSubmit={handleCreate}
                  style={{
                    marginBottom: 14,
                    padding: 12,
                    borderRadius: 12,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Create Custom / Live Emoji</strong>
                  <div className="row" style={{ gap: 10 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ width: 48, height: 48, padding: 0, borderRadius: 10, overflow: 'hidden', flexShrink: 0 }}
                      onClick={() => fileRef.current?.click()}
                    >
                      {previewUrl ? (
                        <img src={previewUrl} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      ) : (
                        <Plus size={18} />
                      )}
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={handleFile}
                    />
                    <input
                      type="text"
                      className="input"
                      placeholder="name (e.g. boo_fire)"
                      maxLength={24}
                      value={shortcode}
                      onChange={(e) => setShortcode(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                      style={{ flex: 1, height: 40, borderRadius: 10, fontSize: 13.5 }}
                    />
                  </div>
                  <div className="row-between">
                    <span className="muted" style={{ fontSize: 11.5 }}>
                      {isAnimated ? 'Live animated GIF detected' : 'PNG, WebP, or GIF (max 600 KB)'}
                    </span>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={saving} style={{ borderRadius: 999 }}>
                      {saving ? 'Saving…' : 'Save Emoji'}
                    </button>
                  </div>
                </form>
              )}

              {customEmojis.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: 28, fontSize: 13 }}>
                  No custom emojis yet. Tap <strong>Create</strong> to upload a static or live GIF emoji!
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))',
                    gap: 8,
                  }}
                >
                  {customEmojis.map((em) => (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => {
                        onSelect(`:${em.shortcode}:`);
                        onClose();
                      }}
                      style={{
                        position: 'relative',
                        padding: '10px 6px 8px',
                        borderRadius: 12,
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--bg-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 5,
                        cursor: 'pointer',
                      }}
                    >
                      <img
                        src={em.image_url}
                        alt={`:${em.shortcode}:`}
                        style={{ width: 32, height: 32, objectFit: 'contain' }}
                      />
                      <span
                        className="muted"
                        style={{
                          fontSize: 10.5,
                          maxWidth: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        :{em.shortcode}:
                      </span>
                      {em.is_animated && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 4,
                            left: 4,
                            fontSize: 8.5,
                            fontWeight: 700,
                            padding: '1px 4px',
                            borderRadius: 4,
                            background: 'rgba(16, 185, 129, 0.18)',
                            color: '#10B981',
                          }}
                        >
                          LIVE
                        </span>
                      )}
                      {currentUserId && em.creator_id === currentUserId && (
                        <span
                          role="button"
                          aria-label="Delete emoji"
                          onClick={(ev) => handleDelete(em.id, ev)}
                          style={{
                            position: 'absolute',
                            top: 4,
                            right: 4,
                            color: 'var(--ink-muted)',
                            padding: 2,
                          }}
                        >
                          <Trash2 size={11} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(8, 1fr)',
                gap: 6,
              }}
            >
              {STANDARD_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    onSelect(em);
                    onClose();
                  }}
                  style={{
                    height: 42,
                    borderRadius: 10,
                    border: 'none',
                    background: 'transparent',
                    fontSize: 22,
                    cursor: 'pointer',
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
