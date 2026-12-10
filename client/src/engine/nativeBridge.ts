import { Capacitor, registerPlugin } from '@capacitor/core';

export interface BooEngineCapabilitiesNative {
  available: boolean;
  target?: string;
  version?: string;
  error?: string;
}

export interface BooEnginePluginInterface {
  getCapabilities(): Promise<BooEngineCapabilitiesNative>;
  scanMediaMetadata(opts: {
    bytesBase64: string;
    kind: number;
    filename: string;
  }): Promise<{ resultJson: string }>;
  analyzePixelForensics(opts: {
    rgbaBase64: string;
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
    hasCameraExif: boolean;
  }): Promise<{ resultJson: string }>;
  analyzePortraitFace(opts: {
    rgbaBase64: string;
    width: number;
    height: number;
  }): Promise<{ resultJson: string }>;
  rankFeed(opts: { payloadJson: string }): Promise<{ resultJson: string }>;
  searchDocuments(opts: {
    query: string;
    docsJson: string;
    limit: number;
  }): Promise<{ resultJson: string }>;
  planCacheEviction(opts: { payloadJson: string }): Promise<{ resultJson: string }>;
  diffIdSets(opts: { payloadJson: string }): Promise<{ resultJson: string }>;
}

const BooEngineCapacitor = registerPlugin<BooEnginePluginInterface>('BooEngine');

let cachedNativeCheck: Promise<BooEngineCapabilitiesNative> | null = null;

export function isAndroidNativeContext(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getNativePlugin(): BooEnginePluginInterface | null {
  return isAndroidNativeContext() ? BooEngineCapacitor : null;
}

export async function probeAndroidNativeEngine(): Promise<BooEngineCapabilitiesNative> {
  if (!isAndroidNativeContext()) {
    return { available: false };
  }
  if (!cachedNativeCheck) {
    cachedNativeCheck = BooEngineCapacitor.getCapabilities()
      .then((res) => ({
        available: Boolean(res?.available),
        target: res?.target || 'android-native',
        version: res?.version || '0.1.0',
        error: res?.error,
      }))
      .catch((err) => ({
        available: false,
        error: err instanceof Error ? err.message : 'BooEngine Capacitor plugin unavailable',
      }));
  }
  return cachedNativeCheck;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  return btoa(binary);
}
