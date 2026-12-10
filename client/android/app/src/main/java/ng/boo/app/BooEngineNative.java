package ng.boo.app;

/**
 * Safe JNI gateway to libboo_engine_android.so (shared Boo Engine Rust core).
 * Gracefully degrades to unavailable if an ABI library is missing instead of crashing the app.
 */
public final class BooEngineNative {
  private static final boolean LOADED;
  private static final String LOAD_ERROR;

  static {
    boolean ok = false;
    String err = "";
    try {
      System.loadLibrary("boo_engine_android");
      ok = true;
    } catch (UnsatisfiedLinkError | SecurityException e) {
      ok = false;
      err = e.getMessage() != null ? e.getMessage() : "Native library unavailable";
    }
    LOADED = ok;
    LOAD_ERROR = err;
  }

  private BooEngineNative() {}

  public static boolean isLoaded() {
    return LOADED;
  }

  public static String getLoadError() {
    return LOAD_ERROR;
  }

  public static native String nativeGetEngineInfo();

  public static native String nativeScanMediaMetadata(byte[] data, int kind, String filename);

  public static native String nativeAnalyzePixelForensics(
    byte[] rgba,
    int width,
    int height,
    int naturalWidth,
    int naturalHeight,
    boolean hasCameraExif
  );

  public static native String nativeAnalyzePortraitFace(byte[] rgba, int width, int height);

  public static native byte[] nativeResizeRgbaBilinear(
    byte[] rgba,
    int srcW,
    int srcH,
    int dstW,
    int dstH
  );

  public static native String nativeRankFeed(String payloadJson);

  public static native String nativeOrderCommentTree(String nodesJson);

  public static native String nativeSearchDocuments(String query, String docsJson, int limit);

  public static native String nativeTokenizePostText(String text);

  public static native String nativePlanCacheEviction(String payloadJson);

  public static native String nativeDiffIdSets(String payloadJson);

  public static native String nativeSerializeCsv(String payloadJson);
}
