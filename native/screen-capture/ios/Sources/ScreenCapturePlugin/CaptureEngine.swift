#if canImport(ScreenCaptureKit)
import Foundation
import UIKit
import CoreMedia
import CoreVideo
import ScreenCaptureKit

/// Live reading: present the system picker for the whole display, run a stream, read the text of the latest frame
/// (details mode) and show the result in the floating window. Frames arrive on `queue`, text is read on `ocrQueue`;
/// everything they share is guarded by `lock`.
/// Follows Apple's "Capturing screen content on iOS" sample, without microphone, camera or recording.
@available(iOS 27.0, *)
final class CaptureEngine: NSObject, SCStreamOutput, SCStreamDelegate, SCContentSharingPickerObserver {
    private let queue = DispatchQueue(label: "professor.capture.frames")
    private let ocrQueue = DispatchQueue(label: "professor.capture.text")
    private let lock = NSLock()
    private let log = CaptureLog.shared

    // Main thread only.
    private var stream: SCStream?
    private var heartbeat: DispatchSourceTimer?
    private var readTimer: DispatchSourceTimer?
    private let panel = ReaderPanel()
    var hostView: UIView?

    // ocrQueue only.
    private var textReader = TextReader()
    private var readerData = ""
    private var store = "reads"

    // Guarded by lock.
    private var latest: CVPixelBuffer?
    private var view: [String: Any] = [:]
    private var readsText = ""

    // Guarded by lock.
    private var state = "idle"
    private var mode = "details"
    private var frames = 0
    private var backgroundFrames = 0
    private var emptySamples = 0
    private var width = 0
    private var height = 0
    private var thumbnail = ""
    private var recent: [TimeInterval] = []
    private var inBackground = false
    private var lastThumbnail: TimeInterval = 0

