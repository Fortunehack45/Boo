package ng.boo.app;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

/**
 * Android Keystore-backed encrypted credential storage for Boo.
 * Uses AndroidX Security Crypto (AES256-GCM MasterKey in Android Keystore,
 * AES256-SIV key encryption, AES256-GCM value encryption).
 * Encryption keys never leave Android Keystore and are never exposed to JavaScript.
 */
public final class BooSecureStorage {
  private static final String FILE_NAME = "boo_keystore_secure_prefs_v1";
  private static volatile SharedPreferences cachedPrefs;

  private BooSecureStorage() {}

  public static synchronized SharedPreferences getPrefs(Context context) {
    if (cachedPrefs != null) return cachedPrefs;
    Context appCtx = context.getApplicationContext();
    try {
      MasterKey masterKey = new MasterKey.Builder(appCtx)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build();

      cachedPrefs = EncryptedSharedPreferences.create(
        appCtx,
        FILE_NAME,
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
      );
      return cachedPrefs;
    } catch (Exception e) {
      // Fail securely: never silently fall back to plaintext SharedPreferences for credentials
      return null;
    }
  }

  public static String getString(Context context, String key) {
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null || key == null || key.isEmpty()) return null;
    try {
      return prefs.getString(key, null);
    } catch (Exception e) {
      return null;
    }
  }

  public static boolean putString(Context context, String key, String value) {
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null || key == null || key.isEmpty()) return false;
    try {
      prefs.edit().putString(key, value).apply();
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  public static boolean remove(Context context, String key) {
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null || key == null || key.isEmpty()) return false;
    try {
      prefs.edit().remove(key).apply();
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  public static boolean clear(Context context) {
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null) return false;
    try {
      prefs.edit().clear().apply();
      return true;
    } catch (Exception e) {
      return false;
    }
  }
}
