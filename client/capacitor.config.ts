import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ng.boo.app',
  appName: 'Boo',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'os-two-hazel.vercel.app',
      '*.onrender.com',
      'boo.ng',
      '*.boo.ng',
    ],
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
