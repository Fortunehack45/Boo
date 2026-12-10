# Boo Production R8 / ProGuard Hardening Rules

# Preserve Capacitor core & plugin bridge reflection
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}

# Preserve Boo native Capacitor plugins & WebView @JavascriptInterface bridges
-keep class ng.boo.app.BooSecureStoragePlugin { *; }
-keep class ng.boo.app.BooEnginePlugin { *; }
-keep class ng.boo.app.BooEngineNative { *; }
-keepclasseswithmembernames class ng.boo.app.BooEngineNative {
    native <methods>;
}
-keepclassmembers class ng.boo.app.MainActivity$* {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve AndroidX Security Crypto / Tink primitives used by EncryptedSharedPreferences
-keep class androidx.security.crypto.** { *; }
-keep class com.google.crypto.tink.** { *; }
-dontwarn com.google.crypto.tink.**

# Strip verbose debug logging in release builds
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
