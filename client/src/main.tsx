import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

// Auto-recover once if a stale JS/CSS chunk fails to load after a new deployment
window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('boo_chunk_reload')) {
    sessionStorage.setItem('boo_chunk_reload', '1');
    window.location.reload();
  }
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
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Something went wrong.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Boo ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            background: '#0e1116',
            color: '#f3f5f8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            textAlign: 'center',
            fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          }}
        >
          <div style={{ fontSize: 28, fontWeight: 900, color: '#10b981', letterSpacing: '-0.04em', marginBottom: 10 }}>
            BOO
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
            Boo hit a quick hiccup
          </div>
          <p style={{ fontSize: 13.5, color: '#9ca3af', maxWidth: 320, margin: '0 0 20px', lineHeight: 1.45 }}>
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem('boo_chunk_reload');
              window.location.reload();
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
            Reload Boo
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure in restricted environments
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BooErrorBoundary>
      <App />
    </BooErrorBoundary>
  </StrictMode>
);
