import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getStoredToken } from '../api';

export interface SduiComponentItem {
  id?: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  actionTab?: string;
}

export interface SduiComponentProps {
  title?: string;
  subtitle?: string;
  body?: string;
  label?: string;
  imageUrl?: string;
  actionTab?: string;
  actionUrl?: string;
  tone?: 'default' | 'emerald' | 'amber' | 'subtle';
  height?: number;
  items?: SduiComponentItem[];
}

export interface SduiComponent {
  id: string;
  type:
    | 'banner'
    | 'announcement'
    | 'section'
    | 'card'
    | 'carousel'
    | 'list'
    | 'image'
    | 'text'
    | 'button'
    | 'divider'
    | 'spacer'
    | 'empty_state'
    | 'promo'
    | 'profile_info'
    | 'feature_entry'
    | string;
  visible?: boolean;
  featureFlag?: string;
  platforms?: Array<'all' | 'android' | 'web' | 'ios'>;
  props?: SduiComponentProps;
}

export interface SduiScreenPayload {
  screenKey: string;
  title: string;
  revision: number;
  publishedAt?: string | null;
  components: SduiComponent[];
}

export interface EvaluatedFlag {
  key: string;
  value: unknown;
  enabled: boolean;
  reason: string;
}

export interface ControlConfig {
  schemaVersion?: number;
  app: {
    maintenanceMode: boolean;
    maintenanceMessage: string;
    minimumVersion: string;
    recommendedVersion: string;
    forceUpdate: boolean;
    announcementVisible: boolean;
    announcementText: string;
    registrationEnabled: boolean;
    loginEnabled: boolean;
    globalNotice: string;
  };
  ui: {
    showHomepageBanner: boolean;
    homepageBannerTitle: string;
    homepageBannerSubtitle: string;
    homepageBannerCtaLabel: string;
    homepageBannerCtaTarget: string;
    navigationOrder: string[];
    hiddenNavItems: string[];
    emptyFeedTitle: string;
    emptyFeedSubtitle: string;
    accentColor: string;
  };
  behavior: {
    feedPageSize: number;
    onboardingStyle: 'standard' | 'compact' | 'guided';
    enableReelsAutoplay: boolean;
    pollRefreshMs: number;
  };
  platforms?: Record<string, Record<string, unknown>>;
}

export interface ControlBootstrapPayload {
  environment: string;
  platform: 'android' | 'web' | 'ios';
  configRevision: number;
  config: ControlConfig;
  flags: Record<string, EvaluatedFlag>;
  screens: Record<string, SduiScreenPayload>;
  experiments: Array<{
    key: string;
    name: string;
    flagKey: string;
    variations: Array<{ key: string; weight: number }>;
  }>;
  etag?: string;
}

export const DEFAULT_CLIENT_CONTROL_CONFIG: ControlConfig = {
  schemaVersion: 1,
  app: {
    maintenanceMode: false,
    maintenanceMessage: 'Boo is undergoing brief scheduled maintenance. Please check back shortly.',
    minimumVersion: '1.0.0',
    recommendedVersion: '1.0.0',
    forceUpdate: false,
    announcementVisible: false,
    announcementText: '',
    registrationEnabled: true,
    loginEnabled: true,
    globalNotice: '',
  },
  ui: {
    showHomepageBanner: false,
    homepageBannerTitle: 'Welcome to Boo',
    homepageBannerSubtitle: 'Real people. Verified connections.',
    homepageBannerCtaLabel: '',
    homepageBannerCtaTarget: '',
    navigationOrder: ['home', 'reels', 'search', 'notifications', 'messages'],
    hiddenNavItems: [],
    emptyFeedTitle: 'No posts yet',
    emptyFeedSubtitle: 'Share the first post with the community.',
    accentColor: '#10B981',
  },
  behavior: {
    feedPageSize: 40,
    onboardingStyle: 'standard',
    enableReelsAutoplay: true,
    pollRefreshMs: 60000,
  },
  platforms: { android: {}, web: {}, ios: {} },
};

const CACHE_KEY = 'boo_control_plane_bootstrap_v1';
const ETAG_KEY = 'boo_control_plane_etag_v1';
const ANON_KEY = 'boo_control_plane_anon_v1';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const CLIENT_APP_VERSION = (import.meta.env.VITE_APP_VERSION || '1.0.0').trim();

