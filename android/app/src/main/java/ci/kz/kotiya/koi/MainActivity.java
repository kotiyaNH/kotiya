package ci.kz.kotiya.koi;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.PictureInPictureParams;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Shader;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Rational;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.JavascriptInterface;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.webkit.RenderProcessGoneDetail;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

/**
 * Minimal shell around the single-file website. The page is NOT bundled
 * in the APK: first launch downloads https://kotiya.kz.ci/ into the
 * app-private cache, later launches load the cache first and check the
 * online version in the background (throttled to 5 minutes). A newer
 * online page only prompts; it is downloaded and swapped in after the
 * user confirms, never silently, and a version is prompted at most
 * once. With no cache and no network an explicit retry page is shown
 * instead of a blank screen.
 *
 * The activity is edge-to-edge; the status/navigation bar and display
 * cutout insets are handed to the page as the CSS variables
 * --top-padding / --bottom-padding / --left-padding / --right-padding
 * (in CSS px), which index.html adds to
 * its safe-area padding. Android WebView does not implement
 * env(safe-area-inset-*), so this keeps the nav clear of the status bar
 * and punch-hole camera the same way the iOS shell does.
 */
public class MainActivity extends Activity {

    private static final String[] HOT_UPDATE_URLS = {
            "https://kotiya.kz.ci/",
            "https://raw.githubusercontent.com/kotiyaNH/kotiya/main/index.html"
    };
    // Cross-source integrity: the page from one source must match the
    // sha256 manifest (page-manifest.json, pushed with every webpage
    // update) fetched from the OTHER source, so hijacking only the
    // site or only GitHub cannot push a page into the app.
    private static final String[] MANIFEST_URLS = {
            "https://kotiya.kz.ci/page-manifest.json",
            "https://raw.githubusercontent.com/kotiyaNH/kotiya/main/page-manifest.json"
    };
    private static final String[] ALLOWED_HOSTS = {
            "kotiya.kz.ci", "raw.githubusercontent.com"
    };
    // Page is ~1.98MB at 26.1.2.354; 2MiB cap would silently break
    // hot update within ~120KB of growth. 4MiB keeps headroom.
    private static final int MAX_PAGE_BYTES = 4 * 1024 * 1024;
    private static final int MIN_PAGE_BYTES = 10 * 1024;
    private static final long HOT_UPDATE_THROTTLE_MS = 5L * 60L * 1000L;
    private static final String PREFS = "kotiya-shell";

