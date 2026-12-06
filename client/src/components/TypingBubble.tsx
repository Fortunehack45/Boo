import React from 'react';
import { Avatar } from './Avatar';

interface TypingBubbleProps {
  label?: string;
  avatarName?: string;
  avatarUrl?: string;
  avatarShape?: 'circle' | 'square';
}

export const TypingBubble: React.FC<TypingBubbleProps> = ({ label, avatarName, avatarUrl, avatarShape }) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', marginTop: 2 }}>
      {label && (
        <div className="muted" style={{ fontSize: 11, marginBottom: 3, marginLeft: avatarName ? 34 : 4 }}>
          {label}
        </div>
      )}
      <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
        {avatarName && <Avatar name={avatarName} avatarUrl={avatarUrl || undefined} shape={avatarShape} size={26} />}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '10px 14px',
            borderRadius: 16,
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
          aria-label={label || 'Typing'}
        >
          <span className="typing-dot" style={{ animationDelay: '0s' }} />
          <span className="typing-dot" style={{ animationDelay: '0.16s' }} />
          <span className="typing-dot" style={{ animationDelay: '0.32s' }} />
        </div>
      </div>
    </div>
  );
};
