import SwiftUI
import UIKit
import WebKit
import ActivityKit
import CryptoKit

struct ContentView: View {
    @State private var progress: Double = 0
    @State private var splashGone = false
    @State private var webShown = false
    @State private var downloading = false
    @State private var splashMinElapsed = false
    @State private var splashDeadline = Date.distantFuture

    private func maybeFinishSplash() {
        guard !splashGone, splashMinElapsed else { return }
        if progress >= 0.99 || Date() >= splashDeadline { finishSplash() }
    }
    private func finishSplash() {
        guard !splashGone else { return }
        withAnimation(.spring(response: 0.65, dampingFraction: 0.92)) {
            splashGone = true
            webShown = true
        }
    }
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack {
            KoiWebView(progress: $progress)
                .ignoresSafeArea()
                .opacity(webShown ? 1 : 0)
                .scaleEffect(webShown ? 1 : 1.03)
                .blur(radius: webShown ? 0 : 26)
            // Native fixed top blur: real material over the status-bar
            // area, gradient-masked so content scrolls under it with
            // no hard edge. Height = safe area + fade tail.
            GeometryReader { geo in
                VStack(spacing: 0) {
                    Rectangle()
                        .fill(.ultraThinMaterial)
                        .frame(height: geo.safeAreaInsets.top + 28)
                        .mask(LinearGradient(
                            colors: [.black, .black, .clear],
                            startPoint: .top, endPoint: .bottom))
                    Spacer()
                }
                .ignoresSafeArea()
            }
            .allowsHitTesting(false)
            // Animated loading bar along the top edge.
            VStack {
                GeometryReader { geo in
                    Capsule()
                        .fill(Color(red: 0.77, green: 0.63, blue: 0.42))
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
                    .onTapGesture { finishSplash() }
            }
        }
        .onChange(of: colorScheme) { scheme in NotificationCenter.default.post(name: .init("kotiyaAppearance"), object: scheme == .dark) }
        .onReceive(NotificationCenter.default.publisher(for: .init("kotiyaDownloading"))) { n in downloading = (n.object as? Bool) ?? false }
        .onAppear {
            // Reveal only once the page is actually there (or after a
            // hard cap), so the splash never dissolves into a blank
            // white web view. Tap skips instantly (interruptible).
            splashDeadline = Date().addingTimeInterval(3.5)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.7) {
                splashMinElapsed = true
                maybeFinishSplash()
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) {
                finishSplash()
            }
        }
        .onChange(of: progress) { _ in maybeFinishSplash() }
    }
}

/// Launch splash v2 (approved preview): diagonal light sweep,
/// KOTIYA letters decrypt from blur/glyphs one by one (KO paper,
/// TIYA gold), tracking settles, gold seal dot lands, then the
/// whole mark lifts and fades into the page. No particles.
struct SplashView: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var sweep = false
    @State private var revealed = 0
    @State private var settled = false
    @State private var sealed = false
    @State private var lifting = false
    private let glyphs = ["K#", "0/", "T%", "1@", "Y&", "A*"]
    private let letters = Array("KOTIYA")

    var body: some View {
        GeometryReader { geo in
            ZStack {
                (scheme == .dark ? Color(red: 0.102, green: 0.102, blue: 0.102)
                                 : Color(red: 0.910, green: 0.898, blue: 0.882))
                    .ignoresSafeArea()
                // Diagonal light sweep across the empty field.
                LinearGradient(colors: [.clear,
                    (scheme == .dark ? Color.white.opacity(0.14)
                                     : Color(red: 0.61, green: 0.45, blue: 0.28).opacity(0.16)),
                    .clear],
                    startPoint: .topLeading, endPoint: .bottomTrailing)
                    .frame(width: geo.size.width * 0.55)
                    .rotationEffect(.degrees(18))
                    .offset(x: sweep ? geo.size.width * 0.85 : -geo.size.width * 0.85)
                    .opacity(sweep ? 0 : 1)
                    .allowsHitTesting(false)
                VStack(spacing: 22) {
                    HStack(spacing: settled ? 2 : 14) {
                        ForEach(letters.indices, id: \.self) { i in
                            Text(revealed > i ? String(letters[i]) : glyphs[i])
                                .font(.system(size: UIDevice.current.userInterfaceIdiom == .pad ? 84 : 56,
                                              weight: .black, design: .monospaced))
                                .foregroundStyle(i < 2
                                    ? (scheme == .dark ? Color(red: 0.92, green: 0.91, blue: 0.88)
                                                       : Color(red: 0.08, green: 0.09, blue: 0.08))
                                    : (scheme == .dark ? Color(red: 0.77, green: 0.63, blue: 0.42)
                                                       : Color(red: 0.61, green: 0.45, blue: 0.28)))
                                .blur(radius: revealed > i ? 0 : 7)
                                .opacity(revealed > i ? 1 : 0.45)
                        }
                    }
                    Circle()
                        .fill(scheme == .dark ? Color(red: 0.77, green: 0.63, blue: 0.42)
                                              : Color(red: 0.61, green: 0.45, blue: 0.28))
                        .frame(width: 9, height: 9)
                        .scaleEffect(sealed ? 1 : 2.6)
                        .opacity(sealed ? 1 : 0)
                }
                .offset(y: lifting ? -26 : 0)
                .opacity(lifting ? 0 : 1)
            }
        }
        .onAppear {
            if reduceMotion { revealed = 6; settled = true; sealed = true; return }
            withAnimation(.easeInOut(duration: 0.85)) { sweep = true }
            for i in 0..<6 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.18 + Double(i) * 0.13) {
                    withAnimation(.easeOut(duration: 0.28)) { revealed = i + 1 }
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.05) {
                withAnimation(.easeInOut(duration: 0.4)) { settled = true }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.28) {
                withAnimation(.spring(response: 0.32, dampingFraction: 0.8)) { sealed = true }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.55) {
                withAnimation(.easeIn(duration: 0.35)) { lifting = true }
            }
        }
    }
}

