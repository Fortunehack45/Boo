import { useEffect, useMemo, useState } from 'react';
import { type CustomEmoji } from '../api';
import { areCustomEmojisLoaded, getCachedCustomEmojis, subscribeCustomEmojis } from './EmojiPickerModal';
import { isInternalBooUrl, normalizeExternalUrl, openExternalLink } from '../utils/externalLinks';

interface RichPostTextProps {
  text: string;
  sourcePost?: unknown;
  onOpenProfile?: (username: string) => void;
  onClickHashtag?: (hashtag: string) => void;
  onClickCashtag?: (symbol: string) => void;
  disableLinks?: boolean;
  emojiSize?: number;
}

const TOKEN_REGEX = /(https?:\/\/[^\s<>"{}|\\^`[\]]+|@[a-zA-Z0-9_]{3,24}|#[a-zA-Z0-9_]{2,32}|\$[a-zA-Z]{1,10}\b|:[a-zA-Z0-9_]{2,24}:)/g;

export function RichPostText({
  text,
  sourcePost,
  onOpenProfile,
  onClickHashtag,
  onClickCashtag,
  disableLinks = false,
  emojiSize,
}: RichPostTextProps) {
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(() => getCachedCustomEmojis());

  useEffect(() => {
    return subscribeCustomEmojis(setCustomEmojis);
  }, []);

  const emojiMap = useMemo(() => {
    const m = new Map<string, CustomEmoji>();
    for (const e of customEmojis) {
      if (e && e.shortcode) m.set(e.shortcode.toLowerCase(), e);
    }
    return m;
  }, [customEmojis]);

  if (!text) return null;
  const parts = text.split(TOKEN_REGEX);

  return (
    <>
      {parts.map((part, idx) => {
        if (/^https?:\/\//i.test(part)) {
          const clean = part.replace(/[),.!?;:'"]+$/, '');
          const trailing = part.slice(clean.length);
          const normalized = normalizeExternalUrl(clean);
          if (disableLinks || !normalized) {
            return <span key={idx}>{part}</span>;
          }
          const displayLabel = clean.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
          return (
            <span key={idx}>
              <a
                href={normalized}
                target="_blank"
                rel="noopener noreferrer"
                className="link-inline"
                style={{ color: 'var(--safe-emerald)', fontWeight: 500, wordBreak: 'break-all' }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isInternalBooUrl(normalized)) {
                    try {
                      const u = new URL(normalized);
                      if (/^\/(p|u|c|g)\//i.test(u.pathname)) {
                        e.preventDefault();
                        window.dispatchEvent(new CustomEvent('boo:internal-link', { detail: { pathname: u.pathname, search: u.search } }));
                        return;
                      }
                    } catch {
                      // fall through
                    }
                  }
                  e.preventDefault();
                  void openExternalLink(normalized, { post: sourcePost });
                }}
              >
                {displayLabel.length > 44 ? `${displayLabel.slice(0, 41)}…` : displayLabel}
              </a>
              {trailing}
            </span>
          );
        }
        if (part.startsWith('@') && part.length >= 4) {
          if (disableLinks || !onOpenProfile) {
            return <span key={idx}>{part}</span>;
          }
          const username = part.slice(1).toLowerCase();
          return (
            <button
              key={idx}
              type="button"
              className="link-inline"
              style={{ color: 'var(--safe-emerald)', fontWeight: 500 }}
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile(username);
              }}
            >
              {part}
            </button>
          );
        }
        if (part.startsWith('#') && part.length >= 3) {
          if (disableLinks || !onClickHashtag) {
            return <span key={idx}>{part}</span>;
          }
          const tag = part.slice(1).toLowerCase();
          return (
            <button
              key={idx}
              type="button"
              className="link-inline"
              style={{ color: 'var(--safe-emerald)', fontWeight: 600 }}
              onClick={(e) => {
                e.stopPropagation();
                onClickHashtag(tag);
              }}
            >
              {part}
            </button>
          );
        }
        if (part.startsWith('$') && part.length >= 2 && /^\$[a-zA-Z]{1,10}$/.test(part)) {
          if (disableLinks) {
            return <span key={idx}>{part}</span>;
          }
          const symbol = part.slice(1).toUpperCase();
          return (
            <button
              key={idx}
              type="button"
              className="link-inline"
              style={{
                color: '#10B981',
                fontWeight: 700,
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (onClickCashtag) {
                  onClickCashtag(symbol);
                } else {
                  window.dispatchEvent(new CustomEvent('boo:open-cashtag', { detail: { symbol } }));
                }
              }}
            >
              {part.toUpperCase()}
            </button>
          );
        }
        if (part.startsWith(':') && part.endsWith(':') && part.length >= 4) {
          const code = part.slice(1, -1).toLowerCase();
          const em = emojiMap.get(code);
          const sz = emojiSize || 18;
          if (em) {
            return (
              <img
                key={idx}
                src={em.image_url}
                alt=""
                draggable={false}
                className="inline-custom-emoji"
                style={
                  emojiSize
                    ? {
                        width: emojiSize,
                        height: emojiSize,
                        verticalAlign: -Math.max(2, Math.round(emojiSize * 0.2)),
                      }
                    : undefined
                }
              />
            );
          }
          if (/^[a-z0-9_+-]{2,32}$/.test(code)) {
            if (!areCustomEmojisLoaded()) {
              return (
                <span
                  key={idx}
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    width: sz,
                    height: sz,
                    verticalAlign: -Math.max(2, Math.round(sz * 0.2)),
                  }}
                />
              );
            }
            return null;
          }
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

export function RichDisplayName({
  name,
  emojiSize = 15,
}: {
  name?: string | null;
  emojiSize?: number;
}) {
  const text = String(name || '');
  if (!text) return null;
  if (!text.includes(':')) return <>{text}</>;
  return <RichPostText text={text} emojiSize={emojiSize} />;
}
