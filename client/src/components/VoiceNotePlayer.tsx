import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Pause, Play } from 'lucide-react';
import { Avatar } from './Avatar';

interface VoiceNotePlayerProps {
  src: string;
  durationSec?: number | null;
  isMine?: boolean;
  avatarName?: string;
  avatarUrl?: string;
  avatarShape?: 'circle' | 'square';
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

export function VoiceNotePlayer({
  src,
  durationSec,
  isMine = false,
  avatarName,
  avatarUrl,
  avatarShape,
}: VoiceNotePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDur, setTotalDur] = useState(durationSec && durationSec > 0 ? durationSec : 0);

  const bars = useMemo(() => {
    const count = 26;
    let seed = 0;
    for (let i = 0; i < src.length; i++) {
      seed = (seed * 31 + src.charCodeAt(i)) % 997;
    }
    return Array.from({ length: count }, (_, i) => {
      const n = Math.abs(Math.sin((i + 1) * 0.78 + seed) * 0.65 + Math.cos(i * 1.35 + seed * 0.3) * 0.35);
      return Math.max(22, Math.min(100, Math.round(n * 100)));
    });
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDur(audio.duration);
      }
    };
    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => setPlaying(true);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);
    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
    };
  }, [src]);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !totalDur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    audio.currentTime = ratio * totalDur;
    setCurrentTime(audio.currentTime);
  };

  const progress = totalDur > 0 ? Math.min(1, currentTime / totalDur) : 0;
  const activeBars = Math.round(progress * bars.length);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        minWidth: 215,
        maxWidth: 255,
        padding: '2px 0',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <audio ref={audioRef} src={src} preload="metadata" style={{ display: 'none' }} />

      {avatarName && (
        <div style={{ position: 'relative', flexShrink: 0, lineHeight: 0 }}>
          <Avatar name={avatarName} avatarUrl={avatarUrl} shape={avatarShape} size={36} />
          <span
            style={{
              position: 'absolute',
              right: -2,
              bottom: -2,
              width: 16,
              height: 16,
              borderRadius: '50%',
              background: isMine ? '#0B3F31' : 'var(--bg-canvas)',
              display: 'grid',
              placeItems: 'center',
              color: '#10B981',
            }}
          >
            <Mic size={10} />
          </span>
        </div>
      )}

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        style={{
          width: 32,
          height: 32,
          borderRadius: '50%',
          border: 'none',
          background: isMine ? 'rgba(255,255,255,0.18)' : 'rgba(16, 185, 129, 0.16)',
          color: isMine ? '#FFFFFF' : '#10B981',
          display: 'grid',
          placeItems: 'center',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          onClick={handleSeek}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            height: 24,
            cursor: 'pointer',
          }}
        >
          {bars.map((h, i) => {
            const filled = i < activeBars || (playing && i === activeBars);
            return (
              <span
                key={i}
                style={{
                  flex: 1,
                  height: `${h}%`,
                  minHeight: 4,
                  borderRadius: 99,
                  background: filled
                    ? isMine
                      ? '#FFFFFF'
                      : '#10B981'
                    : isMine
                      ? 'rgba(255,255,255,0.36)'
                      : 'rgba(255,255,255,0.22)',
                  transition: 'background-color 120ms ease',
                }}
              />
            );
          })}
        </div>
        <div
          className="tabular"
          style={{
            fontSize: 10.5,
            opacity: 0.78,
            marginTop: 2,
          }}
        >
          {playing || currentTime > 0 ? formatSec(currentTime) : formatSec(totalDur)}
        </div>
      </div>
    </div>
  );
}
