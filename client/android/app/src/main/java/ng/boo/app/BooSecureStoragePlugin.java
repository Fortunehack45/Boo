package ng.boo.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor plugin bridging JS auth refresh-token operations to Android Keystore-backed
 * EncryptedSharedPreferences (BooSecureStorage). Keys are never exposed to WebView JS.
 */
@CapacitorPlugin(name = "BooSecureStorage")
public class BooSecureStoragePlugin extends Plugin {

  @PluginMethod
  public void getStatus(PluginCall call) {
    BooSecureStorage.StorageResult res = BooSecureStorage.checkStatus(getContext());
    JSObject ret = new JSObject();
    ret.put("available", res.status == BooSecureStorage.Status.OK);
    ret.put("status", res.status.name());
    if (res.errorMessage != null) {
      ret.put("message", res.errorMessage);
    }
    call.resolve(ret);
  }

  @PluginMethod
  public void resetCorrupted(PluginCall call) {
    BooSecureStorage.StorageResult res = BooSecureStorage.resetCorruptedStorage(getContext());
    if (res.status != BooSecureStorage.Status.OK) {
      call.reject(res.errorMessage != null ? res.errorMessage : "Failed to reset secure storage", res.status.name());
      return;
    }
    JSObject ret = new JSObject();
    ret.put("ok", true);
    ret.put("status", res.status.name());
    call.resolve(ret);
  }

  @PluginMethod
  public void get(PluginCall call) {
    String key = call.getString("key");
    if (key == null || key.isEmpty()) {
      call.reject("Missing key", BooSecureStorage.Status.INVALID_ARGUMENT.name());
      return;
    }
    BooSecureStorage.StorageResult res = BooSecureStorage.getStringResult(getContext(), key);
    if (!res.isOk()) {
      call.reject(res.errorMessage != null ? res.errorMessage : "Secure storage read failed", res.status.name());
      return;
    }
    JSObject ret = new JSObject();
    ret.put("value", res.value);
    ret.put("found", res.status == BooSecureStorage.Status.OK);
    ret.put("status", res.status.name());
    call.resolve(ret);
  }

  @PluginMethod
  public void set(PluginCall call) {
    String key = call.getString("key");
    String value = call.getString("value");
    if (key == null || key.isEmpty() || value == null) {
      call.reject("Missing key or value", BooSecureStorage.Status.INVALID_ARGUMENT.name());
      return;
    }
    BooSecureStorage.StorageResult res = BooSecureStorage.putStringResult(getContext(), key, value);
    if (res.status != BooSecureStorage.Status.OK) {
      call.reject(res.errorMessage != null ? res.errorMessage : "Keystore secure storage unavailable", res.status.name());
      return;
    }
    JSObject ret = new JSObject();
    ret.put("ok", true);
    ret.put("status", res.status.name());
    call.resolve(ret);
  }

  @PluginMethod
  public void remove(PluginCall call) {
    String key = call.getString("key");
    if (key == null || key.isEmpty()) {
      call.reject("Missing key", BooSecureStorage.Status.INVALID_ARGUMENT.name());
      return;
    }
    BooSecureStorage.StorageResult res = BooSecureStorage.removeResult(getContext(), key);
    if (res.status != BooSecureStorage.Status.OK) {
      call.reject(res.errorMessage != null ? res.errorMessage : "Secure storage delete failed", res.status.name());
      return;
    }
    JSObject ret = new JSObject();
    ret.put("ok", true);
    ret.put("status", res.status.name());
    call.resolve(ret);
  }

  @PluginMethod
  public void clear(PluginCall call) {
    BooSecureStorage.StorageResult res = BooSecureStorage.clearResult(getContext());
    if (res.status != BooSecureStorage.Status.OK) {
      call.reject(res.errorMessage != null ? res.errorMessage : "Secure storage clear failed", res.status.name());
      return;
    }
    JSObject ret = new JSObject();
    ret.put("ok", true);
    ret.put("status", res.status.name());
    call.resolve(ret);
  }
}