    override init() {
        super.init()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(enteredBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(enteringForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
        // The reads of earlier runs of the app.
        ocrQueue.async { self.publish(self.textReader.view()) }
    }

    private func locked<T>(_ body: () -> T) -> T {
        lock.lock()
        defer { lock.unlock() }
        return body()
    }

    @objc private func enteredBackground() {
        locked { inBackground = true }
        log.add("app went to background (\(summary()))")
    }

    @objc private func enteringForeground() {
        locked { inBackground = false }
        log.add("app back in foreground (\(summary()))")
    }

    private func summary() -> String {
        locked { "state=\(state) frames=\(frames) background=\(backgroundFrames) empty=\(emptySamples) size=\(width)x\(height)" }
    }

    /// Main thread.
    func snapshot() -> [String: Any] {
        let now = ProcessInfo.processInfo.systemUptime
        let pip = panel.status
        var result: [String: Any] = locked {
            recent.removeAll { now - $0 > 2 }
            return ["state": state, "mode": mode, "frames": frames, "backgroundFrames": backgroundFrames,
                    "width": width, "height": height, "fps": Double(recent.count) / 2, "thumbnail": thumbnail, "read": view]
        }
        result["pip"] = pip
        return result
    }

    // MARK: - Picker (main thread)

    func present(mode newMode: String, data: String) {
        locked {
            mode = newMode
            if stream == nil { state = "choosing" }
        }
        let picker = SCContentSharingPicker.shared
        var configuration = SCContentSharingPickerConfiguration()
        configuration.showsMicrophoneControl = false
        picker.defaultConfiguration = configuration
        if !picker.isActive {
            picker.add(self)
            picker.isActive = true
        }
        // Reads are kept until the owner clears them. A tag pass has its own list, empty at each new start.
        let fresh = stream == nil
        ocrQueue.async {
            self.readerData = data
            self.store = newMode.hasPrefix("tag") ? "tag" : "reads"
            if fresh && self.store == "tag" { try? FileManager.default.removeItem(at: TextReader.file("tag")) }
            self.open(mode: newMode)
        }
        panel.start(in: hostView)
        log.add("picker presented, mode=\(newMode) available=\(picker.isAvailable)")
        picker.present()
    }

    /// Main thread. The floating window, for when it did not open by itself or was closed.
    func showWindow() {
        if stream != nil {
            panel.start(in: hostView)
            panel.open()
        }
    }

    func reads() -> String {
        locked { readsText }
    }

    /// The owner's answer for one read ('yes', 'no' or '').
    func setFlag(id: String, flag: String, value: String, done: @escaping () -> Void) {
        ocrQueue.async {
            self.textReader.setFlag(id: id, flag: flag, value: value)
            self.publish(self.textReader.view())
            self.log.add("flag set by the owner: read \(id) \(flag)=\(value)")
            done()
        }
    }

    /// Forgets the reads, and their pictures except those of `keep`.
    func clearReads(keep: [String], done: @escaping () -> Void) {
        ocrQueue.async {
            for name in ["reads", "tag"] { try? FileManager.default.removeItem(at: TextReader.file(name)) }
            CropStore.clear(keep: keep)
            self.textReader = TextReader()
            self.open(mode: self.locked { self.mode })
            done()
        }
    }

    // On ocrQueue.
    private func flush() {
        let result = textReader.flush()
        publish(result)
        for line in result["debug"] as? [String] ?? [] { log.add(line) }
    }

    // On ocrQueue.
    private func open(mode: String) {
        flush()
        textReader = TextReader(data: readerData, store: store)
        textReader.setMode(mode)
        publish(textReader.view())
    }

    // On ocrQueue.
    private func publish(_ result: [String: Any]) {
        textReader.persist()
        let text = textReader.text()
        locked {
            view = result
            readsText = text
        }
    }

    func stop() {
        log.add("stop tapped (\(summary()))")
        tearDown()
    }

    private func tearDown() {
        stopReading()
        heartbeat?.cancel()
        heartbeat = nil
        let old = stream
        stream = nil
        locked { state = "idle" }
        SCContentSharingPicker.shared.remove(self)
        SCContentSharingPicker.shared.isActive = false
        guard let old else { return }
        Task {
            do { try await old.stopCapture() } catch { CaptureLog.shared.add("stopCapture failed: \(Self.describe(error))") }
        }
    }

    private static func describe(_ error: Error) -> String {
        let e = error as NSError
        return "\(e.domain) \(e.code) \(e.localizedDescription)"
    }

    private func begin(_ filter: SCContentFilter) {
        if let old = stream {
            stream = nil
            Task { try? await old.stopCapture() }
        }
        let configuration = SCStreamConfiguration()
        // Native pixels: reading text later needs them. A zero rect keeps the system default.
        let scale = CGFloat(filter.pointPixelScale)
        let size = CGSize(width: filter.contentRect.width * scale, height: filter.contentRect.height * scale)
        if size.width >= 1 && size.height >= 1 {
            configuration.width = Int(size.width)
            configuration.height = Int(size.height)
        }
        // pixelFormat and minimumFrameInterval are unavailable on iOS (the compiler says so), so the system picks both.
        log.add("filter chosen, rect=\(filter.contentRect) scale=\(filter.pointPixelScale)")

        locked {
            state = "starting"
            frames = 0
            backgroundFrames = 0
            emptySamples = 0
            recent = []
            thumbnail = ""
            lastThumbnail = 0
            latest = nil
        }
        let newStream = SCStream(filter: filter, configuration: configuration, delegate: self)
        do {
            try newStream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        } catch {
            locked { state = "error" }
            panel.stop()
            log.add("addStreamOutput failed: \(Self.describe(error))")
            return
        }
        stream = newStream
        Task { @MainActor in
            do {
                try await newStream.startCapture()
                guard self.stream === newStream else {
                    try? await newStream.stopCapture()
                    return
                }
                self.locked { self.state = "capturing" }
                self.log.add("capture started")
                self.startHeartbeat()
                self.startReading()
                self.panel.open()
            } catch {
                guard self.stream === newStream else { return }
                self.stream = nil
                self.locked { self.state = "error" }
                self.panel.stop()
                self.log.add("startCapture failed: \(Self.describe(error))")
            }
        }
    }

    /// A log line every 5 seconds: if the app is suspended or killed in the background, the gap shows it.
    private func startHeartbeat() {
        heartbeat?.cancel()
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 5, repeating: 5)
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            let background = self.locked { self.inBackground }
            self.log.add("alive \(background ? "(background)" : "(foreground)") \(self.summary())")
        }
        timer.resume()
        heartbeat = timer
    }

