package ng.boo.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  private int lastTopPx = 0;
  private int lastBottomPx = 0;

  private void applySystemBarTheme(boolean isLight) {
    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    if (controller != null) {
      controller.setAppearanceLightStatusBars(isLight);
      controller.setAppearanceLightNavigationBars(isLight);
    }
  }

  public class ThemeBridge {
    @JavascriptInterface
    public void setTheme(String theme) {
      final boolean isLight = !"dark".equals(theme);
      runOnUiThread(() -> applySystemBarTheme(isLight));
    }

    @JavascriptInterface
    public int getSafeTop() {
      return lastTopPx;
    }

    @JavascriptInterface
    public int getSafeBottom() {
      return lastBottomPx;
    }
  }

  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    getWindow().setStatusBarColor(Color.TRANSPARENT);
    getWindow().setNavigationBarColor(Color.TRANSPARENT);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      getWindow().setNavigationBarContrastEnforced(false);
    }
    applySystemBarTheme(true);

    if (getBridge() != null && getBridge().getWebView() != null) {
      WebView webView = getBridge().getWebView();
      webView.addJavascriptInterface(new ThemeBridge(), "AndroidTheme");
      WebSettings settings = webView.getSettings();
      settings.setSupportZoom(false);
      settings.setBuiltInZoomControls(false);
      settings.setDisplayZoomControls(false);
    }

    // Intercept Android hardware/gesture Back so it navigates within Boo instead of exiting the app
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        if (getBridge() != null && getBridge().getWebView() != null) {
          getBridge().getWebView().evaluateJavascript(
            "(function(){ return window.__booHandleAndroidBack ? window.__booHandleAndroidBack() : 'exit'; })()",
            value -> {
              if (value != null && value.contains("handled")) {
                return;
              }
              runOnUiThread(() -> moveTaskToBack(true));
            }
          );
        } else {
          moveTaskToBack(true);
        }
      }
    });

    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content), (v, windowInsets) -> {
      Insets insets = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
      );
      float density = getResources().getDisplayMetrics().density;
      lastTopPx = Math.round(insets.top / density);
      lastBottomPx = Math.round(insets.bottom / density);
      if (getBridge() != null && getBridge().getWebView() != null) {
        getBridge().getWebView().post(() ->
          getBridge().getWebView().evaluateJavascript(
            "document.documentElement.style.setProperty('--safe-top', '" + lastTopPx + "px');" +
            "document.documentElement.style.setProperty('--safe-bottom', '" + lastBottomPx + "px');",
            null
          )
        );
      }
      return windowInsets;
    });

    if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
      ActivityCompat.requestPermissions(
        this,
        new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION },
        1001
      );
    }
  }
}
