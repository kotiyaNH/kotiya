import SwiftUI
import UIKit

/// Home-screen quick actions (study / guestbook / drive) declared in
/// Info.plist: route them into the page hash instead of dropping them.
final class AppDelegate: NSObject, UIApplicationDelegate {
    static var pendingRoute: String?

    private func route(for item: UIApplicationShortcutItem) -> String? {
        switch item.type {
        case "study": return "#/study"
        case "guestbook": return "#/guestbook"
        case "drive": return "#/tools"
        default: return nil
        }
    }

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions:
            [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        if let item = launchOptions?[.shortcutItem]
            as? UIApplicationShortcutItem {
            AppDelegate.pendingRoute = route(for: item)
        }
        return true
    }

    func application(
        _ application: UIApplication,
        performActionFor shortcutItem: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        if let route = route(for: shortcutItem) {
            AppDelegate.pendingRoute = route
            NotificationCenter.default.post(
                name: .init("kotiyaRoute"), object: route)
            completionHandler(true)
        } else {
            completionHandler(false)
        }
    }
}

@main
struct KotiyaKoiApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
