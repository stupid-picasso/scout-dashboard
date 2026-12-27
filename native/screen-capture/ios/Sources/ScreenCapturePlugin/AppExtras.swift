import Foundation
import UIKit
import Capacitor
import PhotosUI
import UniformTypeIdentifiers
import UserNotifications

/// What the installed app can do and the web page cannot: backup files, reminders, screenshots from Photos, opening the game.
/// Everything stays on the phone.
extension ScreenCapturePlugin {
    private static let bookmarkKey = "backupFolderBookmark"

    // MARK: Backup files. "documents" is the app's own folder (seen in the Files app), "folder" one the owner picked.

    /// The folder the owner picked, with access open while `body` runs. nil: none picked, or it cannot be reached.
    private func withPickedFolder<T>(_ body: (URL) throws -> T) rethrows -> T? {
        guard let bookmark = UserDefaults.standard.data(forKey: Self.bookmarkKey) else { return nil }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: bookmark, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        let open = url.startAccessingSecurityScopedResource()
        defer { if open { url.stopAccessingSecurityScopedResource() } }
        if stale, let fresh = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
            UserDefaults.standard.set(fresh, forKey: Self.bookmarkKey)
        }
        return try body(url)
    }

    private func withPlace<T>(_ place: String, _ body: (URL) throws -> T) throws -> T {
        if place == "folder" {
            guard let result = try withPickedFolder(body) else { throw CocoaError(.fileNoSuchFile) }
            return result
        }
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Backups", isDirectory: true)
        try FileManager.default.createDirectory(at: documents, withIntermediateDirectories: true)
        return try body(documents)
    }

    /// Only our own backup files are ever written, read or removed.
    private func backupName(_ call: CAPPluginCall) -> String? {
        let name = call.getString("name") ?? ""
        return name.hasPrefix("professor-auto-") && name.hasSuffix(".json") && !name.contains("/") ? name : nil
    }

    @objc func filesList(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .utility).async {
            let place = call.getString("place") ?? "documents"
            do {
                let names = try self.withPlace(place) { dir in
                    try FileManager.default.contentsOfDirectory(atPath: dir.path).map { name in
                        // An iCloud file that is not on the phone shows as ".name.icloud".
                        name.hasSuffix(".icloud") && name.hasPrefix(".") ? String(name.dropFirst().dropLast(7)) : name
                    }
                }
                let folder = self.withPickedFolder { $0.lastPathComponent }
                call.resolve(["names": names.filter { $0.hasPrefix("professor-auto-") && $0.hasSuffix(".json") }, "folder": folder ?? ""])
            } catch {
                call.reject("Could not list the backups: \(error.localizedDescription)")
            }
        }
    }

    @objc func fileWrite(_ call: CAPPluginCall) {
        guard let name = backupName(call), let text = call.getString("text") else { return call.reject("Not a backup file") }
        DispatchQueue.global(qos: .utility).async {
            do {
                try self.withPlace(call.getString("place") ?? "documents") { dir in
                    var coordination: NSError?
                    var failure: Error?
                    NSFileCoordinator().coordinate(writingItemAt: dir.appendingPathComponent(name), options: .forReplacing, error: &coordination) { url in
                        do { try Data(text.utf8).write(to: url, options: .atomic) } catch { failure = error }
                    }
                    if let error = coordination ?? failure { throw error }
                }
                call.resolve()
            } catch {
                call.reject("Could not write the backup: \(error.localizedDescription)")
            }
        }
    }

    @objc func fileRead(_ call: CAPPluginCall) {
        guard let name = backupName(call) else { return call.reject("Not a backup file") }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let text = try self.withPlace(call.getString("place") ?? "documents") { dir -> String in
                    var coordination: NSError?
                    var result: Result<String, Error> = .failure(CocoaError(.fileReadUnknown))
                    NSFileCoordinator().coordinate(readingItemAt: dir.appendingPathComponent(name), options: [], error: &coordination) { url in
                        result = Result { try String(contentsOf: url, encoding: .utf8) }
                    }
                    if let error = coordination { throw error }
                    return try result.get()
                }
                call.resolve(["text": text])
            } catch {
                call.reject("Could not read the backup: \(error.localizedDescription)")
            }
        }
    }

    @objc func fileDelete(_ call: CAPPluginCall) {
        guard let name = backupName(call) else { return call.reject("Not a backup file") }
        DispatchQueue.global(qos: .utility).async {
            try? self.withPlace(call.getString("place") ?? "documents") { dir in
                try FileManager.default.removeItem(at: dir.appendingPathComponent(name))
            }
            call.resolve()
        }
    }

    @objc func folderPick(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder])
            let delegate = FolderPickerDelegate { url in
                guard let url else { return call.resolve(["folder": ""]) }
                let open = url.startAccessingSecurityScopedResource()
                defer { if open { url.stopAccessingSecurityScopedResource() } }
                do {
                    UserDefaults.standard.set(try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil), forKey: Self.bookmarkKey)
                    call.resolve(["folder": url.lastPathComponent])
                } catch {
                    call.reject("Could not keep that folder: \(error.localizedDescription)")
                }
            }
            self.pickerDelegate = delegate
            picker.delegate = delegate
            guard let host = self.bridge?.viewController else { return call.reject("No window") }
            host.present(picker, animated: true)
        }
    }

    @objc func folderForget(_ call: CAPPluginCall) {
        UserDefaults.standard.removeObject(forKey: Self.bookmarkKey)
        call.resolve()
    }

    // MARK: Reminders. The page sends the whole list each time: [{id, title, body, at (ms since 1970)}].

    @objc func remindersSet(_ call: CAPPluginCall) {
        let list = (call.getArray("list") ?? []).compactMap { $0 as? JSObject }
        let center = UNUserNotificationCenter.current()
        let schedule = { (granted: Bool) in
            center.removeAllPendingNotificationRequests()
            var count = 0
            // iOS keeps at most 64 pending notifications; the page sends the nearest ones first.
            for item in granted ? Array(list.prefix(60)) : [] {
                guard let id = item["id"] as? String, let title = item["title"] as? String, let at = (item["at"] as? NSNumber)?.doubleValue else { continue }
                let wait = at / 1000 - Date().timeIntervalSince1970
                if wait <= 1 { continue }
                let content = UNMutableNotificationContent()
                content.title = title
                content.body = item["body"] as? String ?? ""
                content.sound = .default
                center.add(UNNotificationRequest(identifier: id, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
                count += 1
            }
            call.resolve(["granted": granted, "scheduled": count])
        }
        if list.isEmpty {
            center.removeAllPendingNotificationRequests()
            return call.resolve(["granted": true, "scheduled": 0])
        }
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in schedule(granted) }
    }

    // MARK: The game.

    /// Copies the text and asks iOS to open Pokemon GO. Its URL scheme is not published: "opened" says whether it worked.
    @objc func openGame(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            if !text.isEmpty { UIPasteboard.general.string = text }
            guard let url = URL(string: "pokemongo://") else { return call.resolve(["opened": false]) }
            UIApplication.shared.open(url, options: [:]) { opened in
                CaptureLog.shared.add("open Pokemon GO: \(opened)")
                call.resolve(["opened": opened])
            }
        }
    }

    // MARK: Screenshots from Photos, read on the phone by the same reader as live reading. No permission is asked for.

    @objc func importPhotos(_ call: CAPPluginCall) {
        let data = call.getString("data") ?? ""
        let mode = call.getString("mode") ?? "details"
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *) {
            DispatchQueue.main.async {
                var config = PHPickerConfiguration()
                config.filter = .images
                config.selectionLimit = 0
                config.selection = .ordered
                let picker = PHPickerViewController(configuration: config)
                let delegate = PhotoPickerDelegate { results in
                    if results.isEmpty { return call.resolve(["read": 0, "picked": 0]) }
                    let engine = (self.engine as? CaptureEngine) ?? CaptureEngine()
                    self.engine = engine
                    engine.readPictures(results.map { $0.itemProvider }, data: data, mode: mode) { read, problem in
                        if let problem { return call.reject(problem) }
                        call.resolve(["read": read, "picked": results.count])
                    }
                }
                self.pickerDelegate = delegate
                picker.delegate = delegate
                guard let host = self.bridge?.viewController else { return call.reject("No window") }
                host.present(picker, animated: true)
            }
            return
        }
        #endif
        call.reject("Reading screenshots needs iOS 27 or later")
    }
}

private final class FolderPickerDelegate: NSObject, UIDocumentPickerDelegate {
    private let done: (URL?) -> Void
    init(_ done: @escaping (URL?) -> Void) { self.done = done }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { done(urls.first) }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { done(nil) }
}

private final class PhotoPickerDelegate: NSObject, PHPickerViewControllerDelegate {
    private let done: ([PHPickerResult]) -> Void
    init(_ done: @escaping ([PHPickerResult]) -> Void) { self.done = done }
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        done(results)
    }
}
