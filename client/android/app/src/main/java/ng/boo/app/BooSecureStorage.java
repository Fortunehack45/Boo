package ng.boo.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import java.security.GeneralSecurityException;
import java.security.InvalidKeyException;
import java.security.UnrecoverableKeyException;
import javax.crypto.AEADBadTagException;

/**
 * Android Keystore-backed encrypted credential storage for Boo.
 * Uses AndroidX Security Crypto (AES256-GCM MasterKey in Android Keystore,
 * AES256-SIV key encryption, AES256-GCM value encryption).
 * Encryption keys never leave Android Keystore and are never exposed to JavaScript.
 */
public final class BooSecureStorage {
  private static final String FILE_NAME = "boo_keystore_secure_prefs_v1";
  private static volatile SharedPreferences cachedPrefs;

  public enum Status {
    OK,
    NOT_FOUND,
    KEYSTORE_UNAVAILABLE,
    PREFS_CORRUPTED,
    READ_FAILED,
    WRITE_FAILED,
    DELETE_FAILED,
    INVALID_ARGUMENT
  }

  public static final class StorageResult {
    public final Status status;
    public final String value;
    public final String errorMessage;

    public StorageResult(Status status, String value, String errorMessage) {
      this.status = status;
      this.value = value;
      this.errorMessage = errorMessage;
    }

    public boolean isOk() {
      return status == Status.OK || status == Status.NOT_FOUND;
    }
  }

  private BooSecureStorage() {}

  private static boolean isPermanentCorruption(Throwable t) {
    Throwable cur = t;
    while (cur != null) {
      if (cur instanceof AEADBadTagException ||
          cur instanceof KeyPermanentlyInvalidatedException ||
          cur instanceof UnrecoverableKeyException ||
          cur instanceof InvalidKeyException) {
        return true;
      }
      String msg = cur.getMessage();
      if (msg != null) {
        String lower = msg.toLowerCase();
        if (lower.contains("aead") ||
            lower.contains("bad tag") ||
            lower.contains("mac check failed") ||
            lower.contains("signature/mac verification failed") ||
            lower.contains("decryption failed") ||
            lower.contains("key permanently invalidated") ||
            lower.contains("invalid keyset")) {
          return true;
        }
      }
      cur = cur.getCause();
    }
    return false;
  }

  private static Status classifyException(Throwable t, Status fallback) {
    if (isPermanentCorruption(t)) {
      return Status.PREFS_CORRUPTED;
    }
    Throwable cur = t;
    while (cur != null) {
      if (cur instanceof GeneralSecurityException || cur instanceof SecurityException) {
        return Status.KEYSTORE_UNAVAILABLE;
      }
      cur = cur.getCause();
    }
    return fallback;
  }

