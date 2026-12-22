import CryptoKit
import SwiftUI
import UIKit
import WebKit
import ActivityKit

struct ContentView: View {
    @State private var progress: Double = 0
    @State private var splashGone = false
    @State private var webShown = false
    @State private var downloading = false
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack {
            KoiWebView(progress: $progress)
                .ignoresSafeArea()
                .opacity(webShown ? 1 : 0)
                .scaleEffect(webShown ? 1 : 1.03)
                .blur(radius: webShown ? 0 : 26)
            // Animated loading bar along the top edge.
            VStack {
                GeometryReader { geo in
                    Capsule()
                        .fill(Color(red: 0.09, green: 0.25, blue: 0.81))
                        .frame(width: geo.size.width * progress, height: 3)
                        .opacity(progress > 0 && progress < 1 ? 1 : 0)
                        .animation(.easeOut(duration: 0.25), value: progress)
                }
                .frame(height: 3)
                Spacer()
            }
            .ignoresSafeArea()
            .allowsHitTesting(false)
            if downloading {
                VStack { Spacer(); Button("取消下载") { NotificationCenter.default.post(name: .init("kotiyaCancelDownload"), object: nil) }
                    .padding(.horizontal, 18).padding(.vertical, 10)
                    .background(.ultraThinMaterial, in: Capsule()) }
                .padding(.bottom, 28)
            }
            if !splashGone {
                SplashView()
                    .transition(.opacity.combined(with: .scale(scale: 1.04)))
                    .allowsHitTesting(false)
            }
        }
        .onChange(of: colorScheme) { scheme in NotificationCenter.default.post(name: .init("kotiyaAppearance"), object: scheme == .dark) }
        .onReceive(NotificationCenter.default.publisher(for: .init("kotiyaDownloading"))) { n in downloading = (n.object as? Bool) ?? false }
        .onAppear {
            // Cross-fade: splash gently scales/fades out while the
            // page fades/scales in, instead of a hard flash.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) {
                withAnimation(.spring(response: 0.75, dampingFraction: 0.9)) {
                    splashGone = true
                    webShown = true
                }
            }
        }
    }
}

/// Launch splash, same choreography as the admin app: icon
/// background, icon zoom-settles, TIYA. drops left-to-right,
/// KO. exits upward, background dissolves into particles,
/// then the whole overlay blurs out into the page.
struct SplashView: View {
    @State private var zoomed = false
    @State private var dropping = false
    @State private var koGone = false
    @State private var scattered = false
    @State private var blurred = false

