package ci.kz.kotiya.koi;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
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
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.net.ssl.HttpsURLConnection;

/**
 * Minimal shell around the single-file website (index.html, copied from
 * the repository root into assets at build time) so the koi pond works
 * fully offline on phones and tablets, portrait and landscape.
 *
 * Hot update: the page itself can update over the network without
 * reinstalling the APK. On launch (and on returning to the foreground,
 * throttled) the shell downloads https://kotiya.kz.ci/ , validates it
 * (HTTPS, size cap, kotiya-app marker), and atomically swaps it into
 * the app-private cache, keeping the previous copy as a fallback.
 * A fresh download is applied immediately only if the user has not
 * interacted yet; otherwise it takes effect on the next launch, so
 * nobody is interrupted mid-use. Offline or invalid downloads keep
 * the cached copy, and if that is unusable the bundled asset is used.
 * Only the web content hot-updates; native shell changes still need
 * a new APK.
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
    private static final String HOT_UPDATE_URL = "https://kotiya.kz.ci/";
    private static final int MAX_PAGE_BYTES = 2 * 1024 * 1024;
    private static final int MIN_PAGE_BYTES = 10 * 1024;
    private static final long HOT_UPDATE_THROTTLE_MS = 5L * 60L * 1000L;
    private static final long HOT_RELOAD_WINDOW_MS = 20L * 1000L;
    private static final String PREFS = "kotiya-shell";

    private WebView webView;
    private FrameLayout rootView;
    private boolean nightMode = false;
    private boolean pageDark = false;
    private float topInsetCssPx = 0f;
    private float bottomInsetCssPx = 0f;
    private boolean pageLoaded = false;
    private long launchTimeMs = 0L;
    private boolean userInteracted = false;
    private boolean hotReloadApplied = false;
    private boolean hotCheckRunning = false;
    private boolean manualCheck = false;
    private String pendingVersion = "";
    private String pendingChangelog = "";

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
        launchTimeMs = System.currentTimeMillis();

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
            webView.loadUrl(prepareInitialPageUrl());
        }
        checkForHotUpdate();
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

        /** Manual update check from the settings page: bypasses the
         *  throttle and reports back through __kotiyaUpdateResult. */
        @JavascriptInterface
        public void checkUpdate() {
            checkForHotUpdate(true);
        }

        /** Exact page background colour (style + theme), so the
         *  status-bar area matches the page in every combination. */
        @JavascriptInterface
        public void setThemeColor(final String hex, final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pageDark = dark;
                    try {
                        int color = Color.parseColor(hex);
                        if (rootView != null) rootView.setBackgroundColor(color);
                        if (webView != null) webView.setBackgroundColor(color);
                        getWindow().setStatusBarColor(color);
                        getWindow().setNavigationBarColor(color);
                    } catch (Exception ignored) {}
                    applySystemBarsAppearance();
                }
            });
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


    // ---------------------------------------------------------------
    // Hot update of the web content (index.html only)
    // ---------------------------------------------------------------

    private File hotDir() {
        File dir = new File(getFilesDir(), "hotupdate");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File currentPageFile() { return new File(hotDir(), "index.html"); }
    private File previousPageFile() { return new File(hotDir(), "index.prev.html"); }

    private int appVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception e) {
            return -1;
        }
    }

    private static byte[] readAll(InputStream in, int maxBytes) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
            if (out.size() > maxBytes) throw new Exception("page too large");
        }
        return out.toByteArray();
    }

    private static byte[] readFileBytes(File f) {
        try {
            FileInputStream in = new FileInputStream(f);
            try {
                return readAll(in, MAX_PAGE_BYTES);
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private byte[] readBundledPage() {
        try {
            InputStream in = getAssets().open("index.html");
            try {
                return readAll(in, MAX_PAGE_BYTES);
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    /** A page is only trusted if it carries the kotiya-app marker that
     *  index.html ships in its <head> (guards against error pages,
     *  captive portals and hijacked responses being cached). */
    private static boolean isValidPage(byte[] bytes) {
        if (bytes == null || bytes.length < MIN_PAGE_BYTES
                || bytes.length > MAX_PAGE_BYTES) {
            return false;
        }
        String html = new String(bytes, StandardCharsets.UTF_8);
        String head = html.substring(0, Math.min(html.length(), 4096)).toLowerCase();
        if (!head.contains("<!doctype html")) return false;
        if (!html.contains("name=\"kotiya-app\"")) return false;
        if (!html.contains("data-kotiya-app=\"koi-pond\"")) return false;
        String tail = html.substring(Math.max(0, html.length() - 512)).toLowerCase();
        return tail.contains("</html>");
    }

    /** Parse kotiya-page marker "2026-12-22.254" into a comparable
     *  long (yyyymmdd * 100000 + n); -1 when absent. */
    private static long pageVersion(byte[] bytes) {
        try {
            String head = new String(bytes, 0, Math.min(bytes.length, 4096), "UTF-8");
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("kotiya-page\" content=\"(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)\"")
                    .matcher(head);
            if (m.find()) return 100000000L + Long.parseLong(m.group(4));
            m = java.util.regex.Pattern
                    .compile("kotiya-page\" content=\"\\d{4}-\\d{2}-\\d{2}\\.(\\d+)\"")
                    .matcher(head);
            if (!m.find()) return -1;
            return Long.parseLong(m.group(1));
        } catch (Exception e) {
            return -1;
        }
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(bytes);
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Write via a temp file in the same directory + rename, so a
     *  crash mid-write never leaves a half-written page behind. */
    private boolean writeAtomically(File target, byte[] bytes) {
        File tmp = new File(target.getParentFile(), target.getName() + ".tmp");
        try {
            FileOutputStream out = new FileOutputStream(tmp);
            try {
                out.write(bytes);
                out.flush();
                out.getFD().sync();
            } finally {
                out.close();
            }
            if (target.exists() && !target.delete()) return false;
            return tmp.renameTo(target);
        } catch (Exception e) {
            tmp.delete();
            return false;
        }
    }

    /** Swap in a validated new page, keeping the old one as fallback. */
    private boolean installPage(byte[] bytes) {
        File current = currentPageFile();
        byte[] old = readFileBytes(current);
        if (old != null && isValidPage(old)) {
            writeAtomically(previousPageFile(), old);
        }
        return writeAtomically(current, bytes);
    }

    /** Decide what to load at startup: cached hot-updated page if it
     *  is valid (a freshly upgraded APK's bundled page wins over a
     *  stale cache), else the previous copy, else the bundled asset
     *  copied into the cache so the file origin (and therefore
     *  localStorage) stays stable across hot updates. */
    private String prepareInitialPageUrl() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
            int version = appVersionCode();
            int seenVersion = prefs.getInt("seenVersionCode", -1);
            byte[] cached = readFileBytes(currentPageFile());
            if (isValidPage(cached)) {
                if (seenVersion != version) {
                    byte[] bundled = readBundledPage();
                    if (isValidPage(bundled)
                            && pageVersion(bundled) >= pageVersion(cached)
                            && !sha256Hex(bundled).equals(sha256Hex(cached))) {
                        installPage(bundled);
                    }
                    prefs.edit().putInt("seenVersionCode", version).apply();
                }
                return "file://" + currentPageFile().getAbsolutePath();
            }
            byte[] previous = readFileBytes(previousPageFile());
            if (isValidPage(previous) && writeAtomically(currentPageFile(), previous)) {
                prefs.edit().putInt("seenVersionCode", version).apply();
                return "file://" + currentPageFile().getAbsolutePath();
            }
            byte[] bundled = readBundledPage();
            if (isValidPage(bundled) && writeAtomically(currentPageFile(), bundled)) {
                prefs.edit().putInt("seenVersionCode", version).apply();
                return "file://" + currentPageFile().getAbsolutePath();
            }
        } catch (Throwable ignored) {
            // Fall through to the bundled asset below.
        }
        return HOME_URL;
    }

    private void checkForHotUpdate() { checkForHotUpdate(false); }

    private synchronized void checkForHotUpdate(final boolean force) {
        if (hotCheckRunning) {
            if (force) reportUpdateResult("failed");
            return;
        }
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long last = prefs.getLong("lastHotCheckMs", 0L);
        if (!force && now - last < HOT_UPDATE_THROTTLE_MS) return;
        hotCheckRunning = true;
        manualCheck = force;
        new Thread(new Runnable() {
            @Override
            public void run() {
                String status = "failed";
                try {
                    status = downloadHotUpdate();
                } catch (Throwable ignored) {
                    // Offline / invalid page: keep the cached copy.
                } finally {
                    synchronized (MainActivity.this) {
                        hotCheckRunning = false;
                    }
                }
                if (force) reportUpdateResult(status);
            }
        }, "kotiya-hot-update").start();
    }

    private void reportUpdateResult(final String status) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                        "window.__kotiyaUpdateResult && __kotiyaUpdateResult("
                            + org.json.JSONObject.quote(status) + ","
                            + org.json.JSONObject.quote(pendingVersion) + ","
                            + org.json.JSONObject.quote(pendingChangelog) + ")", null);
                }
            }
        });
    }

    private static String metaContent(String html, String name) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
            "name=\"" + name + "\" content=\"([^\"]*)\"").matcher(html);
        return m.find() ? m.group(1) : "";
    }

    private String downloadHotUpdate() throws Exception {
        HttpsURLConnection conn =
                (HttpsURLConnection) new URL(HOT_UPDATE_URL).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(8000);
        conn.setRequestProperty("Cache-Control", "no-cache");
        conn.setRequestProperty("Accept", "text/html");
        conn.setRequestProperty("User-Agent", "KotiyaKoi/1.4.2 (Android)");
        try {
            if (conn.getResponseCode() != HttpsURLConnection.HTTP_OK) return "failed";
            String type = conn.getContentType();
            if (type != null && !type.toLowerCase().contains("text/html")) return "failed";
            InputStream in = conn.getInputStream();
            byte[] bytes;
            try {
                bytes = readAll(in, MAX_PAGE_BYTES);
            } finally {
                in.close();
            }
            if (!isValidPage(bytes)) return "failed";
            String html = new String(bytes, "UTF-8");
            pendingVersion = metaContent(html, "kotiya-page");
            pendingChangelog = metaContent(html, "kotiya-changelog");
            // Only a successful check starts the throttle window, so a
            // failed attempt (offline, captive portal) retries soon.
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putLong("lastHotCheckMs", System.currentTimeMillis()).apply();
            byte[] cached = readFileBytes(currentPageFile());
            if (cached != null && sha256Hex(bytes).equals(sha256Hex(cached))) {
                return "latest";
            }
            if (!installPage(bytes)) return "failed";
            // Apply immediately only during the quiet startup window;
            // if the user is already using the page, the new copy
            // takes effect on the next launch instead of interrupting.
            boolean quietStartup = !manualCheck && !userInteracted && !hotReloadApplied
                    && System.currentTimeMillis() - launchTimeMs < HOT_RELOAD_WINDOW_MS;
            if (quietStartup) {
                hotReloadApplied = true;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (webView != null) webView.reload();
                    }
                });
            }
            return "updated";
        } finally {
            conn.disconnect();
        }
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
        checkForHotUpdate();
    }

    @Override
    public void onUserInteraction() {
        super.onUserInteraction();
        userInteracted = true;
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