  private static synchronized StorageResult openPrefs(Context context) {
    if (context == null) {
      return new StorageResult(Status.INVALID_ARGUMENT, null, "Missing Android context");
    }
    if (cachedPrefs != null) {
      return new StorageResult(Status.OK, null, null);
    }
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
      return new StorageResult(Status.OK, null, null);
    } catch (Exception e) {
      cachedPrefs = null;
      Status status = classifyException(e, Status.KEYSTORE_UNAVAILABLE);
      String msg = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
      return new StorageResult(status, null, msg);
    }
  }

  public static synchronized SharedPreferences getPrefs(Context context) {
    StorageResult res = openPrefs(context);
    return res.status == Status.OK ? cachedPrefs : null;
  }

  public static synchronized StorageResult checkStatus(Context context) {
    return openPrefs(context);
  }

  /**
   * Explicit, controlled recovery for unrecoverable encryption-key loss or permanent corruption.
   * Never invoked automatically on transient errors.
   */
  public static synchronized StorageResult resetCorruptedStorage(Context context) {
    if (context == null) {
      return new StorageResult(Status.INVALID_ARGUMENT, null, "Missing Android context");
    }
    cachedPrefs = null;
    Context appCtx = context.getApplicationContext();
    try {
      appCtx.deleteSharedPreferences(FILE_NAME);
    } catch (Exception e) {
      return new StorageResult(Status.DELETE_FAILED, null, e.getMessage());
    }
    return openPrefs(appCtx);
  }

  public static StorageResult getStringResult(Context context, String key) {
    if (key == null || key.isEmpty()) {
      return new StorageResult(Status.INVALID_ARGUMENT, null, "Missing key");
    }
    StorageResult openRes = openPrefs(context);
    if (openRes.status != Status.OK || cachedPrefs == null) {
      return openRes;
    }
    try {
      if (!cachedPrefs.contains(key)) {
        return new StorageResult(Status.NOT_FOUND, null, null);
      }
      String val = cachedPrefs.getString(key, null);
      if (val == null) {
        return new StorageResult(Status.NOT_FOUND, null, null);
      }
      return new StorageResult(Status.OK, val, null);
    } catch (Exception e) {
      // Clear in-memory handle only (never wipe disk) and retry once for transient Keystore hiccups
      if (!isPermanentCorruption(e)) {
        synchronized (BooSecureStorage.class) {
          cachedPrefs = null;
        }
        StorageResult retryOpen = openPrefs(context);
        if (retryOpen.status == Status.OK && cachedPrefs != null) {
          try {
            if (!cachedPrefs.contains(key)) {
              return new StorageResult(Status.NOT_FOUND, null, null);
            }
            String val = cachedPrefs.getString(key, null);
            return val == null
              ? new StorageResult(Status.NOT_FOUND, null, null)
              : new StorageResult(Status.OK, val, null);
          } catch (Exception retryErr) {
            Status status = classifyException(retryErr, Status.READ_FAILED);
            return new StorageResult(status, null, retryErr.getMessage());
          }
        }
        return retryOpen;
      }
      return new StorageResult(Status.PREFS_CORRUPTED, null, e.getMessage());
    }
  }

  public static StorageResult putStringResult(Context context, String key, String value) {
    if (key == null || key.isEmpty() || value == null) {
      return new StorageResult(Status.INVALID_ARGUMENT, null, "Missing key or value");
    }
    StorageResult openRes = openPrefs(context);
    if (openRes.status != Status.OK || cachedPrefs == null) {
      return openRes;
    }
    try {
      boolean committed = cachedPrefs.edit().putString(key, value).commit();
      if (!committed) {
        return new StorageResult(Status.WRITE_FAILED, null, "SharedPreferences.commit() returned false");
      }
      return new StorageResult(Status.OK, value, null);
    } catch (Exception e) {
      if (!isPermanentCorruption(e)) {
        synchronized (BooSecureStorage.class) {
          cachedPrefs = null;
        }
        StorageResult retryOpen = openPrefs(context);
        if (retryOpen.status == Status.OK && cachedPrefs != null) {
          try {
            boolean committed = cachedPrefs.edit().putString(key, value).commit();
            return committed
              ? new StorageResult(Status.OK, value, null)
              : new StorageResult(Status.WRITE_FAILED, null, "SharedPreferences.commit() returned false on retry");
          } catch (Exception retryErr) {
            Status status = classifyException(retryErr, Status.WRITE_FAILED);
            return new StorageResult(status, null, retryErr.getMessage());
          }
        }
        return retryOpen;
      }
      return new StorageResult(Status.PREFS_CORRUPTED, null, e.getMessage());
    }
  }

  public static StorageResult removeResult(Context context, String key) {
    if (key == null || key.isEmpty()) {
      return new StorageResult(Status.INVALID_ARGUMENT, null, "Missing key");
    }
    StorageResult openRes = openPrefs(context);
    if (openRes.status != Status.OK || cachedPrefs == null) {
      return openRes;
    }
    try {
      boolean committed = cachedPrefs.edit().remove(key).commit();
      if (!committed) {
        return new StorageResult(Status.DELETE_FAILED, null, "SharedPreferences.remove().commit() returned false");
      }
      return new StorageResult(Status.OK, null, null);
    } catch (Exception e) {
      Status status = classifyException(e, Status.DELETE_FAILED);
      return new StorageResult(status, null, e.getMessage());
    }
  }

  public static StorageResult clearResult(Context context) {
    StorageResult openRes = openPrefs(context);
    if (openRes.status != Status.OK || cachedPrefs == null) {
      return openRes;
    }
    try {
      boolean committed = cachedPrefs.edit().clear().commit();
      if (!committed) {
        return new StorageResult(Status.DELETE_FAILED, null, "SharedPreferences.clear().commit() returned false");
      }
      return new StorageResult(Status.OK, null, null);
    } catch (Exception e) {
      Status status = classifyException(e, Status.DELETE_FAILED);
      return new StorageResult(status, null, e.getMessage());
    }
  }

  public static String getString(Context context, String key) {
    StorageResult res = getStringResult(context, key);
    return res.status == Status.OK ? res.value : null;
  }

  public static boolean putString(Context context, String key, String value) {
    return putStringResult(context, key, value).status == Status.OK;
  }

  public static boolean remove(Context context, String key) {
    return removeResult(context, key).status == Status.OK;
  }

  public static boolean clear(Context context) {
    return clearResult(context).status == Status.OK;
  }
}
