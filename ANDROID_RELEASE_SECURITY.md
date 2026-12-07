# Boo — Android Release Security Guide (`ANDROID_RELEASE_SECURITY.md`)

## Hardening Applied (`ng.boo.app`)
1. **R8 Shrinking & Obfuscation**: Enabled `minifyEnabled true`, `shrinkResources true`, and `debuggable false` in `client/android/app/build.gradle` with targeted keep rules in `client/android/app/proguard-rules.pro` for Capacitor, `BooSecureStoragePlugin`, `@JavascriptInterface` bridges, and AndroidX Security Crypto.
2. **Android Keystore Credential Storage**: Added `androidx.security:security-crypto:1.1.0-alpha06` via `BooSecureStorage.java` and `BooSecureStoragePlugin.java`. Migrated background notification auth token storage off plaintext `SharedPreferences`.
3. **Manifest & Network Hardening**:
   - `android:allowBackup="false"` and `android:fullBackupContent="false"` (blocks ADB backup extraction).
   - `android:usesCleartextTraffic="false"` and `res/xml/network_security_config.xml` (enforces HTTPS/TLS in production).
4. **WebView Hardening**:
   - `MainActivity.java` sets `WebView.setWebContentsDebuggingEnabled(isDebuggable)` using runtime `ApplicationInfo.FLAG_DEBUGGABLE` (disabled in all release builds).
   - `capacitor.config.ts` sets `android.allowMixedContent = false`, `android.webContentsDebuggingEnabled = false`, and restricts `server.allowNavigation` to trusted Boo origins (`os-two-hazel.vercel.app`, `boo.ng`, `*.boo.ng`).

## Generating a Signed Production Release APK
1. Generate a release keystore once (keep offline & backed up securely — never commit to git):
   ```bash
   keytool -genkeypair -v -keystore boo-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias boo-release
   ```
2. Add these 4 secrets to GitHub Repository Settings → Secrets → Actions:
   - `ANDROID_KEYSTORE_BASE64` (`base64 -w0 boo-release.jks`)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (`boo-release`)
   - `ANDROID_KEY_PASSWORD`
3. Trigger **Build Android APK** workflow on `main` with `build_type: release`.

## Rollback Instructions
- If a release build encounters an unexpected runtime issue with a specific plugin, revert the commit via `git revert <sha>` or re-run the workflow on the previous known-good tag (`v1.0.x`). Do **not** disable R8 globally or re-enable `allowBackup="true"`.