async function getNativePrefs() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const { Preferences } = await import('@capacitor/preferences');
    return Preferences;
  } catch {
    return null;
  }
}

async function detectPlatform(): Promise<'android' | 'web' | 'ios'> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    const p = Capacitor.getPlatform();
    if (p === 'android') return 'android';
    if (p === 'ios') return 'ios';
  } catch {
    // Web fallback
  }
  return 'web';
}

function getOrCreateAnonId(): string {
  try {
    const existing = localStorage.getItem(ANON_KEY);
    if (existing) return existing;
    const generated = `anon_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
    localStorage.setItem(ANON_KEY, generated);
    return generated;
  } catch {
    return 'anon_default';
  }
}

async function readCachedBootstrap(): Promise<{ payload: ControlBootstrapPayload | null; etag: string | null }> {
  try {
    let raw = localStorage.getItem(CACHE_KEY);
    let etag = localStorage.getItem(ETAG_KEY);
    if (!raw) {
      const prefs = await getNativePrefs();
      if (prefs) {
        const res = await prefs.get({ key: CACHE_KEY });
        raw = res.value || null;
        const etagRes = await prefs.get({ key: ETAG_KEY });
        etag = etagRes.value || etag;
      }
    }
    if (!raw) return { payload: null, etag };
    const parsed = JSON.parse(raw) as ControlBootstrapPayload;
    return { payload: parsed, etag };
  } catch {
    return { payload: null, etag: null };
  }
}

async function writeCachedBootstrap(payload: ControlBootstrapPayload, etag: string | null) {
  try {
    const raw = JSON.stringify(payload);
    localStorage.setItem(CACHE_KEY, raw);
    if (etag) localStorage.setItem(ETAG_KEY, etag);
    const prefs = await getNativePrefs();
    if (prefs) {
      await prefs.set({ key: CACHE_KEY, value: raw });
      if (etag) await prefs.set({ key: ETAG_KEY, value: etag });
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface ControlPlaneContextValue {
  config: ControlConfig;
  flags: Record<string, EvaluatedFlag>;
  screens: Record<string, SduiScreenPayload>;
  experiments: ControlBootstrapPayload['experiments'];
  revision: number;
  platform: 'android' | 'web' | 'ios';
  appVersion: string;
  loading: boolean;
  lastSyncedAt: string | null;
  refresh: (force?: boolean) => Promise<void>;
  isFeatureEnabled: (flagKey: string, fallback?: boolean) => boolean;
  getFeatureValue: <T = unknown>(flagKey: string, fallback: T) => T;
  getScreenComponents: (screenKey: string) => SduiComponent[];
  trackExperiment: (experimentKey: string, variation: string) => void;
}

const ControlPlaneContext = createContext<ControlPlaneContextValue | null>(null);

export function ControlPlaneProvider({ children }: { children: React.ReactNode }) {
  const [payload, setPayload] = useState<ControlBootstrapPayload | null>(null);
  const [platform, setPlatform] = useState<'android' | 'web' | 'ios'>('web');
  const [loading, setLoading] = useState<boolean>(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const etagRef = useRef<string | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const refresh = useCallback(async (force = false) => {
    if (inFlightRef.current && !force) return;
    inFlightRef.current = true;
    try {
      const detectedPlatform = await detectPlatform();
      setPlatform(detectedPlatform);
      const anonId = getOrCreateAnonId();
      const token = getStoredToken();

      const qs = new URLSearchParams({
        platform: detectedPlatform,
        appVersion: CLIENT_APP_VERSION,
        anonId,
      });
      const url = `${API_BASE}/api/control/bootstrap?${qs.toString()}`;
      const headers: Record<string, string> = {
        'X-Boo-Platform': detectedPlatform,
        'X-Boo-App-Version': CLIENT_APP_VERSION,
        'X-Boo-Anon-Id': anonId,
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (!force && etagRef.current) headers['If-None-Match'] = etagRef.current;

      const res = await fetch(url, { headers });
      if (res.status === 304) {
        setLastSyncedAt(new Date().toISOString());
        return;
      }
      if (!res.ok) return;

      const data = (await res.json()) as ControlBootstrapPayload;
      const nextEtag = res.headers.get('ETag') || data.etag || null;
      etagRef.current = nextEtag;
      setPayload(data);
      setLastSyncedAt(new Date().toISOString());
      await writeCachedBootstrap(data, nextEtag);
    } catch {
      // Offline / network error: retain cached or default config
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const detected = await detectPlatform();
      if (active) setPlatform(detected);
      const cached = await readCachedBootstrap();
      if (active && cached.payload) {
        setPayload(cached.payload);
        etagRef.current = cached.etag;
      }
      if (active) await refresh(false);
    })();
    return () => {
      active = false;
    };
  }, [refresh]);

  const pollMs = Math.max(15000, Number(payload?.config?.behavior?.pollRefreshMs ?? 60000));

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refresh(false);
    }, pollMs);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh(false);
      }
    };
    const onFocus = () => {
      void refresh(false);
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [pollMs, refresh]);

  const config = useMemo<ControlConfig>(() => {
    if (!payload?.config) return DEFAULT_CLIENT_CONTROL_CONFIG;
    return {
      schemaVersion: payload.config.schemaVersion ?? 1,
      app: { ...DEFAULT_CLIENT_CONTROL_CONFIG.app, ...(payload.config.app || {}) },
      ui: { ...DEFAULT_CLIENT_CONTROL_CONFIG.ui, ...(payload.config.ui || {}) },
      behavior: { ...DEFAULT_CLIENT_CONTROL_CONFIG.behavior, ...(payload.config.behavior || {}) },
      platforms: payload.config.platforms || { android: {}, web: {}, ios: {} },
    };
  }, [payload]);

  const flags = useMemo(() => payload?.flags || {}, [payload]);
  const screens = useMemo(() => payload?.screens || {}, [payload]);
  const experiments = useMemo(() => payload?.experiments || [], [payload]);

  const isFeatureEnabled = useCallback(
    (flagKey: string, fallback = false) => {
      const entry = flags[flagKey];
      if (!entry) return fallback;
      return Boolean(entry.enabled);
    },
    [flags]
  );

  const getFeatureValue = useCallback(
    <T = unknown,>(flagKey: string, fallback: T): T => {
      const entry = flags[flagKey];
      if (!entry || entry.value === undefined) return fallback;
      return entry.value as T;
    },
    [flags]
  );

  const getScreenComponents = useCallback(
    (screenKey: string): SduiComponent[] => {
      const scr = screens[screenKey];
      return Array.isArray(scr?.components) ? scr.components : [];
    },
    [screens]
  );

  const trackExperiment = useCallback((experimentKey: string, variation: string) => {
    void fetch(`${API_BASE}/api/control/experiments/${encodeURIComponent(experimentKey)}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variation }),
    }).catch(() => {});
  }, []);

  const value = useMemo<ControlPlaneContextValue>(
    () => ({
      config,
      flags,
      screens,
      experiments,
      revision: Number(payload?.configRevision || 1),
      platform,
      appVersion: CLIENT_APP_VERSION,
      loading,
      lastSyncedAt,
      refresh,
      isFeatureEnabled,
      getFeatureValue,
      getScreenComponents,
      trackExperiment,
    }),
    [
      config,
      flags,
      screens,
      experiments,
      payload?.configRevision,
      platform,
      loading,
      lastSyncedAt,
      refresh,
      isFeatureEnabled,
      getFeatureValue,
      getScreenComponents,
      trackExperiment,
    ]
  );

  return <ControlPlaneContext.Provider value={value}>{children}</ControlPlaneContext.Provider>;
}

export function useControlPlane(): ControlPlaneContextValue {
  const ctx = useContext(ControlPlaneContext);
  if (!ctx) {
    return {
      config: DEFAULT_CLIENT_CONTROL_CONFIG,
      flags: {},
      screens: {},
      experiments: [],
      revision: 1,
      platform: 'web',
      appVersion: CLIENT_APP_VERSION,
      loading: false,
      lastSyncedAt: null,
      refresh: async () => {},
      isFeatureEnabled: (_k: string, fallback = false) => fallback,
      getFeatureValue: <T,>(_k: string, fallback: T) => fallback,
      getScreenComponents: () => [],
      trackExperiment: () => {},
    };
  }
  return ctx;
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
