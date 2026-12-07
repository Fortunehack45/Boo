import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { hydrateStoredToken } from './api';
import { BooLogo } from './components/BooLogo';
import { ControlPlaneProvider } from './lib/controlPlane';
import { installExternalLinkInterceptor } from './utils/externalLinks';

installExternalLinkInterceptor();

// Auto-recover once if a stale JS/CSS chunk fails to load after a new deployment
window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('boo_chunk_reload')) {
    sessionStorage.setItem('boo_chunk_reload', '1');
    window.location.reload();
  }
});

// Prevent stray unhandled promise rejections from destabilizing mobile WebView
window.addEventListener('unhandledrejection', (event) => {
  console.warn('[Boo UnhandledRejection]', event.reason);
  event.preventDefault();
});

// Auto-recover if returning from background leaves an empty root (e.g. WebView renderer reclaimed)
const checkRootAlive = () => {
  const root = document.getElementById('root');
  if (root && root.childElementCount === 0) {
    window.location.reload();
  }
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    window.setTimeout(checkRootAlive, 250);
  }
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    window.setTimeout(checkRootAlive, 250);
  }
});

class BooErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; resetKey: number }
> {
  private lastErrorAt = 0;
  private consecutiveErrors = 0;

  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, resetKey: 0 };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Boo ErrorBoundary]', error, info);
    const now = Date.now();
    if (now - this.lastErrorAt > 8000) {
      this.consecutiveErrors = 0;
    }
    this.lastErrorAt = now;
    this.consecutiveErrors += 1;

    // Silently self-recover on transient render glitches so users rarely ever see an error screen
    if (this.consecutiveErrors <= 2) {
      window.setTimeout(() => {
        this.setState((prev) => ({ hasError: false, resetKey: prev.resetKey + 1 }));
      }, 60);
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.consecutiveErrors <= 2) {
        return (
          <div
            style={{
              minHeight: '100dvh',
              background: 'var(--bg-canvas, #0e1116)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <BooLogo height={34} />
          </div>
        );
      }

      return (
        <div
          style={{
            minHeight: '100dvh',
            background: 'var(--bg-canvas, #0e1116)',
            color: 'var(--ink-primary, #f3f5f8)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 28,
            textAlign: 'center',
            fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          }}
        >
          <div style={{ marginBottom: 18 }}>
            <BooLogo height={38} />
          </div>
          <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>
            Let's get you right back
          </div>
          <p
            style={{
              fontSize: 14,
              color: 'var(--ink-secondary, #9ca3af)',
              maxWidth: 300,
              margin: '0 0 24px',
              lineHeight: 1.5,
            }}
          >
            Something paused briefly while loading this view. Tap below to continue right where you left off.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={() => {
                this.consecutiveErrors = 0;
                this.setState((prev) => ({ hasError: false, resetKey: prev.resetKey + 1 }));
              }}
              style={{
                height: 42,
                padding: '0 24px',
                borderRadius: 999,
                border: 'none',
                background: '#10b981',
                color: '#04120c',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              Continue
            </button>
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem('boo_chunk_reload');
                window.location.reload();
              }}
              style={{
                height: 42,
                padding: '0 20px',
                borderRadius: 999,
                border: '1px solid var(--border-strong, rgba(148,163,184,0.35))',
                background: 'transparent',
                color: 'var(--ink-primary, #f3f5f8)',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return <div key={this.state.resetKey}>{this.props.children}</div>;
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure in restricted environments
    });
  });
}

// Global drag-to-dismiss gesture for every bottom sheet dash handle across the app (.modal-sheet & .dd-sheet)
if (typeof window !== 'undefined') {
  let activeSheet: HTMLElement | null = null;
  let startY = 0;
  let lastDy = 0;

  document.addEventListener(
    'touchstart',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const sheet = target.closest('.modal-sheet, .dd-sheet') as HTMLElement | null;
      if (!sheet) return;
      const rect = sheet.getBoundingClientRect();
      const touchY = e.touches[0]?.clientY ?? 0;
      const isHandle = Boolean(target.closest('.dd-sheet-handle')) || (touchY - rect.top <= 48 && sheet.scrollTop <= 0);
      if (!isHandle) return;
      activeSheet = sheet;
      startY = touchY;
      lastDy = 0;
      activeSheet.style.transition = 'none';
    },
    { passive: true }
  );

  document.addEventListener(
    'touchmove',
    (e) => {
      if (!activeSheet) return;
      const dy = (e.touches[0]?.clientY ?? startY) - startY;
      if (dy > 0) {
        lastDy = Math.min(dy, window.innerHeight * 0.85);
        activeSheet.style.transform = `translateY(${lastDy}px)`;
      }
    },
    { passive: true }
  );

  const finishSheetDrag = () => {
    if (!activeSheet) return;
    const sheet = activeSheet;
    const dy = lastDy;
    activeSheet = null;
    lastDy = 0;
    sheet.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)';
    if (dy > 85) {
      sheet.style.transform = 'translateY(100%)';
      window.setTimeout(() => {
        const backdrop = sheet.closest('.modal-backdrop, .dd-backdrop') as HTMLElement | null;
        sheet.style.transform = '';
        sheet.style.transition = '';
        backdrop?.click();
      }, 160);
    } else {
      sheet.style.transform = '';
      window.setTimeout(() => {
        sheet.style.transition = '';
      }, 210);
    }
  };

  document.addEventListener('touchend', finishSheetDrag, { passive: true });
  document.addEventListener('touchcancel', finishSheetDrag, { passive: true });
}

// Never let native-storage restore block the first paint: render as soon as it finishes or after 2.5s.
const withTimeout = (p: Promise<unknown>, ms: number) =>
  Promise.race([p.catch(() => undefined), new Promise((r) => window.setTimeout(r, ms))]);
void withTimeout(hydrateStoredToken(), 2500).finally(() => {
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BooErrorBoundary>
      <ControlPlaneProvider>
        <App />
      </ControlPlaneProvider>
    </BooErrorBoundary>
  </StrictMode>
);
});
