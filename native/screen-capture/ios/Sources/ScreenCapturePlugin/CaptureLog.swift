import Foundation

/// Plain text event log kept in Application Support, so it survives app restarts (and shows what happened before a kill).
final class CaptureLog {
    static let shared = CaptureLog()

    private let queue = DispatchQueue(label: "professor.capture.log")
    private let limit = 200_000
    private let formatter = ISO8601DateFormatter()
    private let url: URL

    private init() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        url = dir.appendingPathComponent("capture.log")
        // The app can be locked while it captures: the file must stay writable.
        if !FileManager.default.fileExists(atPath: url.path) {
            FileManager.default.createFile(atPath: url.path, contents: nil,
                                           attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        }
    }

    func add(_ message: String) {
        let date = Date()
        queue.async {
            var text = (try? String(contentsOf: self.url, encoding: .utf8)) ?? ""
            text += "\(self.formatter.string(from: date)) \(message)\n"
            if text.utf8.count > self.limit {
                text = String(text.suffix(self.limit / 2))
            }
            try? text.write(to: self.url, atomically: true, encoding: .utf8)
        }
    }

    func read() -> String {
        queue.sync { (try? String(contentsOf: url, encoding: .utf8)) ?? "" }
    }

    func clear() {
        queue.sync { try? Data().write(to: url) }
    }
}
