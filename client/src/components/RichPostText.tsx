import { useEffect, useMemo, useState } from 'react';
import { type CustomEmoji } from '../api';
import { getCachedCustomEmojis, subscribeCustomEmojis } from './EmojiPickerModal';

interface RichPostTextProps {
  text: string;
  onOpenProfile?: (username: string) => void;
  onClickHashtag?: (hashtag: string) => void;
  onClickCashtag?: (symbol: string) => void;
  disableLinks?: boolean;
  emojiSize?: number;
}

const TOKEN_REGEX = /(@[a-zA-Z0-9_]{3,24}|#[a-zA-Z0-9_]{2,32}|\$[a-zA-Z]{1,10}\b|:[a-zA-Z0-9_]{2,24}:)/g;

export function RichPostText({
  text,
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
          if (em) {
            return (
              <img
                key={idx}
                src={em.image_url}
                alt={part}
                title={part}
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
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}
