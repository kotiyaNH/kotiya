import ActivityKit
struct DownloadAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable { var progress: Double; var fileName: String }
    var title: String
}
