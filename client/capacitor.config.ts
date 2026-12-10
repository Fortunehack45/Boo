import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ng.boo.app',
  appName: 'Boo',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: ['boosocial.app', '*.boosocial.app', 'boo.ng', '*.boo.ng', 'boo-webapp.vercel.app', 'localhost', '127.0.0.1'],
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
