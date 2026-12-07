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
  public void get(PluginCall call) {
    String key = call.getString("key");
    if (key == null || key.isEmpty()) {
      call.reject("Missing key");
      return;
    }
    String value = BooSecureStorage.getString(getContext(), key);
    JSObject ret = new JSObject();
    ret.put("value", value);
    call.resolve(ret);
  }

  @PluginMethod
  public void set(PluginCall call) {
    String key = call.getString("key");
    String value = call.getString("value");
    if (key == null || key.isEmpty() || value == null) {
      call.reject("Missing key or value");
      return;
    }
    boolean ok = BooSecureStorage.putString(getContext(), key, value);
    if (!ok) {
      call.reject("Keystore secure storage unavailable");
      return;
    }
    call.resolve();
  }

  @PluginMethod
  public void remove(PluginCall call) {
    String key = call.getString("key");
    if (key == null || key.isEmpty()) {
      call.reject("Missing key");
      return;
    }
    BooSecureStorage.remove(getContext(), key);
    call.resolve();
  }

  @PluginMethod
  public void clear(PluginCall call) {
    BooSecureStorage.clear(getContext());
    call.resolve();
  }
}
