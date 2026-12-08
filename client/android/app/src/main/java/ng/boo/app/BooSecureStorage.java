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
    cachedPrefs = createEncryptedPrefs(appCtx);
    if (cachedPrefs == null) {
      // Recover from corrupted EncryptedSharedPreferences / stale MasterKey after reinstall or OS update
      try {
        appCtx.deleteSharedPreferences(FILE_NAME);
      } catch (Exception ignored) {
        // ignore
      }
      cachedPrefs = createEncryptedPrefs(appCtx);
    }
    return cachedPrefs;
  }

  private static SharedPreferences createEncryptedPrefs(Context appCtx) {
    try {
      MasterKey masterKey = new MasterKey.Builder(appCtx)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build();

      return EncryptedSharedPreferences.create(
        appCtx,
        FILE_NAME,
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
      );
    } catch (Exception e) {
      return null;
    }
  }

  private static synchronized void resetCorruptedPrefs(Context context) {
    cachedPrefs = null;
    try {
      context.getApplicationContext().deleteSharedPreferences(FILE_NAME);
    } catch (Exception ignored) {
      // ignore
    }
  }

  public static String getString(Context context, String key) {
    if (key == null || key.isEmpty()) return null;
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null) return null;
    try {
      return prefs.getString(key, null);
    } catch (Exception e) {
      resetCorruptedPrefs(context);
      return null;
    }
  }

  public static boolean putString(Context context, String key, String value) {
    if (key == null || key.isEmpty()) return false;
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null) return false;
    try {
      return prefs.edit().putString(key, value).commit();
    } catch (Exception e) {
      resetCorruptedPrefs(context);
      SharedPreferences retryPrefs = getPrefs(context);
      if (retryPrefs == null) return false;
      try {
        return retryPrefs.edit().putString(key, value).commit();
      } catch (Exception ignored) {
        return false;
      }
    }
  }

  public static boolean remove(Context context, String key) {
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null || key == null || key.isEmpty()) return false;
    try {
      return prefs.edit().remove(key).commit();
    } catch (Exception e) {
      return false;
    }
  }

  public static boolean clear(Context context) {
    SharedPreferences prefs = getPrefs(context);
    if (prefs == null) return false;
    try {
      return prefs.edit().clear().commit();
    } catch (Exception e) {
      return false;
    }
  }
}
