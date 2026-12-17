package ci.kz.kotiya.koi;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.JavascriptInterface;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.webkit.RenderProcessGoneDetail;
import java.io.PrintWriter;
import java.io.StringWriter;

/**
 * Minimal shell around the bundled single-file website (assets/index.html,
 * copied from the repository root at build time) so the koi pond works
 * fully offline on phones and tablets, portrait and landscape.
 *
 * The activity is edge-to-edge; the status/navigation bar and display
 * cutout insets are handed to the page as the CSS variables
 * --top-padding / --bottom-padding (in CSS px), which index.html adds to
 * its safe-area padding. Android WebView does not implement
 * env(safe-area-inset-*), so this keeps the nav clear of the status bar
 * and punch-hole camera the same way the iOS shell does.
 */
public class MainActivity extends Activity {

    private static final String HOME_URL = "file:///android_asset/index.html";

    private WebView webView;
    private FrameLayout rootView;
    private boolean nightMode = false;
    private boolean pageDark = false;
    private float topInsetCssPx = 0f;
    private float bottomInsetCssPx = 0f;
    private boolean pageLoaded = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            init(savedInstanceState);
        } catch (Throwable t) {
            showCrash(t);
        }
    }

    private void init(Bundle savedInstanceState) {

        boolean night = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        nightMode = night;
        pageDark = night;
        int pondColor = Color.parseColor(night ? "#071426" : "#e7f0ec");

        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attrs);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
            // NOTE: window.getInsetsController() must not be called before
            // setContentView() creates the decor view; on Android 17 it
            // throws NullPointerException inside PhoneWindow. The system
            // bar appearance is applied after setContentView() below.
        } else {
            int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            window.getDecorView().setSystemUiVisibility(flags);
        }

        FrameLayout root = new FrameLayout(this);
        rootView = root;
        root.setBackgroundColor(pondColor);

        webView = new WebView(this);
        webView.setBackgroundColor(pondColor);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        // The page has its own dark theme; never let WebView force-dark /
        // algorithmic darkening repaint it a second time.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.setAlgorithmicDarkeningAllowed(false);
        }

        webView.addJavascriptInterface(new ThemeBridge(), "KotiyaShell");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageLoaded = true;
                applySystemThemeToPage();
                applyInsetsToPage();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                showCrash(new RuntimeException(
                        "WebView render process gone, didCrash=" + detail.didCrash()));
                return true;
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        applySystemBarsAppearance();

        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                float density = getResources().getDisplayMetrics().density;
                int top;
                int bottom;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    android.graphics.Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars()
                                    | WindowInsets.Type.displayCutout());
                    top = bars.top;
                    bottom = bars.bottom;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                            && insets.getDisplayCutout() != null) {
                        top = Math.max(top, insets.getDisplayCutout().getSafeInsetTop());
                        bottom = Math.max(bottom,
                                insets.getDisplayCutout().getSafeInsetBottom());
                    }
                }
                topInsetCssPx = top / density;
                bottomInsetCssPx = bottom / density;
                if (pageLoaded) {
                    applyInsetsToPage();
                }
                return insets;
            }
        });

        if (savedInstanceState != null && webView.restoreState(savedInstanceState) != null) {
            // Page (and hash route) restored after a theme-change recreate.
        } else {
            webView.loadUrl(HOME_URL);
        }
    }

    /**
     * Status/navigation bar icon colour follows the PAGE theme:
     * dark page -> light icons, light page -> dark icons. Applied via
     * WindowInsetsController (API 30+) and the legacy decor-view flags
     * as a fallback, and re-applied on resume/focus because some OEM
     * builds reset it.
     */
    private void applySystemBarsAppearance() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(pageDark ? 0 : mask, mask);
            }
        }
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (pageDark) {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        } else {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
    }

    /** Push the real system night mode into the page (WebView's
     *  prefers-color-scheme does not always reflect it). The page
     *  ignores this after the user toggles the theme manually. */
    private void applySystemThemeToPage() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.__kotiyaSetSystemTheme && __kotiyaSetSystemTheme("
                            + nightMode + ");", null);
        }
    }

    /** Bridge between the page theme and the shell. */
    public class ThemeBridge {
        /** Read synchronously by the page's first-frame script so the
         *  very first paint already matches the system theme. */
        @JavascriptInterface
        public boolean isSystemDark() {
            return nightMode;
        }

        /** Called from the page whenever its theme changes. */
        @JavascriptInterface
        public void setDarkTheme(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pageDark = dark;
                    int pondColor = Color.parseColor(dark ? "#071426" : "#e7f0ec");
                    if (rootView != null) rootView.setBackgroundColor(pondColor);
                    if (webView != null) webView.setBackgroundColor(pondColor);
                    applySystemBarsAppearance();
                }
            });
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean night = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        if (night != nightMode) {
            nightMode = night;
            // The page decides whether to follow (it may be in manual
            // mode); its applyTheme() calls back through ThemeBridge,
            // which syncs the background colour and system bar icons
            // to the page's actual theme.
            if (pageLoaded) applySystemThemeToPage();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applySystemBarsAppearance();
    }

    /** Show the failure on screen instead of silently crashing (diagnostic). */
    private void showCrash(Throwable t) {
        try {
            StringWriter sw = new StringWriter();
            t.printStackTrace(new PrintWriter(sw));
            TextView tv = new TextView(this);
            tv.setTextIsSelectable(true);
            tv.setPadding(48, 96, 48, 48);
            tv.setTextSize(13);
            tv.setText("kotiya 锦鲤池启动出错，请截图发给 a\n\n"
                    + "设备: " + Build.MANUFACTURER + " " + Build.MODEL + "\n"
                    + "Android: " + Build.VERSION.RELEASE
                    + " (API " + Build.VERSION.SDK_INT + ")\n\n"
                    + sw.toString());
            ScrollView sv = new ScrollView(this);
            sv.addView(tv);
            setContentView(sv);
        } catch (Throwable ignored) {
            // Nothing more we can do.
        }
    }

    /** Local asset pages stay inside; everything else opens externally. */
    private boolean handleUrl(Uri uri) {
        String scheme = uri.getScheme();
        if ("file".equals(scheme) || "about".equals(scheme)
                || "data".equals(scheme) || "blob".equals(scheme)) {
            return false;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // No app can handle this link; stay on the pond.
        }
        return true;
    }

    private void applyInsetsToPage() {
        String js = "document.documentElement.style.setProperty('--top-padding','"
                + topInsetCssPx + "px');"
                + "document.documentElement.style.setProperty('--bottom-padding','"
                + bottomInsetCssPx + "px');";
        webView.evaluateJavascript(js, null);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        // The system theme may have changed while the app was in the
        // background without onConfigurationChanged being delivered.
        boolean night = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (night != nightMode) {
            nightMode = night;
            if (pageLoaded) applySystemThemeToPage();
        }
        applySystemBarsAppearance();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