    // MARK: - Reading (main thread unless said otherwise)

    /// Reads the latest frame again and again, a short pause after each read. A still screen sends no new frames, so the
    /// same one is read again until name, CP and HP have agreed often enough.
    private func startReading() {
        readTimer?.cancel()
        let timer = DispatchSource.makeTimerSource(queue: ocrQueue)
        timer.schedule(deadline: .now() + 0.5, repeating: 0.4)
        timer.setEventHandler { [weak self] in
            autoreleasepool { self?.readLatest() }
        }
        timer.resume()
        readTimer = timer
        ocrQueue.async { self.show(self.textReader.panel(mode: self.locked { self.mode })) }
    }

    private func stopReading() {
        readTimer?.cancel()
        readTimer = nil
        locked { latest = nil }
        ocrQueue.async { self.flush() }
        panel.stop()
    }

    private func show(_ lines: [String]) {
        DispatchQueue.main.async {
            if self.stream != nil { self.panel.update(lines) }
        }
    }

    // On ocrQueue.
    private func readLatest() {
        let mode = locked { self.mode }
        if mode != "ivs", let pixels = locked({ latest }), let result = textReader.read(pixels) {
            if let id = result["cropFor"] as? String { CropStore.save(pixels, id: id) }
            publish(result)
            for line in result["debug"] as? [String] ?? [] { log.add(line) }
            if result["ding"] as? Bool == true { DispatchQueue.main.async { Ding.play() } }
        }
        // Also without a new read: the window must keep getting pictures.
        show(textReader.panel(mode: mode))
    }

    // MARK: - SCContentSharingPickerObserver

    func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        DispatchQueue.main.async { self.begin(filter) }
    }

    func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        log.add("picker cancelled")
        DispatchQueue.main.async {
            if self.stream == nil {
                self.locked { self.state = "idle" }
                self.panel.stop()
            }
        }
    }

    func contentSharingPickerStartDidFailWithError(_ error: any Error) {
        log.add("picker failed to start: \(Self.describe(error))")
        DispatchQueue.main.async {
            self.locked { self.state = "error" }
            if self.stream == nil { self.panel.stop() }
        }
    }

    // MARK: - SCStreamDelegate

    func stream(_ stream: SCStream, didStopWithError error: any Error) {
        log.add("stream stopped: \(Self.describe(error))")
        DispatchQueue.main.async {
            guard self.stream === stream else { return }
            self.stream = nil
            self.stopReading()
            self.heartbeat?.cancel()
            self.heartbeat = nil
            self.locked { self.state = "stopped" }
        }
    }

    // MARK: - SCStreamOutput (on `queue`)

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen else { return }
        guard sampleBuffer.isValid, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else {
            locked { emptySamples += 1 }   // an unchanged screen sends samples without a picture
            return
        }
        let now = ProcessInfo.processInfo.systemUptime
        let w = CVPixelBufferGetWidth(pixels)
        let h = CVPixelBufferGetHeight(pixels)
        let (first, firstInBackground, wantsThumbnail) = locked { () -> (Bool, Bool, Bool) in
            frames += 1
            if inBackground { backgroundFrames += 1 }
            width = w
            height = h
            latest = pixels
            recent.removeAll { now - $0 > 2 }
            recent.append(now)
            let due = now - lastThumbnail >= 1
            if due { lastThumbnail = now }
            return (frames == 1, inBackground && backgroundFrames == 1, due)
        }
        if first { log.add("first frame \(w)x\(h) pixelFormat=\(CVPixelBufferGetPixelFormatType(pixels))") }
        if firstInBackground { log.add("first background frame") }
        if wantsThumbnail {
            if let jpeg = Self.jpegThumbnail(pixels) {
                locked { thumbnail = jpeg }
            } else if first {
                log.add("no thumbnail for pixelFormat=\(CVPixelBufferGetPixelFormatType(pixels))")
            }
        }
    }

    private static func jpegThumbnail(_ pixels: CVPixelBuffer) -> String? {
        guard let image = PixelSampler(pixels)?.thumbnail(width: 180) else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.6)?.base64EncodedString()
    }
}
#endif
