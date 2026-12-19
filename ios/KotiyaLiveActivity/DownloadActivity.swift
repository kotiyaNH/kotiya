import ActivityKit
import SwiftUI
import WidgetKit

struct DownloadAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable { var progress: Double; var fileName: String }
    var title: String
}

@main
struct KotiyaLiveActivityBundle: WidgetBundle {
    var body: some Widget { DownloadLiveActivity() }
}

struct DownloadLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DownloadAttributes.self) { context in
            HStack { Text(context.state.fileName).lineLimit(1); Spacer(); Text("\(Int(context.state.progress * 100))%") }
                .padding()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.center) {
                    VStack { Text(context.state.fileName).lineLimit(1); ProgressView(value: context.state.progress) }
                }
            } compactLeading: { Image(systemName: "arrow.down.circle") }
              compactTrailing: { Text("\(Int(context.state.progress * 100))%") }
              minimal: { Image(systemName: "arrow.down.circle") }
        }
    }
}
