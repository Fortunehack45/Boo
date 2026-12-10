import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

const BOO_KNOWN_HOSTS = new Set<string>([
  'boosocial.app',
  'www.boosocial.app',
  'dev.boosocial.app',
  'boo-webapp.vercel.app',
  'boo-developer.vercel.app',
  'os-gb91.vercel.app',
  'admin-five-tan-21.vercel.app',
  'boo.ng',
  'www.boo.ng',
]);

export interface OpenExternalOptions {
  /** Optional callback to report errors (e.g. toast) */
  onError?: (message: string) => void;
  /** Optional custom toolbar color override (hex) */
  toolbarColor?: string;
}

/**
 * Validates and normalizes an external HTTP/HTTPS URL.
 * Returns null for invalid URLs or unsupported/dangerous schemes (javascript:, data:, file:, etc.).
 */
export function normalizeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Determines whether a URL belongs to BOO itself (internal navigation/deep link).
 */
export function isInternalBooUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('?')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return true;
    }
    if (BOO_KNOWN_HOSTS.has(parsed.hostname.toLowerCase())) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function getThemeToolbarColor(): string {
  if (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark') {
    return '#0E1116';
  }
  return '#FFFFFF';
}

function captureScrollPositions(): Array<{ el: HTMLElement | Window; top: number }> {
  const saved: Array<{ el: HTMLElement | Window; top: number }> = [];
  if (typeof window === 'undefined') return saved;
  saved.push({ el: window, top: window.scrollY });
  document.querySelectorAll<HTMLElement>('.main-shell, .chat-messages, .feed-scroll, [data-preserve-scroll]').forEach((el) => {
    if (el.scrollTop > 0) saved.push({ el, top: el.scrollTop });
  });
  return saved;
}

function restoreScrollPositions(saved: Array<{ el: HTMLElement | Window; top: number }>) {
  window.requestAnimationFrame(() => {
    for (const item of saved) {
      if (item.el === window) {
        window.scrollTo(0, item.top);
      } else {
        (item.el as HTMLElement).scrollTop = item.top;
      }
    }
  });
}

/**
 * Opens an external HTTP/HTTPS link:
 * - On native Android/iOS (Capacitor): opens in Chrome Custom Tabs / Safari View Controller
 *   via @capacitor/browser, preserving current screen & scroll position on return.
 * - On PWA/Web: opens in a new browser tab with noopener,noreferrer.
 */
export async function openExternalLink(
  rawUrl: string,
  options: OpenExternalOptions & { post?: unknown; forceNative?: boolean } = {}
): Promise<boolean> {
  const url = normalizeExternalUrl(rawUrl);
  if (!url) {
    options.onError?.('Invalid or unsupported link.');
    return false;
  }

  // Open BOO's X-style in-app browser sheet (with floating controls & post peek card)
  // unless caller explicitly asked to hand off to native Chrome Custom Tabs / system browser.
  if (!options.forceNative && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('boo:open-browser-sheet', {
        detail: { url, post: options.post || null },
      })
    );
    return true;
  }

  if (!Capacitor.isNativePlatform()) {
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    } catch {
      options.onError?.('Unable to open link in browser.');
      return false;
    }
  }

  const savedScroll = captureScrollPositions();
  let listenerHandle: { remove: () => Promise<void> } | null = null;

  try {
    listenerHandle = await Browser.addListener('browserFinished', () => {
      restoreScrollPositions(savedScroll);
      listenerHandle?.remove().catch(() => {});
      listenerHandle = null;
    });

    await Browser.open({
      url,
      presentationStyle: 'popover',
      toolbarColor: options.toolbarColor || getThemeToolbarColor(),
    });
    return true;
  } catch {
    listenerHandle?.remove().catch(() => {});
    // Safe fallback if Custom Tabs / system browser is unavailable
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    } catch {
      options.onError?.('No compatible browser available to open this link.');
      return false;
    }
  }
}

/**
 * Opens a link directly in the system default browser (outside Custom Tabs when possible).
 */
export function openInDefaultBrowser(rawUrl: string): boolean {
  const url = normalizeExternalUrl(rawUrl);
  if (!url) return false;
  try {
    window.open(url, '_system', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

/**
 * Copies a validated external link to the clipboard.
 */
export async function copyExternalLink(rawUrl: string): Promise<boolean> {
  const url = normalizeExternalUrl(rawUrl);
  if (!url) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

/**
 * Shares a validated external link via Web Share API, falling back to clipboard copy.
 */
export async function shareExternalLink(rawUrl: string, title?: string): Promise<'shared' | 'copied' | 'failed'> {
  const url = normalizeExternalUrl(rawUrl);
  if (!url) return 'failed';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: title || 'Shared from Boo', url });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return 'failed';
    }
  }
  const ok = await copyExternalLink(url);
  return ok ? 'copied' : 'failed';
}

/**
 * Global delegated click interceptor for all <a href="http(s)://..."> elements across BOO
 * (posts, comments, profiles, link previews, messages). Keeps internal BOO routes in-app
 * and routes external HTTP/HTTPS links through openExternalLink() on native Capacitor.
 */
export function installExternalLinkInterceptor(): () => void {
  const handler = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    if (anchor.hasAttribute('download') || anchor.dataset.externalBypass === '1') return;

    const rawHref = anchor.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(rawHref)) return;

    // Keep BOO internal routes/deep links inside the app
    if (isInternalBooUrl(rawHref)) {
      try {
        const parsed = new URL(rawHref);
        if (
          parsed.pathname.startsWith('/p/') ||
          parsed.pathname.startsWith('/u/') ||
          parsed.pathname.startsWith('/c/') ||
          parsed.pathname.startsWith('/g/')
        ) {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent('boo:internal-link', { detail: { pathname: parsed.pathname, search: parsed.search } }));
        }
      } catch {
        // ignore
      }
      return;
    }

    // On native Capacitor, intercept and open in Chrome Custom Tabs / Safari View Controller
    if (Capacitor.isNativePlatform()) {
      event.preventDefault();
      event.stopPropagation();
      void openExternalLink(rawHref);
    }
  };

  document.addEventListener('click', handler, true);
  return () => document.removeEventListener('click', handler, true);
}