    private WebView webView;
    private View topFrost;
    private int themeColor = 0;
    private boolean renderGoneRecovered = false;
    private FrameLayout rootView;
    private boolean nightMode = false;
    private boolean pageDark = false;
    private volatile boolean gatePlaying = false;
    private float topInsetCssPx = 0f;
    private float bottomInsetCssPx = 0f;
    private float leftInsetCssPx = 0f;
    private float rightInsetCssPx = 0f;
    private boolean pageLoaded = false;
    private boolean showingPlaceholder = false;
    private boolean hotCheckRunning = false;
    private boolean updatePromptShowing = false;
    private volatile boolean destroyed = false;
    private String cachedUserAgent = null;
    private String lastInsetsJs = "";
    private ValueCallback<Uri[]> fileChooserCallback;
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private String pendingVersion = "";
    private String pendingChangelog = "";
    // Page bytes already downloaded+verified during the check; the
    // confirm path installs these instead of downloading again, so
    // what was prompted is exactly what gets installed.
    private byte[] pendingPage = null;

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
        int pondColor = Color.parseColor(night ? "#1a1714" : "#FAF9F5");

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
                renderGoneRecovered = false;
                view.evaluateJavascript(
                    "(function(){if(window.__kotiyaBlobHook)return;"
                    + "window.__kotiyaBlobHook=1;"
                    + "document.addEventListener('click',function(e){"
                    + "var a=e.target.closest&&e.target.closest('a[download]');"
                    + "if(!a||!a.href||a.href.indexOf('blob:')!==0)return;"
                    + "e.preventDefault();"
                    + "fetch(a.href).then(function(r){return r.blob();})"
                    + ".then(function(b){var rd=new FileReader();"
                    + "rd.onload=function(){var s=String(rd.result);"
                    + "KotiyaShell.saveBase64(a.download||'kotiya-download',"
                    + "b.type||'',s.split(',')[1]||'');};"
                    + "rd.readAsDataURL(b);});},true);})();", null);
                applySystemThemeToPage();
                lastInsetsJs = ""; // new document lost the CSS vars
                applyInsetsToPage();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (!renderGoneRecovered) {
                    renderGoneRecovered = true;
                    pageLoaded = false;
                    view.post(new Runnable() {
                        @Override public void run() { loadCachedOrPlaceholder(); }
                    });
                    return true;
                }
                showCrash(new RuntimeException(
                        "WebView render process gone, didCrash=" + detail.didCrash()));
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view,
                    ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                java.util.List<String> types = new java.util.ArrayList<>();
                String[] accept = params.getAcceptTypes();
                if (accept != null) {
                    for (String item : accept) {
                        if (item == null) continue;
                        for (String part : item.split(",")) {
                            part = part.trim();
                            if (part.contains("/")) types.add(part);
                        }
                    }
                }
                if (types.size() == 1) {
                    intent.setType(types.get(0));
                } else {
                    intent.setType("*/*");
                    if (types.size() > 1) {
                        intent.putExtra(Intent.EXTRA_MIME_TYPES,
                                types.toArray(new String[0]));
                    }
                }
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException e) {
                    fileChooserCallback = null;
                    callback.onReceiveValue(null);
                    toast("没有可用的文件选择器");
                }
                return true;
            }
        });
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent,
                    String contentDisposition, String mimeType,
                    long contentLength) {
                handleDownload(url, userAgent, contentDisposition, mimeType);
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        // Native fixed top frost: gradient strip over the status-bar
        // area only (height follows the real top inset), fading out
        // downward so content scrolls under it without a hard edge.
        // No sampled backdrop blur: RenderEffect (API 31+) blurs a
        // view's own content, not what is behind it, and blurring the
        // WebView would blur the whole page. A theme-coloured gradient
        // frost is the cheap, always-on equivalent for this strip.
        themeColor = pondColor;
        topFrost = new View(this);
        topFrost.setClickable(false);
        topFrost.setFocusable(false);
        topFrost.setImportantForAccessibility(
                View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        root.addView(topFrost, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, 0));
        updateTopFrost();
        setContentView(root);

        applySystemBarsAppearance();

        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                float density = getResources().getDisplayMetrics().density;
                int top;
                int bottom;
                int left;
                int right;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    android.graphics.Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars()
                                    | WindowInsets.Type.displayCutout());
                    top = bars.top;
                    bottom = bars.bottom;
                    left = bars.left;
                    right = bars.right;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                    left = insets.getSystemWindowInsetLeft();
                    right = insets.getSystemWindowInsetRight();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                            && insets.getDisplayCutout() != null) {
                        top = Math.max(top, insets.getDisplayCutout().getSafeInsetTop());
                        bottom = Math.max(bottom,
                                insets.getDisplayCutout().getSafeInsetBottom());
                        left = Math.max(left,
                                insets.getDisplayCutout().getSafeInsetLeft());
                        right = Math.max(right,
                                insets.getDisplayCutout().getSafeInsetRight());
                    }
                }
                topInsetCssPx = top / density;
                updateTopFrostHeight(top);
                bottomInsetCssPx = bottom / density;
                leftInsetCssPx = left / density;
                rightInsetCssPx = right / density;
                if (pageLoaded) {
                    applyInsetsToPage();
                }
                return insets;
            }
        });

        if (savedInstanceState != null && webView.restoreState(savedInstanceState) != null) {
            // Page (and hash route) restored after a theme-change recreate.
        } else {
            loadCachedOrPlaceholder();
        }
        checkForHotUpdate();
    }

    private void updateTopFrost() {
        if (topFrost == null) return;
        int c = themeColor;
        int solid = Color.argb(235, Color.red(c), Color.green(c), Color.blue(c));
        int mid = Color.argb(150, Color.red(c), Color.green(c), Color.blue(c));
        GradientDrawable g = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{solid, mid, Color.TRANSPARENT});
        topFrost.setBackground(g);
    }

    private void updateTopFrostHeight(int topInsetPx) {
        if (topFrost == null) return;
        float density = getResources().getDisplayMetrics().density;
        int h = topInsetPx + (int) (28 * density);
        FrameLayout.LayoutParams lp =
                (FrameLayout.LayoutParams) topFrost.getLayoutParams();
        if (lp.height != h) { lp.height = h; topFrost.setLayoutParams(lp); }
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

        /** Retry button on the offline placeholder page. */
        @JavascriptInterface
        public void retryLoad() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (cachedPageUrl() != null) {
                        loadCachedOrPlaceholder();
                    } else {
                        checkForHotUpdate(true);
                    }
                }
            });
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
                        if (color != themeColor) {
                            themeColor = color; updateTopFrost();
                            if (rootView != null) rootView.setBackgroundColor(color);
                            if (webView != null) webView.setBackgroundColor(color);
                        }
                        // Bars stay transparent (edge-to-edge); root +
                        // frost paint the colour. An opaque bar colour
                        // here double-painted and fought the frost.
                    } catch (Exception ignored) {}
                    applySystemBarsAppearance();
                }
            });
        }

        /** Blob downloads: page reads the blob and hands base64 here
         *  (capped), saved to Downloads via MediaStore. */
        @JavascriptInterface
        public void saveBase64(final String name, final String mime,
                               final String b64) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        if (b64 == null || b64.length() > 28 * 1024 * 1024)
                            throw new Exception("file too large");
                        byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                        String safe = (name == null ? "kotiya-download" : name)
                                .replaceAll("[\\\\/:*?\"<>|]", "_");
                        if (safe.isEmpty() || safe.startsWith("."))
                            safe = "kotiya-download";
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q)
                            throw new Exception("old android");
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                        if (mime != null && mime.contains("/"))
                            values.put(MediaStore.Downloads.MIME_TYPE, mime);
                        values.put(MediaStore.Downloads.RELATIVE_PATH,
                                Environment.DIRECTORY_DOWNLOADS);
                        values.put(MediaStore.Downloads.IS_PENDING, 1);
                        Uri dest = getContentResolver().insert(
                                MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (dest == null) throw new Exception("no destination");
                        OutputStream out = getContentResolver().openOutputStream(dest);
                        try { out.write(bytes); } finally { out.close(); }
                        ContentValues done = new ContentValues();
                        done.put(MediaStore.Downloads.IS_PENDING, 0);
                        getContentResolver().update(dest, done, null, null);
                        toast("已保存到下载目录：" + safe);
                    } catch (Exception e) {
                        toast("保存失败：" + e.getMessage());
                    }
                }
            }, "kotiya-blob-save").start();
        }

        /** Gate video playing state: drives auto PiP on leave. */
        @JavascriptInterface
        public void setGatePlaying(final boolean playing) {
            gatePlaying = playing;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (destroyed) return;
                        try {
                            setPictureInPictureParams(
                                    new PictureInPictureParams.Builder()
                                            .setAspectRatio(new Rational(16, 9))
                                            .setAutoEnterEnabled(playing)
                                            .build());
                        } catch (Exception ignored) {}
                    }
                });
            }
        }

        /** Called from the page whenever its theme changes. */
        @JavascriptInterface
        public void setDarkTheme(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pageDark = dark;
                    int pondColor = Color.parseColor(dark ? "#1a1714" : "#FAF9F5");
                    if (pondColor != themeColor) {
                        themeColor = pondColor; updateTopFrost();
                        if (rootView != null) rootView.setBackgroundColor(pondColor);
                        if (webView != null) webView.setBackgroundColor(pondColor);
                    }
                    applySystemBarsAppearance();
                }
            });
        }
    }

    /** Auto PiP: leaving while the gate video plays floats it.
     *  Web-side requestPictureInPicture needs a user gesture, so the
     *  shell does it here, gated by the page-reported playing flag. */
    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (gatePlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !isInPictureInPictureMode()) {
            try {
                enterPictureInPictureMode(new PictureInPictureParams.Builder()
                        .setAspectRatio(new Rational(16, 9))
                        .build());
            } catch (Exception ignored) {}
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

    /** A page is only trusted if it carries the kotiya-app marker that
     *  index.html ships in its <head> (guards against error pages,
     *  captive portals and hijacked responses being cached). */
    private static boolean isValidPage(byte[] bytes) {
        if (bytes == null || bytes.length < MIN_PAGE_BYTES
                || bytes.length > MAX_PAGE_BYTES) {
            return false;
        }
        // Markers live in <head> (first ~2KB of the real page);
        // decoding/scanning the whole ~2MB page on every check was
        // pure startup jank, so only head + tail are examined.
        String head = new String(bytes, 0,
                Math.min(bytes.length, 4096), StandardCharsets.UTF_8)
                .toLowerCase();
        if (!head.contains("<!doctype html")) return false;
        if (!head.contains("name=\"kotiya-app\"")) return false;
        if (!head.contains("data-kotiya-app=\"koi-pond\"")) return false;
        String tail = new String(bytes,
                Math.max(0, bytes.length - 512),
                Math.min(bytes.length, 512), StandardCharsets.UTF_8)
                .toLowerCase();
        return tail.contains("</html>");
    }

    /** Parse the kotiya-page marker into a monotonic long.
     *  New format "26.1.0.256" (yy.major.minor.total, all four parts
     *  compared): OFFSET + ((yy*10000+major)*10000+minor)*10^7+total,
     *  about 1e17 for current values, far inside Int64.
     *  Old format "2026-12-22.255": plain total, which is smaller than
     *  any new-format value yet still monotonic among old pages.
     *  -1 when absent. */
    private static long pageVersion(byte[] bytes) {
        try {
            String head = new String(bytes, 0, Math.min(bytes.length, 4096), "UTF-8");
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("kotiya-page\" content=\"(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)\"")
                    .matcher(head);
            if (m.find()) {
                long yy = Long.parseLong(m.group(1));
                long major = Long.parseLong(m.group(2));
                long minor = Long.parseLong(m.group(3));
                long total = Long.parseLong(m.group(4));
                return 100000000000000000L
                        + ((yy * 10000L + major) * 10000L + minor) * 10000000L + total;
            }
            m = java.util.regex.Pattern
                    .compile("kotiya-page\" content=\"\\d{4}-\\d{2}-\\d{2}\\.(\\d+)\"")
                    .matcher(head);
            if (!m.find()) return -1;
            return Long.parseLong(m.group(1));
        } catch (Exception e) {
            return -1;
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
            if (tmp.renameTo(target)) return true;
            // Some filesystems refuse rename-over: fall back, but keep
            // a backup until the new file is in place.
            File bak = new File(target.getParentFile(), target.getName() + ".bak");
            bak.delete();
            boolean hadOld = target.exists() && target.renameTo(bak);
            if (tmp.renameTo(target)) { bak.delete(); return true; }
            if (hadOld) bak.renameTo(target);
            tmp.delete();
            return false;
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

    /** Head/tail-only validity check for a cached file: startup runs
     *  this on the UI thread, so it must not read the whole page. */
    private static boolean isValidPageFile(File f) {
        try {
            long len = f.length();
            if (len < MIN_PAGE_BYTES || len > MAX_PAGE_BYTES) return false;
            byte[] head = new byte[4096];
            byte[] tail = new byte[512];
            java.io.RandomAccessFile raf =
                    new java.io.RandomAccessFile(f, "r");
            try {
                raf.readFully(head);
                raf.seek(len - tail.length);
                raf.readFully(tail);
            } finally {
                raf.close();
            }
            String h = new String(head, StandardCharsets.UTF_8).toLowerCase();
            return h.contains("<!doctype html")
                    && h.contains("name=\"kotiya-app\"")
                    && h.contains("data-kotiya-app=\"koi-pond\"")
                    && new String(tail, StandardCharsets.UTF_8)
                            .toLowerCase().contains("</html>");
        } catch (Exception e) {
            return false;
        }
    }

    /** Cached page URL, restoring the previous copy if the current one
     *  is unusable; null when nothing usable is cached (first launch).
     *  No bundled page exists any more. */
    private String cachedPageUrl() {
        try {
            if (isValidPageFile(currentPageFile())) {
                return "file://" + currentPageFile().getAbsolutePath();
            }
            byte[] previous = readFileBytes(previousPageFile());
            if (isValidPage(previous)
                    && writeAtomically(currentPageFile(), previous)) {
                return "file://" + currentPageFile().getAbsolutePath();
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private void loadCachedOrPlaceholder() {
        String url = cachedPageUrl();
        if (url != null) {
            showingPlaceholder = false;
            webView.loadUrl(url);
        } else {
            showOfflinePlaceholder();
        }
    }

    /** First launch with no cache and no network: explicit retry page,
     *  never a blank screen. */
    private void showOfflinePlaceholder() {
        showingPlaceholder = true;
        String html = "<!doctype html><html><head><meta charset=utf-8>"
                + "<meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<style>body{font-family:sans-serif;text-align:center;"
                + "padding:38vh 24px 0;background:#FAF9F5;color:#2b2118}"
                + "@media(prefers-color-scheme:dark){body{background:#1a1714;color:#f2ead9}}"
                + "button{font-size:16px;min-height:44px;padding:8px 32px;border:0;border-radius:999px;"
                + "background:#ad5330;color:#fff}</style></head><body>"
                + "<p>首次打开需要联网下载网页内容</p>"
                + "<p>请检查网络连接后重试</p>"
                + "<button onclick='KotiyaShell.retryLoad()'>重试</button>"
                + "</body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private void toast(final String text) {
        if (destroyed) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, text, Toast.LENGTH_LONG).show();
            }
        });
    }

    private void checkForHotUpdate() { checkForHotUpdate(false); }

    /** Background version check. Anti-loop rules: attempts (successful
     *  or not) start the 5-minute throttle, a version prompts at most
     *  once, failures are not retried, and installing an update does
     *  not trigger another check. `force` is a manual user action
     *  (settings button / placeholder retry) and bypasses throttle and
     *  the once-per-version prompt suppression. */
    private void checkForHotUpdate(final boolean force) {
        if (destroyed) return;
        synchronized (this) {
            if (hotCheckRunning) {
                if (force) reportUpdateResult("failed");
                return;
            }
            SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
            long now = System.currentTimeMillis();
            if (!force && now - prefs.getLong("lastHotCheckMs", 0L)
                    < HOT_UPDATE_THROTTLE_MS) {
                return;
            }
            prefs.edit().putLong("lastHotCheckMs", now).apply();
            hotCheckRunning = true;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    runHotCheck(force);
                } catch (Throwable ignored) {
                    if (force) reportUpdateResult("failed");
                } finally {
                    synchronized (MainActivity.this) {
                        hotCheckRunning = false;
                    }
                }
            }
        }, "kotiya-hot-check").start();
    }

    private void runHotCheck(final boolean force) {
        byte[] remote = fetchRemotePage();
        if (remote == null) {
            if (force) {
                reportUpdateResult("failed");
                if (cachedPageUrl() == null) toast("下载失败，请检查网络后重试");
            }
            return;
        }
        String head = new String(remote, 0,
                Math.min(remote.length, 8192), StandardCharsets.UTF_8);
        pendingVersion = metaContent(head, "kotiya-page");
        pendingChangelog = metaContent(head, "kotiya-changelog");
        byte[] cached = readFileBytes(currentPageFile());
        if (!isValidPage(cached)) {
            // First launch: nothing to compare or prompt against, so
            // install directly and show the page.
            if (!destroyed && installPage(remote)) {
                getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                        .putLong("lastHotCheckMs", System.currentTimeMillis())
                        .apply();
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (!destroyed && webView != null) {
                            loadCachedOrPlaceholder();
                        }
                    }
                });
            } else if (force) {
                reportUpdateResult("failed");
            }
            return;
        }
        // Monotonic guard: never prompt for / install an older or
        // equal page over the cache.
        if (pageVersion(remote) <= pageVersion(cached)) {
            if (force) reportUpdateResult("latest");
            return;
        }
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!force && pendingVersion.equals(
                prefs.getString("promptedVersion", ""))) {
            return;
        }
        if (destroyed) return;
        pendingPage = remote;
        runOnUiThread(new Runnable() {
            @Override
            public void run() { showUpdatePrompt(force); }
        });
    }

    private void showUpdatePrompt(final boolean force) {
        if (updatePromptShowing || destroyed || isFinishing()) return;
        updatePromptShowing = true;
        String message = "网页新版 v" + pendingVersion + " 可用。";
        if (!pendingChangelog.isEmpty()) message += "\n" + pendingChangelog;
        new AlertDialog.Builder(this)
                .setTitle("发现新版网页")
                .setMessage(message)
                .setPositiveButton("现在更新",
                        new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(
                                    android.content.DialogInterface d, int w) {
                                updatePromptShowing = false;
                                downloadAndInstallUpdate(force);
                            }
                        })
                .setNegativeButton("稍后",
                        new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(
                                    android.content.DialogInterface d, int w) {
                                updatePromptShowing = false;
                                pendingPage = null;
                                // Reset the settings button; the page
                                // has no "declined" status.
                                if (force) reportUpdateResult("latest");
                            }
                        })
                .setOnCancelListener(
                        new android.content.DialogInterface.OnCancelListener() {
                            @Override
                            public void onCancel(
                                    android.content.DialogInterface d) {
                                updatePromptShowing = false;
                                pendingPage = null;
                                if (force) reportUpdateResult("latest");
                            }
                        })
                .show();
        // Record only now that the prompt is actually on screen; if
        // the process died before this, the version prompts again.
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString("promptedVersion", pendingVersion).apply();
    }

    /** Only runs after the user confirms the prompt: install the
     *  bytes downloaded during the check (no second download, so the
     *  prompted version is the installed version), re-check
     *  monotonicity, swap the cache, reload. No follow-up version
     *  check is triggered afterwards. */
    private void downloadAndInstallUpdate(final boolean force) {
        synchronized (this) {
            if (hotCheckRunning) return;
            hotCheckRunning = true;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean ok = false;
                try {
                    byte[] remote = pendingPage != null
                            ? pendingPage : fetchRemotePage();
                    pendingPage = null;
                    byte[] cached = readFileBytes(currentPageFile());
                    if (!destroyed && remote != null
                            && (!isValidPage(cached)
                                || pageVersion(remote) > pageVersion(cached))
                            && installPage(remote)) {
                        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                                .putLong("lastHotCheckMs",
                                        System.currentTimeMillis()).apply();
                        ok = true;
                    }
                } catch (Throwable ignored) {}
                synchronized (MainActivity.this) {
                    hotCheckRunning = false;
                }
                if (ok) {
                    toast("网页已更新到 v" + pendingVersion);
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (webView == null) return;
                            if (showingPlaceholder) {
                                loadCachedOrPlaceholder();
                            } else {
                                webView.reload();
                            }
                        }
                    });
                } else {
                    toast("下载失败，已保留当前版本");
                    if (force) reportUpdateResult("failed");
                }
            }
        }, "kotiya-hot-download").start();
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

    /** Fetch and validate the online page; null on any failure.
     *  Each source's page must match the sha256 manifest from the
     *  other source (fail closed: no manifest, no update). */
    private byte[] fetchRemotePage() {
        for (int i = 0; i < HOT_UPDATE_URLS.length; i++) {
            byte[] bytes = fetchPageFrom(HOT_UPDATE_URLS[i]);
            if (bytes != null && verifyAgainstManifest(bytes, 1 - i)) {
                return bytes;
            }
        }
        return null;
    }

    private boolean verifyAgainstManifest(byte[] page, int manifestIdx) {
        byte[] raw = fetchBytes(MANIFEST_URLS[manifestIdx], 64 * 1024,
                "application/json");
        if (raw == null) return false;
        String json = new String(raw, StandardCharsets.UTF_8);
        String wantHash = jsonField(json, "sha256");
        String wantVersion = jsonField(json, "version");
        if (wantHash.isEmpty() || wantVersion.isEmpty()) return false;
        String head = new String(page, 0,
                Math.min(page.length, 8192), StandardCharsets.UTF_8);
        if (!wantVersion.equals(metaContent(head, "kotiya-page"))) {
            return false;
        }
        return wantHash.equalsIgnoreCase(sha256Hex(page));
    }

    private static String jsonField(String json, String name) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
            "\"" + name + "\"\\s*:\\s*\"([^\"]*)\"").matcher(json);
        return m.find() ? m.group(1) : "";
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            byte[] digest = java.security.MessageDigest
                    .getInstance("SHA-256").digest(bytes);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean isAllowedUrl(URL url) {
        if (!"https".equals(url.getProtocol())) return false;
        for (String host : ALLOWED_HOSTS) {
            if (host.equalsIgnoreCase(url.getHost())) return true;
        }
        return false;
    }

    private byte[] fetchPageFrom(String url) {
        byte[] bytes = fetchBytes(url, MAX_PAGE_BYTES, "text/html");
        return isValidPage(bytes) ? bytes : null;
    }

    /** UA version comes from the installed package, never a literal:
     *  a hardcoded copy is exactly how 1.10.17 survived into 1.10.18. */
    private String userAgent() {
        if (cachedUserAgent == null) {
            String version = "unknown";
            try {
                version = getPackageManager()
                        .getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception ignored) {}
            cachedUserAgent = "KotiyaKoi/" + version + " (Android)";
        }
        return cachedUserAgent;
    }

    /** GET with manual redirect handling: every hop (and the final
     *  URL) must stay https on an allowlisted host. */
    private byte[] fetchBytes(String url, int maxBytes, String accept) {
        String current = url;
        for (int hop = 0; hop <= 3; hop++) {
            HttpsURLConnection conn = null;
            try {
                URL target = new URL(current);
                if (!isAllowedUrl(target)) return null;
                conn = (HttpsURLConnection) target.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setRequestProperty("Cache-Control", "no-cache");
                conn.setRequestProperty("Accept", accept);
                conn.setRequestProperty("User-Agent", userAgent());
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303
                        || code == 307 || code == 308) {
                    String location = conn.getHeaderField("Location");
                    if (location == null) return null;
                    current = new URL(target, location).toString();
                    continue;
                }
                if (code != HttpsURLConnection.HTTP_OK) return null;
                if (!isAllowedUrl(conn.getURL())) return null;
                String type = conn.getContentType();
                if (type != null
                        && !type.toLowerCase().contains("text/html")
                        && !type.toLowerCase().contains("text/plain")
                        && !type.toLowerCase().contains("application/json")) {
                    return null;
                }
                InputStream in = conn.getInputStream();
                try {
                    return readAll(in, maxBytes);
                } finally {
                    in.close();
                }
            } catch (Exception e) {
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    // ---------------------------------------------------------------
    // Downloads triggered by the page
    // ---------------------------------------------------------------

    private void handleDownload(String url, String userAgent,
            String contentDisposition, String mimeType) {
        if (url == null) return;
        if (url.startsWith("https://")) {
            try {
                String filename = URLUtil.guessFileName(
                        url, contentDisposition, mimeType)
                        .replaceAll("[\\\\/:*?\"<>|]", "_");
                if (filename.isEmpty() || filename.startsWith("."))
                    filename = "kotiya-download";
                DownloadManager.Request request =
                        new DownloadManager.Request(Uri.parse(url));
                if (mimeType != null) request.setMimeType(mimeType);
                if (userAgent != null) {
                    request.addRequestHeader("User-Agent", userAgent);
                }
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) request.addRequestHeader("Cookie", cookie);
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS, filename);
                DownloadManager manager = (DownloadManager)
                        getSystemService(DOWNLOAD_SERVICE);
                manager.enqueue(request);
                toast("已开始下载：" + filename);
            } catch (Exception e) {
                toast("下载失败：" + e.getMessage());
            }
        } else if (url.startsWith("http://")) {
            toast("不安全的下载链接已拦截");
        } else if (url.startsWith("data:")) {
            saveDataUrl(url, mimeType);
        } else {
            // blob: URLs only exist inside the page; the shell cannot
            // read them, so say so instead of failing silently.
            toast("该文件由页面内生成，无法直接保存，请在页面内导出或分享");
        }
    }

    private void saveDataUrl(final String url, final String mimeType) {
        // DownloadListener fires on the UI thread; decoding + writing
        // a data: payload there is jank/ANR bait, so hop off it.
        new Thread(new Runnable() {
            @Override public void run() { saveDataUrlSync(url, mimeType); }
        }, "kotiya-data-save").start();
    }

    private void saveDataUrlSync(String url, String mimeType) {
        try {
            int comma = url.indexOf(',');
            if (comma < 0) throw new Exception("bad data url");
            String header = url.substring(5, comma);
            String payload = url.substring(comma + 1);
            String type = mimeType;
            if (type == null && header.contains("/")) {
                type = header.split(";")[0];
            }
            byte[] bytes = header.contains("base64")
                    ? Base64.decode(payload, Base64.DEFAULT)
                    : Uri.decode(payload).getBytes(StandardCharsets.UTF_8);
            String ext = type == null ? null
                    : MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
            String filename = "kotiya-download." + (ext == null ? "bin" : ext);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                toast("当前系统版本不支持直接保存该文件");
                return;
            }
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            if (type != null) values.put(MediaStore.Downloads.MIME_TYPE, type);
            values.put(MediaStore.Downloads.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri dest = getContentResolver().insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (dest == null) throw new Exception("no destination");
            OutputStream out = getContentResolver().openOutputStream(dest);
            try {
                out.write(bytes);
            } finally {
                out.close();
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(dest, done, null, null);
            toast("已保存到下载目录：" + filename);
        } catch (Exception e) {
            toast("保存失败：" + e.getMessage());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode,
            Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST
                && fileChooserCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null
                        && data.getClipData().getItemCount() > 0) {
                    result = new Uri[data.getClipData().getItemCount()];
                    for (int i = 0; i < result.length; i++)
                        result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[] { data.getData() };
                }
            }
            fileChooserCallback.onReceiveValue(result);
            fileChooserCallback = null;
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
        } catch (Exception ignored) {
            // No app can handle this link; stay on the pond.
        }
        return true;
    }

    private void applyInsetsToPage() {
        String js = "document.documentElement.style.setProperty('--top-padding','"
                + topInsetCssPx + "px');"
                + "document.documentElement.style.setProperty('--bottom-padding','"
                + bottomInsetCssPx + "px');"
                + "document.documentElement.style.setProperty('--left-padding','"
                + leftInsetCssPx + "px');"
                + "document.documentElement.style.setProperty('--right-padding','"
                + rightInsetCssPx + "px');";
        // Inset callbacks fire per keyboard-animation frame; only
        // cross into JS when a value actually changed.
        if (js.equals(lastInsetsJs)) return;
        lastInsetsJs = js;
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
        // In PiP the gate video must keep playing; webView.onPause()
        // would freeze exactly what PiP exists to show.
        if (webView != null
                && !(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && isInPictureInPictureMode())) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        super.onStop();
        // Backgrounded and not in PiP: nothing keeps running. No
        // service / foreground task exists in this shell; pausing the
        // WebView (timers + media) is the whole background footprint.
        if (webView != null
                && !(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && isInPictureInPictureMode())) {
            webView.onPause();
        }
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
    protected void onDestroy() {
        // Exit means exit: hot-check/download threads check this flag
        // before prompting, toasting or reloading, and the pending
        // page is dropped instead of installing after the user left.
        destroyed = true;
        gatePlaying = false;
        pendingPage = null;
        if (fileChooserCallback != null) {
            fileChooserCallback.onReceiveValue(null);
            fileChooserCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("KotiyaShell");
            webView.setWebViewClient(null);
            webView.setWebChromeClient(null);
            if (rootView != null) rootView.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
