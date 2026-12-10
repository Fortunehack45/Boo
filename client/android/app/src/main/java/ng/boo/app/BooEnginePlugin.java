package ng.boo.app;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

/**
 * Capacitor plugin exposing Boo Engine's shared Rust native library asynchronously off Android's UI thread.
 * Preserves full stability: native unavailability or JNI failures reject gracefully so JS fallback takes over.
 */
@CapacitorPlugin(name = "BooEngine")
public class BooEnginePlugin extends Plugin {
  private static final int MAX_DECODED_BYTES = 16 * 1024 * 1024;
  private final AtomicInteger threadCounter = new AtomicInteger(1);
  private ExecutorService executor;

  @Override
  public void load() {
    executor = Executors.newFixedThreadPool(2, runnable -> {
      Thread t = new Thread(runnable, "boo-engine-" + threadCounter.getAndIncrement());
      t.setDaemon(true);
      t.setPriority(Thread.NORM_PRIORITY);
      return t;
    });
  }

  @Override
  protected void handleOnDestroy() {
    if (executor != null) {
      executor.shutdownNow();
      executor = null;
    }
    super.handleOnDestroy();
  }

  private void runAsync(PluginCall call, Runnable task) {
    if (!BooEngineNative.isLoaded()) {
      call.reject("BooEngine native library unavailable: " + BooEngineNative.getLoadError());
      return;
    }
    ExecutorService exec = executor;
    if (exec == null || exec.isShutdown()) {
      load();
      exec = executor;
    }
    try {
      exec.execute(() -> {
        try {
          task.run();
        } catch (Throwable t) {
          call.reject(t.getMessage() != null ? t.getMessage() : "BooEngine execution failed");
        }
      });
    } catch (Throwable t) {
      call.reject("Failed to enqueue BooEngine work");
    }
  }

  @PluginMethod
  public void getCapabilities(PluginCall call) {
    JSObject ret = new JSObject();
    if (!BooEngineNative.isLoaded()) {
      ret.put("available", false);
      ret.put("error", BooEngineNative.getLoadError());
      call.resolve(ret);
      return;
    }
    try {
      String raw = BooEngineNative.nativeGetEngineInfo();
      JSONObject wrapped = new JSONObject(raw);
      if (wrapped.optBoolean("ok", false)) {
        JSONObject info = wrapped.optJSONObject("data");
        ret.put("available", true);
        ret.put("version", info != null ? info.optString("version", "0.1.0") : "0.1.0");
        ret.put("target", info != null ? info.optString("target", "android-native") : "android-native");
      } else {
        ret.put("available", false);
        ret.put("error", wrapped.optString("error", "Unknown native engine error"));
      }
    } catch (Throwable t) {
      ret.put("available", false);
      ret.put("error", t.getMessage() != null ? t.getMessage() : "Capabilities probe failed");
    }
    call.resolve(ret);
  }

  @PluginMethod
  public void scanMediaMetadata(PluginCall call) {
    String b64 = call.getString("bytesBase64");
    Integer kindObj = call.getInt("kind", 0);
    String filename = call.getString("filename", "");
    if (b64 == null) {
      call.reject("Missing bytesBase64");
      return;
    }
    final int kind = kindObj != null ? kindObj : 0;
    runAsync(call, () -> {
      byte[] data = Base64.decode(b64, Base64.DEFAULT);
      if (data.length > MAX_DECODED_BYTES) {
        call.reject("Decoded payload exceeds limit");
        return;
      }
      String resultJson = BooEngineNative.nativeScanMediaMetadata(data, kind, filename != null ? filename : "");
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }

  @PluginMethod
  public void analyzePixelForensics(PluginCall call) {
    String b64 = call.getString("rgbaBase64");
    int width = call.getInt("width", 0);
    int height = call.getInt("height", 0);
    int naturalWidth = call.getInt("naturalWidth", width);
    int naturalHeight = call.getInt("naturalHeight", height);
    boolean hasCameraExif = Boolean.TRUE.equals(call.getBoolean("hasCameraExif", false));
    if (b64 == null || width <= 0 || height <= 0) {
      call.reject("Missing RGBA buffer or invalid dimensions");
      return;
    }
    runAsync(call, () -> {
      byte[] rgba = Base64.decode(b64, Base64.DEFAULT);
      if (rgba.length > MAX_DECODED_BYTES) {
        call.reject("RGBA payload exceeds limit");
        return;
      }
      String resultJson = BooEngineNative.nativeAnalyzePixelForensics(
        rgba,
        width,
        height,
        naturalWidth,
        naturalHeight,
        hasCameraExif
      );
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }

  @PluginMethod
  public void analyzePortraitFace(PluginCall call) {
    String b64 = call.getString("rgbaBase64");
    int width = call.getInt("width", 0);
    int height = call.getInt("height", 0);
    if (b64 == null || width <= 0 || height <= 0) {
      call.reject("Missing RGBA buffer or invalid dimensions");
      return;
    }
    runAsync(call, () -> {
      byte[] rgba = Base64.decode(b64, Base64.DEFAULT);
      if (rgba.length > MAX_DECODED_BYTES) {
        call.reject("RGBA payload exceeds limit");
        return;
      }
      String resultJson = BooEngineNative.nativeAnalyzePortraitFace(rgba, width, height);
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }

  @PluginMethod
  public void rankFeed(PluginCall call) {
    String payloadJson = call.getString("payloadJson");
    if (payloadJson == null) {
      call.reject("Missing payloadJson");
      return;
    }
    runAsync(call, () -> {
      String resultJson = BooEngineNative.nativeRankFeed(payloadJson);
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }

  @PluginMethod
  public void searchDocuments(PluginCall call) {
    String query = call.getString("query", "");
    String docsJson = call.getString("docsJson");
    int limit = call.getInt("limit", 0);
    if (docsJson == null) {
      call.reject("Missing docsJson");
      return;
    }
    runAsync(call, () -> {
      String resultJson = BooEngineNative.nativeSearchDocuments(query != null ? query : "", docsJson, limit);
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }

  @PluginMethod
  public void planCacheEviction(PluginCall call) {
    String payloadJson = call.getString("payloadJson");
    if (payloadJson == null) {
      call.reject("Missing payloadJson");
      return;
    }
    runAsync(call, () -> {
      String resultJson = BooEngineNative.nativePlanCacheEviction(payloadJson);
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }

  @PluginMethod
  public void diffIdSets(PluginCall call) {
    String payloadJson = call.getString("payloadJson");
    if (payloadJson == null) {
      call.reject("Missing payloadJson");
      return;
    }
    runAsync(call, () -> {
      String resultJson = BooEngineNative.nativeDiffIdSets(payloadJson);
      JSObject ret = new JSObject();
      ret.put("resultJson", resultJson);
      call.resolve(ret);
    });
  }
}