/// Loads the single-file website. The page is NOT bundled in the app:
/// first launch downloads https://kotiya.kz.ci/ into the app-private
/// cache, later launches load the cache first and check the online
/// version in the background (throttled to 5 minutes). A newer online
/// page only prompts; it is downloaded and swapped in after the user
/// confirms, never silently, and a version is prompted at most once.
/// With no cache and no network an explicit retry page is shown.
/// Links to http(s) pages and other apps are handed to the system.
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
        let themeJS = "(function(){try{var k='kotiya-settings';var o=JSON.parse(localStorage.getItem(k)||'{}');if(!o.theme){o.theme='auto';localStorage.setItem(k,JSON.stringify(o));}}catch(e){}})();"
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
        let archiveBg = UIColor { trait in
            trait.userInterfaceStyle == .dark
                ? UIColor(red: 0.102, green: 0.102, blue: 0.102, alpha: 1)
                : UIColor(red: 0.910, green: 0.898, blue: 0.882, alpha: 1)
        }
        webView.backgroundColor = archiveBg
        webView.scrollView.backgroundColor = archiveBg

        context.coordinator.onProgress = { value in
            DispatchQueue.main.async { progress = value }
        }
        context.coordinator.attach(to: webView)

        if let pageURL = HotUpdate.cachedPageURL() {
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
            webView.loadHTMLString(HotUpdate.offlineHTML, baseURL: nil)
        }
        context.coordinator.checkForHotUpdate()
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate,
        WKScriptMessageHandler
    {
        private weak var webView: WKWebView?
        private var updatePromptShowing = false
        private var foregroundObserver: NSObjectProtocol?
        private var progressObservation: NSKeyValueObservation?
        var onProgress: ((Double) -> Void)?

        func attach(to webView: WKWebView) {
            self.webView = webView
            progressObservation = webView.observe(
                \.estimatedProgress, options: [.new]
            ) { [weak self] view, _ in
                self?.onProgress?(view.estimatedProgress)
            }
            routeObserver = NotificationCenter.default.addObserver(
                forName: .init("kotiyaRoute"), object: nil, queue: .main
            ) { [weak self] n in
                if let route = n.object as? String {
                    self?.applyRoute(route)
                }
            }
            if let pending = AppDelegate.pendingRoute {
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                    [weak self] in self?.applyRoute(pending)
                }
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
            if let cancelObserver = cancelObserver {
                NotificationCenter.default.removeObserver(cancelObserver)
            }
            if let routeObserver = routeObserver {
                NotificationCenter.default.removeObserver(routeObserver)
            }
            if let appearanceObserver = appearanceObserver {
                NotificationCenter.default.removeObserver(appearanceObserver)
            }
            progressObservation?.invalidate()
            downloadObservation?.invalidate()
            webView?.configuration.userContentController
                .removeScriptMessageHandler(forName: "kotiya")
        }

        func applyRoute(_ route: String) {
            AppDelegate.pendingRoute = nil
            webView?.evaluateJavaScript(
                "location.hash='\(route)'")
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.frameInfo.isMainFrame else { return }
            if (message.body as? String) == "checkUpdate" {
                checkForHotUpdate(force: true)
            } else if (message.body as? String) == "retryLoad" {
                if HotUpdate.cachedPageURL() != nil {
                    reloadPage()
                } else {
                    checkForHotUpdate(force: true)
                }
            }
        }

        func reloadPage() {
            guard let webView = webView else { return }
            if let pageURL = HotUpdate.cachedPageURL(),
                let html = try? String(contentsOf: pageURL, encoding: .utf8)
            {
                webView.loadHTMLString(
                    html, baseURL: URL(string: "https://kotiya.kz.ci/"))
            } else {
                webView.loadHTMLString(HotUpdate.offlineHTML, baseURL: nil)
            }
        }

        private func reportToPage(_ status: String, _ version: String,
                                  _ changelog: String) {
            let esc = { (v: String) in
                v.replacingOccurrences(of: "\\", with: "\\\\")
                 .replacingOccurrences(of: "'", with: "\\'")
                 .replacingOccurrences(of: "\n", with: " ")
            }
            webView?.evaluateJavaScript(
                "window.__kotiyaUpdateResult && __kotiyaUpdateResult('"
                    + status + "','" + esc(version) + "','"
                    + esc(changelog) + "')")
        }

        private func topViewController() -> UIViewController? {
            var vc = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }.first?
                .windows.first?.rootViewController
            while let presented = vc?.presentedViewController {
                vc = presented
            }
            return vc
        }

        func checkForHotUpdate(force: Bool = false) {
            HotUpdate.check(force: force) { [weak self] status, version, changelog in
                guard let self = self else { return }
                switch status {
                case "installedFirst":
                    self.reloadPage()
                case "available":
                    self.showUpdatePrompt(force: force, version: version,
                                          changelog: changelog)
                default:  // latest / failed: only manual checks report
                    if force {
                        self.reportToPage(status, version, changelog)
                    }
                }
            }
        }

        private func showUpdatePrompt(force: Bool, version: String,
                                      changelog: String) {
            guard !updatePromptShowing,
                let presenter = topViewController() else { return }
            updatePromptShowing = true
            var message = "网页新版 v\(version) 可用。"
            if !changelog.isEmpty { message += "\n" + changelog }
            let alert = UIAlertController(
                title: "发现新版网页", message: message,
                preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "现在更新", style: .default) {
                [weak self] _ in
                self?.updatePromptShowing = false
                HotUpdate.downloadAndInstall { ok in
                    guard let self = self else { return }
                    if ok {
                        self.reloadPage()
                    } else {
                        if force {
                            self.reportToPage("failed", version, changelog)
                        }
                        let fail = UIAlertController(
                            title: "下载失败",
                            message: "已保留当前版本，请检查网络后重试。",
                            preferredStyle: .alert)
                        fail.addAction(UIAlertAction(
                            title: "好", style: .default))
                        self.topViewController()?.present(fail, animated: true)
                    }
                }
            })
            alert.addAction(UIAlertAction(title: "稍后", style: .cancel) {
                [weak self] _ in
                self?.updatePromptShowing = false
                HotUpdate.clearPending()
                // Reset the settings button; the page has no
                // "declined" status.
                if force { self?.reportToPage("latest", version, changelog) }
            })
            presenter.present(alert, animated: true)
            // Record only now that the prompt is actually on screen;
            // if the process died before this, it prompts again.
            UserDefaults.standard.set(version, forKey: "promptedVersion")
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
        var routeObserver: NSObjectProtocol?
        var appearanceObserver: NSObjectProtocol?
        weak var webViewRef: WKWebView? {
            didSet { if appearanceObserver == nil { appearanceObserver = NotificationCenter.default.addObserver(forName: .init("kotiyaAppearance"), object: nil, queue: .main) { [weak self] n in let dark = (n.object as? Bool) ?? false; self?.webViewRef?.evaluateJavaScript("window.__kotiyaSystemDark=\(dark);document.documentElement.setAttribute('data-theme','\(dark ? "dark" : "light")');if(typeof applySettings==='function')applySettings();") } } }
        }
        var lastReportedProgress: Double = -1
        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            var safeName = suggestedFilename
                .components(separatedBy: CharacterSet(charactersIn: "/\\:"))
                .joined(separator: "_")
            if safeName.isEmpty || safeName.hasPrefix(".") {
                safeName = "kotiya-download"
            }
            var dest = dir.appendingPathComponent(safeName)
            if FileManager.default.fileExists(atPath: dest.path) {
                let base = dest.deletingPathExtension().lastPathComponent
                let ext = dest.pathExtension
                var n = 1
                repeat {
                    let name = ext.isEmpty ? "\(base) (\(n))"
                        : "\(base) (\(n)).\(ext)"
                    dest = dir.appendingPathComponent(name)
                    n += 1
                } while FileManager.default.fileExists(atPath: dest.path)
            }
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
            if let url = downloadURL,
                let presenter = topViewController()
            {
                let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                // iPad presents this as a popover and crashes without
                // an anchor.
                if let popover = vc.popoverPresentationController {
                    popover.sourceView = presenter.view
                    popover.sourceRect = CGRect(
                        x: presenter.view.bounds.midX,
                        y: presenter.view.bounds.midY,
                        width: 1, height: 1)
                    popover.permittedArrowDirections = []
                }
                presenter.present(vc, animated: true)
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

/// Downloads, validates and caches copies of the web page. Mirrors the
/// Android shell. The page is not bundled; only the cache is used.
enum HotUpdate {
    private static let pageURL = URL(string: "https://kotiya.kz.ci/")!
    // Cross-source integrity: the page from one source must match the
    // sha256 manifest (page-manifest.json, pushed with every webpage
    // update) fetched from the OTHER source, so hijacking only the
    // site or only GitHub cannot push a page into the app.
    private static let sources: [(page: URL, manifest: URL)] = [
        (URL(string: "https://kotiya.kz.ci/")!,
         URL(string: "https://kotiya.kz.ci/page-manifest.json")!),
        (URL(string:
            "https://raw.githubusercontent.com/kotiyaNH/kotiya/main/index.html")!,
         URL(string:
            "https://raw.githubusercontent.com/kotiyaNH/kotiya/main/page-manifest.json")!),
    ]
    private static let allowedHosts: Set<String> = [
        "kotiya.kz.ci", "raw.githubusercontent.com",
    ]
    private static let maxPageBytes = 2 * 1024 * 1024
    private static let minPageBytes = 10 * 1024
    private static let throttle: TimeInterval = 5 * 60
    private static var busy = false
    // Page bytes already downloaded+verified during the check; the
    // confirm path installs these instead of downloading again.
    private static var pendingPage: Data?

    static func clearPending() { pendingPage = nil }

    /// Blocks redirects off the allowlisted https hosts.
    private final class RedirectGuard: NSObject, URLSessionTaskDelegate {
        func urlSession(
            _ session: URLSession, task: URLSessionTask,
            willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest,
            completionHandler: @escaping (URLRequest?) -> Void
        ) {
            if let url = request.url, url.scheme == "https",
                let host = url.host, allowedHosts.contains(host)
            {
                completionHandler(request)
            } else {
                completionHandler(nil)
            }
        }
    }

    private static var redirectGuard: RedirectGuard?

    /// First launch with no cache and no network: explicit retry page,
    /// never a blank screen.
    static let offlineHTML = """
        <!doctype html><html><head><meta charset=utf-8>
        <meta name=viewport content='width=device-width,initial-scale=1'>
        <style>body{font-family:-apple-system;text-align:center;
        padding:38vh 24px 0;background:#e7f0ec;color:#223}
        @media(prefers-color-scheme:dark){body{background:#101611;color:#e8eef4}}
        button{font-size:16px;padding:10px 28px;border:0;border-radius:999px;
        background:#f28b8b;color:#fff}</style></head><body>
        <p>首次打开需要联网下载网页内容</p>
        <p>请检查网络连接后重试</p>
        <button onclick="webkit.messageHandlers.kotiya.postMessage('retryLoad')">重试</button>
        </body></html>
        """

    private static var cacheDir: URL? {
        guard let base = FileManager.default.urls(
            for: .applicationSupportDirectory, in: .userDomainMask).first
        else { return nil }
        let dir = base.appendingPathComponent("hotupdate", isDirectory: true)
        try? FileManager.default.createDirectory(
            at: dir, withIntermediateDirectories: true)
        // Keep the cache (and, best-effort, WebKit data holding
        // localStorage tokens) out of iCloud/device backups.
        var dirValues = URLResourceValues()
        dirValues.isExcludedFromBackup = true
        var mutableDir = dir
        try? mutableDir.setResourceValues(dirValues)
        if let library = FileManager.default.urls(
            for: .libraryDirectory, in: .userDomainMask).first
        {
            var webkit = library.appendingPathComponent("WebKit")
            try? webkit.setResourceValues(dirValues)
        }
        return dir
    }

    private static var currentFile: URL? {
        cacheDir?.appendingPathComponent("index.html")
    }

    private static var previousFile: URL? {
        cacheDir?.appendingPathComponent("index.prev.html")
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

    /// Parse the kotiya-page marker into a monotonic Int (64-bit).
    /// New format "26.1.0.256" (yy.major.minor.total, all four parts
    /// compared): OFFSET + ((yy*10000+major)*10000+minor)*10^7+total,
    /// about 1e17 for current values, far inside Int64.
    /// Old format "2026-12-22.255": plain total, smaller than any
    /// new-format value yet monotonic among old pages. -1 if absent.
    private static func pageVersion(_ data: Data) -> Int {
        guard let head = String(data: data.prefix(4096), encoding: .utf8)
        else { return -1 }
        func groups(_ pattern: String) -> [Int]? {
            guard let re = try? NSRegularExpression(pattern: pattern),
                let m = re.firstMatch(
                    in: head, range: NSRange(head.startIndex..., in: head))
            else { return nil }
            var out: [Int] = []
            for i in 1..<m.numberOfRanges {
                guard let r = Range(m.range(at: i), in: head),
                    let v = Int(head[r]) else { return nil }
                out.append(v)
            }
            return out
        }
        if let g = groups(
            "kotiya-page\" content=\"(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)\""),
            g.count == 4
        {
            return 100_000_000_000_000_000
                + ((g[0] * 10000 + g[1]) * 10000 + g[2]) * 10_000_000 + g[3]
        }
        return groups(
            "kotiya-page\" content=\"\\d{4}-\\d{2}-\\d{2}\\.(\\d+)\"")?
            .first ?? -1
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

    /// Cached page, restoring the previous copy if the current one is
    /// unusable; nil when nothing usable is cached (first launch).
    /// No bundled page exists any more.
    static func cachedPageURL() -> URL? {
        if let current = currentFile,
            let cached = try? Data(contentsOf: current), isValidPage(cached)
        {
            return current
        }
        if let previous = previousFile,
            let previousData = try? Data(contentsOf: previous),
            isValidPage(previousData), install(previousData)
        {
            return currentFile
        }
        return nil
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

    /// Fetch and validate the online page; nil on any failure.
    /// Each source's page must match the sha256 manifest from the
    /// other source (fail closed: no manifest, no update).
    /// Completion runs on the main queue.
    private static func fetchPage(completion: @escaping (Data?) -> Void) {
        fetchCombo(index: 0, completion: completion)
    }

    private static func fetchCombo(
        index: Int, completion: @escaping (Data?) -> Void
    ) {
        guard index < sources.count else {
            DispatchQueue.main.async { completion(nil) }
            return
        }
        fetchBytes(sources[index].page, accept: "text/html") { page in
            guard let page = page, isValidPage(page) else {
                fetchCombo(index: index + 1, completion: completion)
                return
            }
            fetchBytes(sources[1 - index].manifest,
                       accept: "application/json") { raw in
                if let raw = raw, verify(page, manifest: raw) {
                    DispatchQueue.main.async { completion(page) }
                } else {
                    fetchCombo(index: index + 1, completion: completion)
                }
            }
        }
    }

    private static func verify(_ page: Data, manifest raw: Data) -> Bool {
        guard let obj = try? JSONSerialization.jsonObject(with: raw)
                as? [String: Any],
            let wantHash = obj["sha256"] as? String,
            let wantVersion = obj["version"] as? String
        else { return false }
        let head = String(data: page.prefix(8192), encoding: .utf8) ?? ""
        guard metaContent(head, "kotiya-page") == wantVersion
        else { return false }
        let digest = SHA256.hash(data: page)
            .map { String(format: "%02x", $0) }.joined()
        return digest == wantHash.lowercased()
    }

    private static func fetchBytes(
        _ url: URL, accept: String,
        completion: @escaping (Data?) -> Void
    ) {
        var request = URLRequest(
            url: url, cachePolicy: .reloadIgnoringLocalCacheData,
            timeoutInterval: 30)
        request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        request.setValue(accept, forHTTPHeaderField: "Accept")
        request.setValue("KotiyaKoi/1.10.19 (iOS)",
                         forHTTPHeaderField: "User-Agent")
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 60
        let guardDelegate = RedirectGuard()
        redirectGuard = guardDelegate
        URLSession(configuration: config, delegate: guardDelegate,
                   delegateQueue: nil)
            .dataTask(with: request) { data, response, _ in
                var result: Data? = nil
                if let http = response as? HTTPURLResponse,
                    http.statusCode == 200,
                    let finalURL = http.url, finalURL.scheme == "https",
                    let host = finalURL.host, allowedHosts.contains(host),
                    ["text/html", "text/plain", "application/json"]
                        .contains(http.mimeType ?? "text/html"),
                    let data = data, data.count <= maxPageBytes
                {
                    result = data
                }
                completion(result)
            }.resume()
    }

    /// Background version check. Anti-loop rules: attempts (successful
    /// or not) start the 5-minute throttle, a version prompts at most
    /// once, failures are not retried, and installing an update does
    /// not trigger another check. `force` is a manual user action and
    /// bypasses throttle and once-per-version suppression.
    /// Status: "installedFirst" (no cache, page installed),
    /// "available" (newer page, prompt the user), "latest", "failed".
    static func check(force: Bool = false,
                      completion: @escaping (String, String, String) -> Void) {
        let defaults = UserDefaults.standard
        let now = Date().timeIntervalSince1970
        guard !busy else {
            if force { completion("failed", "", "") }
            return
        }
        guard force || now - defaults.double(forKey: "lastHotCheck")
                >= throttle else {
            completion("latest", "", "")
            return
        }
        defaults.set(now, forKey: "lastHotCheck")
        busy = true
        fetchPage { data in
            busy = false
            guard let data = data else {
                completion("failed", "", "")
                return
            }
            let head = String(data: data.prefix(8192), encoding: .utf8) ?? ""
            let version = metaContent(head, "kotiya-page")
            let changelog = metaContent(head, "kotiya-changelog")
            let cached = currentFile.flatMap { try? Data(contentsOf: $0) }
            guard let cached = cached, isValidPage(cached) else {
                // First launch: nothing to compare or prompt against.
                if install(data) {
                    defaults.set(Date().timeIntervalSince1970,
                                 forKey: "lastHotCheck")
                    completion("installedFirst", version, changelog)
                } else {
                    completion("failed", version, changelog)
                }
                return
            }
            // Monotonic guard: never prompt for / install an older or
            // equal page over the cache.
            guard pageVersion(data) > pageVersion(cached) else {
                completion("latest", version, changelog)
                return
            }
            if !force,
                defaults.string(forKey: "promptedVersion") == version
            {
                completion("latest", version, changelog)
                return
            }
            pendingPage = data
            completion("available", version, changelog)
        }
    }

    /// Only runs after the user confirms the prompt: install the
    /// bytes downloaded during the check (no second download, so the
    /// prompted version is the installed version), re-check
    /// monotonicity, swap the cache. No follow-up check.
    static func downloadAndInstall(completion: @escaping (Bool) -> Void) {
        guard !busy else { completion(false); return }
        busy = true
        let finish: (Data?) -> Void = { data in
            busy = false
            var ok = false
            if let data = data {
                let cached = currentFile.flatMap { try? Data(contentsOf: $0) }
                if cached == nil || !isValidPage(cached)
                    || pageVersion(data) > pageVersion(cached!)
                {
                    ok = install(data)
                }
            }
            if ok {
                UserDefaults.standard.set(
                    Date().timeIntervalSince1970, forKey: "lastHotCheck")
            }
            DispatchQueue.main.async { completion(ok) }
        }
        if let pending = pendingPage {
            pendingPage = nil
            finish(pending)
        } else {
            fetchPage { data in finish(data) }
        }
    }
}
