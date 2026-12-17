import SwiftUI
import UIKit
import WebKit

struct ContentView: View {
    var body: some View {
        KoiWebView()
            .ignoresSafeArea()
    }
}

/// Loads the bundled copy of the repository root `index.html` (copied into
/// this folder by CI before building) so the koi pond works fully offline.
/// Links to http(s) pages and other apps are handed to the system instead
/// of navigating away from the local page.
struct KoiWebView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground

        if let indexURL = Bundle.main.url(forResource: "index", withExtension: "html") {
            webView.loadFileURL(
                indexURL,
                allowingReadAccessTo: indexURL.deletingLastPathComponent()
            )
        } else {
            webView.loadHTMLString(
                "<html><body style=\"font-family:-apple-system;text-align:center;padding-top:40vh\">index.html 未打包进 App</body></html>",
                baseURL: nil
            )
        }
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            // Local bundle files and in-page (hash) navigation stay inside.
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
