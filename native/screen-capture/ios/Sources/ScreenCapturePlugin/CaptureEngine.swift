#if canImport(ScreenCaptureKit)
import AudioToolbox
import Foundation
import UIKit
import CoreMedia
import CoreVideo
import ScreenCaptureKit
import os

/// Live reading: present the system picker for the whole display, run a stream, read the text of the latest frame
/// (details mode) and show the result in the floating window. Frames arrive on `queue`, text is read on `ocrQueue`;
/// everything they share is guarded by `lock`.
/// Follows Apple's "Capturing screen content on iOS" sample, without microphone, camera or recording.
@available(iOS 27.0, *)
final class CaptureEngine: NSObject, SCStreamOutput, SCStreamDelegate, SCContentSharingPickerObserver {
    // A pool per block: a busy queue may otherwise keep its autoreleased objects for a long time.
    private let queue = DispatchQueue(label: "professor.capture.frames", autoreleaseFrequency: .workItem)
    private let ocrQueue = DispatchQueue(label: "professor.capture.text", autoreleaseFrequency: .workItem)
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
    private var complete = false          // nothing is missing for the Pokemon on screen
    private var picture: [UInt8] = []     // the last frame read, roughly
    private var sameReads = 0
    private var readAt: TimeInterval = 0

    // Heartbeat (on queue) only.
    private var cpuTime = 0.0
    private var cpuAt: TimeInterval = 0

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
        center.addObserver(self, selector: #selector(memoryWarning), name: UIApplication.didReceiveMemoryWarningNotification, object: nil)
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

    @objc private func memoryWarning() {
        log.add("memory warning (\(usage()), \(summary()))")
    }

    /// The app's memory as the system counts it, and what is left before it is killed for it.
    private func usage() -> String {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let status = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
        }
        let used = status == KERN_SUCCESS ? Int(info.phys_footprint / 1_048_576) : -1
        return "mem=\(used)MB free=\(os_proc_available_memory() / 1_048_576)MB thermal=\(ProcessInfo.processInfo.thermalState.rawValue)"
    }

