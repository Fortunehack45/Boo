interface RichPostTextProps {
  text: string;
  onOpenProfile: (username: string) => void;
  onClickHashtag?: (hashtag: string) => void;
}

const TOKEN_REGEX = /(@[a-zA-Z0-9_]{3,24}|#[a-zA-Z0-9_]{2,32})/g;

export function RichPostText({ text, onOpenProfile, onClickHashtag }: RichPostTextProps) {
  if (!text) return null;
  const parts = text.split(TOKEN_REGEX);

  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('@') && part.length >= 4) {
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
          const tag = part.slice(1).toLowerCase();
          return (
            <button
              key={idx}
              type="button"
              className="link-inline"
              style={{ color: 'var(--safe-emerald)', fontWeight: 600 }}
              onClick={(e) => {
                e.stopPropagation();
                onClickHashtag?.(tag);
              }}
            >
              {part}
            </button>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}