    private struct Particle: Identifiable {
        let id: Int; let x: Double; let y: Double
        let dx: Double; let dy: Double; let size: Double
    }
    private let particles: [Particle] = {
        var list: [Particle] = []
        for i in 0..<90 {
            let a = Double(i) * 2.39996
            let r = 40.0 + Double((i * 37) % 260)
            list.append(Particle(id: i, x: 0.5 + cos(a) * r / 900.0,
                                 y: 0.5 + sin(a) * r / 900.0,
                                 dx: cos(a) * 90, dy: sin(a) * 90 - 30,
                                 size: 2.0 + Double(i % 4)))
        }
        return list
    }()

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Color(red: 0.137, green: 0.137, blue: 0.137)
                    .ignoresSafeArea()
                    .opacity(scattered ? 0 : 1)
                ForEach(particles) { pt in
                    Circle()
                        .fill(Color(red: 1, green: 0.54, blue: 0.54))
                        .frame(width: pt.size, height: pt.size)
                        .position(x: geo.size.width * pt.x
                                    + (scattered ? pt.dx : 0),
                                  y: geo.size.height * pt.y
                                    + (scattered ? pt.dy : 0))
                        .opacity(scattered ? 0 : 0.85)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text("KO.")
                        .font(.system(size: 72, weight: .black))
                        .foregroundStyle(Color(red: 0.95, green: 0.95,
                                               blue: 0.95))
                        .offset(y: koGone ? -420 : 0)
                        .opacity(koGone ? 0 : 1)
                    HStack(spacing: 0) {
                        ForEach(Array("TIYA.").indices, id: \.self) { i in
                            Text(String(Array("TIYA.")[i]))
                                .font(.system(size: 72, weight: .black))
                                .foregroundStyle(
                                    Color(red: 1, green: 0.54, blue: 0.54))
                                .offset(y: dropping ? 520 : 0)
                                .opacity(dropping ? 0 : 1)
                                .animation(
                                    .easeIn(duration: 0.42)
                                        .delay(Double(i) * 0.06),
                                    value: dropping)
                        }
                    }
                }
                .scaleEffect((zoomed ? 1 : 0.55) * (UIDevice.current.userInterfaceIdiom == .pad ? 1.6 : 1))
                .opacity(zoomed ? 1 : 0)
            }
            .blur(radius: blurred ? 18 : 0)
            .opacity(blurred ? 0 : 1)
        }
        
        .onAppear {
            withAnimation(.spring(response: 0.45, dampingFraction: 0.72)) {
                zoomed = true
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
                dropping = true
                withAnimation(.easeIn(duration: 0.45)) { koGone = true }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.15) {
                withAnimation(.easeOut(duration: 0.6)) { scattered = true }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                withAnimation(.easeInOut(duration: 0.4)) { blurred = true }
            }
        }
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
    @Binding var progress: Double
    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.allowsPictureInPictureMediaPlayback = true
        configuration.userContentController.add(
            context.coordinator, name: "kotiya")
        // Study area ships inside the app: rewrite its script
        // loads to the bundled copy so it works offline.
        if let ankiDir = Bundle.main.resourceURL?
            .appendingPathComponent("kotiya-anki").absoluteString {
            let js = """
            (function(){var B='\(ankiDir)';
            var orig=Node.prototype.appendChild;
            Node.prototype.appendChild=function(n){
              if(n&&n.tagName==='SCRIPT'&&n.src&&
                 n.src.indexOf('kotiya-anki/')>=0){
                n.src=B+n.src.split('kotiya-anki/')[1];}
              return orig.call(this,n);};})();
            """
            configuration.userContentController.addUserScript(
                WKUserScript(source: js,
                             injectionTime: .atDocumentStart,
                             forMainFrameOnly: true))
        }

        // Follow system light/dark: stored manual theme must not
        // override the device appearance in the app.
        let themeJS = "(function(){try{var k='kotiya-settings';var o=JSON.parse(localStorage.getItem(k)||'{}');o.theme='auto';localStorage.setItem(k,JSON.stringify(o));}catch(e){}})();"
        configuration.userContentController.addUserScript(
            WKUserScript(source: themeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Keep the app cache small: drop HTTP/disk caches each
        // launch (login and study data live in local storage,
        // which is untouched).
        WKWebsiteDataStore.default().removeData(
            ofTypes: [WKWebsiteDataTypeDiskCache,
                      WKWebsiteDataTypeMemoryCache,
                      ],
            modifiedSince: .distantPast) {}
        let webView = WKWebView(frame: .zero, configuration: configuration)
        context.coordinator.webViewRef = webView
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground

        context.coordinator.onProgress = { value in
            DispatchQueue.main.async { progress = value }
        }
        context.coordinator.attach(to: webView)

        if let pageURL = HotUpdate.prepareInitialPageURL() {
            // Load with an https base URL so embedded YouTube
            // players send Referer: https://kotiya.kz.ci/
            // (Google refuses playback without it).
            if let html = try? String(contentsOf: pageURL,
                                      encoding: .utf8) {
                webView.loadHTMLString(
                    html, baseURL: URL(string: "https://kotiya.kz.ci/"))
            } else {
                webView.loadFileURL(
                    pageURL,
                    allowingReadAccessTo: pageURL.deletingLastPathComponent()
                )
            }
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

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate,
        UIGestureRecognizerDelegate, WKScriptMessageHandler
    {
        private weak var webView: WKWebView?
        private let launchTime = Date()
        private var userInteracted = false
        private var hotReloadApplied = false
        private var foregroundObserver: NSObjectProtocol?
        private var progressObservation: NSKeyValueObservation?
        var onProgress: ((Double) -> Void)?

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

            progressObservation = webView.observe(
                \.estimatedProgress, options: [.new]
            ) { [weak self] view, _ in
                self?.onProgress?(view.estimatedProgress)
            }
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

        func reloadPage() {
            guard let webView = webView,
                let pageURL = HotUpdate.prepareInitialPageURL(),
                let html = try? String(contentsOf: pageURL,
                                       encoding: .utf8)
            else { webView?.reload(); return }
            webView.loadHTMLString(
                html, baseURL: URL(string: "https://kotiya.kz.ci/"))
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
            HotUpdate.check(force: force) { [weak self] status, version, changelog in
                guard let self = self else { return }
                if force {
                    let esc = { (v: String) in
                        v.replacingOccurrences(of: "\\", with: "\\\\")
                         .replacingOccurrences(of: "'", with: "\\'")
                         .replacingOccurrences(of: "\n", with: " ")
                    }
                    self.webView?.evaluateJavaScript(
                        "window.__kotiyaUpdateResult && __kotiyaUpdateResult('"
                            + status + "','" + esc(version) + "','"
                            + esc(changelog) + "')")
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
                    self.reloadPage()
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
            if navigationAction.shouldPerformDownload {
                decisionHandler(.download)
                return
            }
            // Local files and in-page (hash) navigation stay inside.
            // The page itself loads with an https base URL; let
            // that initial navigation stay in the web view.
            if url.host == "kotiya.kz.ci" {
                decisionHandler(.allow)
                return
            }
            if url.isFileURL || url.scheme == "about" || url.scheme == "data" || url.scheme == "blob" {
                decisionHandler(.allow)
                return
            }
            // Everything else (https links, tg:, mailto:, ...) opens externally.
            decisionHandler(.cancel)
            UIApplication.shared.open(url)
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if navigationResponse.canShowMIMEType { decisionHandler(.allow) } else { decisionHandler(.download) }
        }
        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
        var downloadActivityAny: Any?
        var downloadURL: URL?
        var downloadObservation: NSKeyValueObservation?
        var activeDownload: WKDownload?
        var cancelObserver: NSObjectProtocol?
        var appearanceObserver: NSObjectProtocol?
        weak var webViewRef: WKWebView? {
            didSet { if appearanceObserver == nil { appearanceObserver = NotificationCenter.default.addObserver(forName: .init("kotiyaAppearance"), object: nil, queue: .main) { [weak self] n in let dark = (n.object as? Bool) ?? false; self?.webViewRef?.evaluateJavaScript("window.__kotiyaSystemDark=\(dark);document.documentElement.setAttribute('data-theme','\(dark ? "dark" : "light")');if(typeof applySettings==='function')applySettings();") } } }
        }
        var lastReportedProgress: Double = -1
        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let dest = dir.appendingPathComponent(suggestedFilename)
            try? FileManager.default.removeItem(at: dest)
            downloadURL = dest
            if #available(iOS 16.1, *) {
                downloadActivityAny = try? Activity.request(attributes: DownloadAttributes(title: "下载"), contentState: .init(progress: 0, fileName: suggestedFilename))
            }
            activeDownload = download; NotificationCenter.default.post(name: .init("kotiyaDownloading"), object: true)
            if cancelObserver == nil { cancelObserver = NotificationCenter.default.addObserver(forName: .init("kotiyaCancelDownload"), object: nil, queue: .main) { [weak self] _ in self?.activeDownload?.cancel { _ in } } }
            downloadObservation = download.progress.observe(\.fractionCompleted) { [weak self] prog, _ in
                guard let self, #available(iOS 16.1, *) else { return }
                guard prog.fractionCompleted - self.lastReportedProgress >= 0.01 || prog.fractionCompleted >= 1 else { return }
                self.lastReportedProgress = prog.fractionCompleted
                Task { await (self.downloadActivityAny as? Activity<DownloadAttributes>)?.update(using: .init(progress: prog.fractionCompleted, fileName: suggestedFilename)) }
            }
            completionHandler(dest)
        }
        func downloadDidFinish(_ download: WKDownload) {
            downloadObservation?.invalidate(); downloadObservation = nil; lastReportedProgress = -1; activeDownload = nil; NotificationCenter.default.post(name: .init("kotiyaDownloading"), object: false)
            Task { if #available(iOS 16.1, *) { await (downloadActivityAny as? Activity<DownloadAttributes>)?.end(dismissalPolicy: .immediate) } }
            if let url = downloadURL {
                let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?.windows.first?.rootViewController?.present(vc, animated: true)
            }
        }
        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            downloadObservation?.invalidate(); downloadObservation = nil; lastReportedProgress = -1; activeDownload = nil; NotificationCenter.default.post(name: .init("kotiyaDownloading"), object: false)
            // Cancelled/failed: remove partial file, leave nothing local.
            if let url = downloadURL { try? FileManager.default.removeItem(at: url) }
            Task { if #available(iOS 16.1, *) { await (downloadActivityAny as? Activity<DownloadAttributes>)?.end(dismissalPolicy: .immediate) } }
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
    private static let pageURLs = [
        URL(string: "https://kotiya.kz.ci/")!,
        // Mainland-reachable mirror of the same file on main.
        URL(string: "https://cdn.jsdelivr.net/gh/kotiyaNH/kotiya@main/index.html")!,
    ]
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

    /// Parse kotiya-page marker "2026-12-22.254" into a comparable
    /// Int (yyyymmdd * 100000 + n); -1 when absent.
    private static func pageVersion(_ data: Data) -> Int {
        guard let head = String(data: data.prefix(4096), encoding: .utf8) else { return -1 }
        func grab(_ pattern: String, _ group: Int) -> Int? {
            guard let re = try? NSRegularExpression(pattern: pattern),
                let m = re.firstMatch(in: head, range: NSRange(head.startIndex..., in: head)),
                m.numberOfRanges > group,
                let r = Range(m.range(at: group), in: head)
            else { return nil }
            return Int(head[r])
        }
        if let total = grab("kotiya-page\" content=\"\\d+\\.\\d+\\.\\d+\\.(\\d+)\"", 1) {
            return 100000000 + total
        }
        return grab("kotiya-page\" content=\"\\d{4}-\\d{2}-\\d{2}\\.(\\d+)\"", 1) ?? -1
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
                    pageVersion(bundledData) >= pageVersion(cached),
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

    private static func metaContent(_ html: String, _ name: String) -> String {
        let pattern = "name=\"" + name + "\" content=\"([^\"]*)\""
        guard let re = try? NSRegularExpression(pattern: pattern),
            let m = re.firstMatch(in: html,
                range: NSRange(html.startIndex..., in: html)),
            let r = Range(m.range(at: 1), in: html)
        else { return "" }
        return String(html[r])
    }

    /// Throttled update check. Calls back on the main queue with
    /// `true` only when a new page was actually installed.
    static func check(force: Bool = false, sourceIndex: Int = 0,
                      completion: @escaping (String, String, String) -> Void) {
        let defaults = UserDefaults.standard
        let now = Date().timeIntervalSince1970
        let last = defaults.double(forKey: "lastHotCheck")
        guard force || now - last >= throttle else {
            completion("latest", "", "")
            return
        }

        var request = URLRequest(
            url: pageURLs[min(sourceIndex, pageURLs.count - 1)], cachePolicy: .reloadIgnoringLocalCacheData,
            timeoutInterval: 15)
        request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        request.setValue("text/html", forHTTPHeaderField: "Accept")
        request.setValue("KotiyaKoi/1.4.2 (iOS)", forHTTPHeaderField: "User-Agent")

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 25
        let session = URLSession(configuration: config)
        session.dataTask(with: request) { data, response, _ in
            var status = "failed"
            var version = ""
            var changelog = ""
            if let http = response as? HTTPURLResponse,
                http.statusCode == 200,
                (http.mimeType ?? "text/html") == "text/html",
                let data = data, isValidPage(data)
            {
                if let html = String(data: data, encoding: .utf8) {
                    version = metaContent(html, "kotiya-page")
                    changelog = metaContent(html, "kotiya-changelog")
                }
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
            if status == "failed", sourceIndex + 1 < pageURLs.count {
                check(force: force, sourceIndex: sourceIndex + 1,
                      completion: completion)
                return
            }
            DispatchQueue.main.async { completion(status, version, changelog) }
        }.resume()
    }
}