    /// Processor time used since the last call, as a share of one core: iOS ends a background app that uses too much. On `queue`.
    private func cpu() -> String {
        var used = rusage()
        getrusage(RUSAGE_SELF, &used)
        let total = Double(used.ru_utime.tv_sec + used.ru_stime.tv_sec) + Double(used.ru_utime.tv_usec + used.ru_stime.tv_usec) / 1_000_000
        let now = ProcessInfo.processInfo.systemUptime
        let share = cpuAt > 0 ? Int(100 * (total - cpuTime) / max(now - cpuAt, 0.001)) : 0
        (cpuTime, cpuAt) = (total, now)
        return "cpu=\(share)%"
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

    /// The bulk list pass and the tag passes keep the flat strip: a tall window would cover the list.
    private static func tallWindow(_ mode: String) -> Bool { mode != "grid" && !mode.hasPrefix("tag") }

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
            self.store = newMode.hasPrefix("tag") ? "tag" : newMode == "keep" ? "keep" : "reads"
            // A day's verdicts: an older list is dropped, so it does not count as today's best copies.
            if self.store == "keep", let at = try? FileManager.default.attributesOfItem(atPath: TextReader.file("keep").path)[.modificationDate] as? Date,
               -at.timeIntervalSinceNow > 20 * 3600 { try? FileManager.default.removeItem(at: TextReader.file("keep")) }
            if fresh && self.store == "tag" { try? FileManager.default.removeItem(at: TextReader.file("tag")) }
            self.open(mode: newMode)
        }
        panel.shape(tall: Self.tallWindow(locked { self.mode }))
        panel.start(in: hostView)
        log.add("picker presented, mode=\(newMode) available=\(picker.isAvailable)")
        picker.present()
    }

    /// Main thread. The floating window, for when it did not open by itself or was closed.
    func showWindow() {
        if stream != nil {
            panel.shape(tall: Self.tallWindow(locked { self.mode }))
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
            for name in ["reads", "tag", "keep"] { try? FileManager.default.removeItem(at: TextReader.file(name)) }
            CropStore.clear(keep: keep)
            self.textReader = TextReader()
            self.open(mode: self.locked { self.mode })
            done()
        }
    }

    /// Screenshots from Photos, one after the other, into the same list as the live reads. `done`: how many were read, or why not.
    func readPictures(_ items: [NSItemProvider], data: String, mode: String, done: @escaping (Int, String?) -> Void) {
        if stream != nil { return done(0, "Stop the screen reading first") }
        let kind = mode == "ivs" ? "ivs" : "details"
        locked { self.mode = kind }
        ocrQueue.async {
            self.readerData = data
            self.store = "reads"
            self.open(mode: kind)
            var read = 0
            // One picture in memory at a time: they are large.
            for item in items {
                let wait = DispatchSemaphore(value: 0)
                var picture: UIImage?
                if item.canLoadObject(ofClass: UIImage.self) {
                    item.loadObject(ofClass: UIImage.self) { object, _ in
                        picture = object as? UIImage
                        wait.signal()
                    }
                    wait.wait()
                }
                autoreleasepool {
                    guard let picture, let pixels = Self.pixels(picture) else { return }
                    // A still picture counts as the three agreeing reads a live page gives.
                    guard let result = self.textReader.read(pixels, times: 3) else { return }
                    if let id = result["cropFor"] as? String { CropStore.save(pixels, id: id) }
                    for line in result["debug"] as? [String] ?? [] { self.log.add(line) }
                    read += 1
                }
            }
            self.flush()
            self.log.add("screenshots read: \(read) of \(items.count)")
            done(read, nil)
        }
    }

    /// A screenshot as the BGRA buffer the reader takes, upright.
    private static func pixels(_ picture: UIImage) -> CVPixelBuffer? {
        guard let image = picture.cgImage else { return nil }
        var buffer: CVPixelBuffer?
        let options = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
        CVPixelBufferCreate(nil, image.width, image.height, kCVPixelFormatType_32BGRA, options, &buffer)
        guard let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: image.width, height: image.height, bitsPerComponent: 8,
                                      bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: space,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return nil }
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        return buffer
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
        complete = false
        picture = []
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
            self.log.add("alive \(background ? "(background)" : "(foreground)") \(self.usage()) \(self.cpu()) \(self.summary())")
        }
        timer.resume()
        heartbeat = timer
    }

    // MARK: - Reading (main thread unless said otherwise)

    /// Reads the latest frame again and again, a pause after each read (twice as long as the read took, so that reading
    /// leaves the processor mostly idle). A still screen sends no new frames, so the same one is read again until nothing is missing.
    private func startReading() {
        readTimer?.cancel()
        ocrQueue.async { self.clipboardTested = false }
        let timer = DispatchSource.makeTimerSource(queue: ocrQueue)
        timer.schedule(deadline: .now() + 0.5)
        timer.setEventHandler { [weak self, weak timer] in
            guard let self else { return }
            let started = ProcessInfo.processInfo.systemUptime
            self.readLatest()
            timer?.schedule(deadline: .now() + max(0.4, 2 * (ProcessInfo.processInfo.systemUptime - started)))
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

    /// A test, to be removed: may an app behind the game write the clipboard? Once per run of live reading, at the first
    /// finished read while in the background. The owner answers by pasting in the game; the log says what iOS reported.
    private var clipboardTested = false

    private func testClipboard() {
        guard !clipboardTested, locked({ inBackground }) else { return }
        clipboardTested = true
        DispatchQueue.main.async {
            let before = UIPasteboard.general.changeCount
            UIPasteboard.general.string = "Professor test"
            CaptureLog.shared.add("clipboard test from background: change count \(before) -> \(UIPasteboard.general.changeCount)")
        }
    }

    // On ocrQueue.
    private func readLatest() {
        let mode = locked { self.mode }
        if let pixels = locked({ latest }), wantsRead(pixels), let result = textReader.read(pixels) {
            complete = result["done"] as? Bool == true
            if let id = result["cropFor"] as? String { CropStore.save(pixels, id: id) }
            publish(result)
            if complete { testClipboard() }
            for line in result["debug"] as? [String] ?? [] { log.add(line) }
            if let word = result["verdict"] as? String {
                if word != "TRANSFER" { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
                DispatchQueue.main.async { Ding.play(verdict: word) }
            } else if result["ding"] as? Bool == true {
                // "NEXT" shows: also felt, as the game is in front. Whether iOS vibrates for an app in the background is for a phone to show.
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
                DispatchQueue.main.async { Ding.play() }
            } else if result["miss"] as? Bool == true {
                DispatchQueue.main.async { Ding.play(missed: true) }
            }
        }
        // Also without a new read: the window must keep getting pictures.
        show(textReader.panel(mode: mode))
    }

    /// Not again when nothing is missing and the card below the model has not changed since it was read twice (the model
    /// itself always moves). Every 3 seconds in any case. On ocrQueue.
    private func wantsRead(_ pixels: CVPixelBuffer) -> Bool {
        guard let sampler = PixelSampler(pixels) else { return true }
        var now: [UInt8] = []
        now.reserveCapacity(40 * 60)
        for y in 0..<60 {
            for x in 0..<40 {
                now.append(sampler.rgb(x: (2 * x + 1) * sampler.width / 80, y: sampler.height * (45 + y * 52 / 60) / 100).g)
            }
        }
        let same = picture.count == now.count && zip(picture, now).filter { abs(Int($0) - Int($1)) > 16 }.count < now.count / 100
        sameReads = same ? sameReads + 1 : 0
        if !same { picture = now }
        let time = ProcessInfo.processInfo.systemUptime
        if complete && sameReads >= 2 && time - readAt < 3 { return false }
        readAt = time
        return true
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
            let due = !inBackground && now - lastThumbnail >= 1   // nobody sees it from the background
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
