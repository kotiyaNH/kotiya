import CryptoKit
import SwiftUI
import UIKit
import WebKit

struct ContentView: View {
    var body: some View {
        KoiWebView()
            .ignoresSafeArea()
    }
}

/// Loads the single-file website (`index.html`, copied from the
/// repository root into the bundle by CI) so the koi pond works fully
/// offline. Links to http(s) pages and other apps are handed to the
/// system instead of navigating away from the local page.
///
/// Hot update: the page itself can update over the network without
/// reinstalling the app. On launch (and on returning to the
/// foreground, throttled) the shell downloads https://kotiya.kz.ci/ ,
/// validates it (HTTPS, size cap, kotiya-app marker), and atomically
/// swaps it into the app-private cache, keeping the previous copy as
/// a fallback. A fresh download is applied immediately only if the
/// user has not interacted yet; otherwise it takes effect on the next
/// launch, so nobody is interrupted mid-use. Offline or invalid
/// downloads keep the cached copy, and if that is unusable the
/// bundled copy is used. Only the web content hot-updates; native
/// shell changes still need a new IPA.
struct KoiWebView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.userContentController.add(
            context.coordinator, name: "kotiya")

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground

        context.coordinator.attach(to: webView)

        if let pageURL = HotUpdate.prepareInitialPageURL() {
            webView.loadFileURL(
                pageURL,
                allowingReadAccessTo: pageURL.deletingLastPathComponent()
            )
        } else {
            webView.loadHTMLString(
                "<html><body style=\"font-family:-apple-system;text-align:center;padding-top:40vh\">index.html 未打包进 App</body></html>",
                baseURL: nil
            )
        }
        context.coordinator.checkForHotUpdate()
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate,
        UIGestureRecognizerDelegate, WKScriptMessageHandler
    {
        private weak var webView: WKWebView?
        private let launchTime = Date()
        private var userInteracted = false
        private var hotReloadApplied = false
        private var foregroundObserver: NSObjectProtocol?

        func attach(to webView: WKWebView) {
            self.webView = webView
            // Notice the first touch/scroll without stealing it, so a
            // hot update never reloads the page from under the user.
            let tap = UITapGestureRecognizer(
                target: self, action: #selector(markInteracted))
            tap.cancelsTouchesInView = false
            tap.delegate = self
            webView.addGestureRecognizer(tap)
            webView.scrollView.panGestureRecognizer.addTarget(
                self, action: #selector(markInteracted))

            foregroundObserver = NotificationCenter.default.addObserver(
                forName: UIApplication.willEnterForegroundNotification,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                self?.checkForHotUpdate()
            }
        }

        deinit {
            if let foregroundObserver = foregroundObserver {
                NotificationCenter.default.removeObserver(foregroundObserver)
            }
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            if (message.body as? String) == "checkUpdate" {
                checkForHotUpdate(force: true)
            }
        }

        @objc private func markInteracted() {
            userInteracted = true
        }

        func gestureRecognizer(
            _ gestureRecognizer: UIGestureRecognizer,
            shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
        ) -> Bool {
            true
        }

        func checkForHotUpdate(force: Bool = false) {
            HotUpdate.check(force: force) { [weak self] status in
                guard let self = self else { return }
                if force {
                    self.webView?.evaluateJavaScript(
                        "window.__kotiyaUpdateResult && __kotiyaUpdateResult('"
                            + status + "')")
                    return
                }
                guard status == "updated" else { return }
                // Apply immediately only during the quiet startup
                // window; if the user is already using the page, the
                // new copy takes effect on the next launch instead.
                let quietStartup = !self.userInteracted
                    && !self.hotReloadApplied
                    && Date().timeIntervalSince(self.launchTime) < 20
                if quietStartup {
                    self.hotReloadApplied = true
                    self.webView?.reload()
                }
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            // Local files and in-page (hash) navigation stay inside.
            if url.isFileURL || url.scheme == "about" || url.scheme == "data" || url.scheme == "blob" {
                decisionHandler(.allow)
                return
            }
            // Everything else (https links, tg:, mailto:, ...) opens externally.
            decisionHandler(.cancel)
            UIApplication.shared.open(url)
        }

        // target="_blank" links: open externally instead of dropping them.
        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url, !url.isFileURL {
                UIApplication.shared.open(url)
            }
            return nil
        }
    }
}

/// Downloads, validates and caches hot-updated copies of index.html.
/// Mirrors the Android shell's behaviour.
enum HotUpdate {
    private static let pageURL = URL(string: "https://kotiya.kz.ci/")!
    private static let maxPageBytes = 2 * 1024 * 1024
    private static let minPageBytes = 10 * 1024
    private static let throttle: TimeInterval = 5 * 60

    private static var cacheDir: URL? {
        guard let base = FileManager.default.urls(
            for: .applicationSupportDirectory, in: .userDomainMask).first
        else { return nil }
        let dir = base.appendingPathComponent("hotupdate", isDirectory: true)
        try? FileManager.default.createDirectory(
            at: dir, withIntermediateDirectories: true)
        return dir
    }

    private static var currentFile: URL? {
        cacheDir?.appendingPathComponent("index.html")
    }

    private static var previousFile: URL? {
        cacheDir?.appendingPathComponent("index.prev.html")
    }

    private static var bundledFile: URL? {
        Bundle.main.url(forResource: "index", withExtension: "html")
    }

    /// A page is only trusted if it carries the kotiya-app marker
    /// that index.html ships in its <head> (guards against error
    /// pages, captive portals and hijacked responses being cached).
    private static func isValidPage(_ data: Data?) -> Bool {
        guard let data = data,
            data.count >= minPageBytes, data.count <= maxPageBytes,
            let html = String(data: data, encoding: .utf8)
        else { return false }
        let head = html.prefix(4096).lowercased()
        guard head.contains("<!doctype html") else { return false }
        guard html.contains("name=\"kotiya-app\"") else { return false }
        guard html.contains("data-kotiya-app=\"koi-pond\"") else { return false }
        return html.suffix(512).lowercased().contains("</html>")
    }

    private static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// Swap in a validated new page, keeping the old one as fallback.
    /// `Data.write(.atomic)` writes via a temp file + rename, so a
    /// crash mid-write never leaves a half-written page behind.
    @discardableResult
    private static func install(_ data: Data) -> Bool {
        guard let current = currentFile else { return false }
        if let previous = previousFile,
            let old = try? Data(contentsOf: current), isValidPage(old)
        {
            try? old.write(to: previous, options: [.atomic])
        }
        do {
            try data.write(to: current, options: [.atomic])
            return true
        } catch {
            return false
        }
    }

    /// Decide what to load at startup: cached hot-updated page if it
    /// is valid (a freshly upgraded app's bundled page wins over a
    /// stale cache), else the previous copy, else the bundled copy
    /// copied into the cache so the file origin (and therefore
    /// localStorage) stays stable across hot updates.
    static func prepareInitialPageURL() -> URL? {
        let defaults = UserDefaults.standard
        let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""
        let seenBuild = defaults.string(forKey: "seenBuild") ?? ""

        if let current = currentFile,
            let cached = try? Data(contentsOf: current), isValidPage(cached)
        {
            if seenBuild != build {
                if let bundled = bundledFile,
                    let bundledData = try? Data(contentsOf: bundled),
                    isValidPage(bundledData),
                    sha256Hex(bundledData) != sha256Hex(cached)
                {
                    install(bundledData)
                }
                defaults.set(build, forKey: "seenBuild")
            }
            return current
        }
        if let previous = previousFile,
            let previousData = try? Data(contentsOf: previous),
            isValidPage(previousData), install(previousData)
        {
            defaults.set(build, forKey: "seenBuild")
            return currentFile
        }
        if let bundled = bundledFile,
            let bundledData = try? Data(contentsOf: bundled),
            isValidPage(bundledData), install(bundledData)
        {
            defaults.set(build, forKey: "seenBuild")
            return currentFile
        }
        return bundledFile
    }

    /// Throttled update check. Calls back on the main queue with
    /// `true` only when a new page was actually installed.
    static func check(force: Bool = false,
                      completion: @escaping (String) -> Void) {
        let defaults = UserDefaults.standard
        let now = Date().timeIntervalSince1970
        let last = defaults.double(forKey: "lastHotCheck")
        guard force || now - last >= throttle else {
            completion("latest")
            return
        }

        var request = URLRequest(
            url: pageURL, cachePolicy: .reloadIgnoringLocalCacheData,
            timeoutInterval: 8)
        request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        request.setValue("text/html", forHTTPHeaderField: "Accept")
        request.setValue("KotiyaKoi/1.4.2 (iOS)", forHTTPHeaderField: "User-Agent")

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 15
        let session = URLSession(configuration: config)
        session.dataTask(with: request) { data, response, _ in
            var status = "failed"
            if let http = response as? HTTPURLResponse,
                http.statusCode == 200,
                (http.mimeType ?? "text/html") == "text/html",
                let data = data, isValidPage(data)
            {
                // Only a successful check starts the throttle window.
                defaults.set(Date().timeIntervalSince1970,
                             forKey: "lastHotCheck")
                let cached = currentFile.flatMap { try? Data(contentsOf: $0) }
                if let cached = cached, sha256Hex(data) == sha256Hex(cached) {
                    status = "latest"
                } else if install(data) {
                    status = "updated"
                }
            }
            DispatchQueue.main.async { completion(status) }
        }.resume()
    }
}
