#if canImport(ScreenCaptureKit)
import Foundation
import UIKit
import CoreMedia
import CoreVideo
import ScreenCaptureKit

/// Step 1 of live reading: present the system picker for the whole display, run a stream and count what arrives.
/// No OCR yet. Frames arrive on `queue`; all mutable counters are guarded by `lock`.
/// Follows Apple's "Capturing screen content on iOS" sample, without microphone, camera or recording.
@available(iOS 27.0, *)
final class CaptureEngine: NSObject, SCStreamOutput, SCStreamDelegate, SCContentSharingPickerObserver {
    private let queue = DispatchQueue(label: "professor.capture.frames")
    private let lock = NSLock()
    private let log = CaptureLog.shared

    // Main thread only.
    private var stream: SCStream?
    private var heartbeat: DispatchSourceTimer?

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

    func snapshot() -> [String: Any] {
        let now = ProcessInfo.processInfo.systemUptime
        return locked {
            recent.removeAll { now - $0 > 2 }
            return ["state": state, "mode": mode, "frames": frames, "backgroundFrames": backgroundFrames,
                    "width": width, "height": height, "fps": Double(recent.count) / 2, "thumbnail": thumbnail]
        }
    }

    // MARK: - Picker (main thread)

    func present(mode newMode: String) {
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
        log.add("picker presented, mode=\(newMode) available=\(picker.isAvailable)")
        picker.present()
    }

    func stop() {
        log.add("stop tapped (\(summary()))")
        tearDown()
    }

    private func tearDown() {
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
        }
        let newStream = SCStream(filter: filter, configuration: configuration, delegate: self)
        do {
            try newStream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        } catch {
            locked { state = "error" }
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
            } catch {
                guard self.stream === newStream else { return }
                self.stream = nil
                self.locked { self.state = "error" }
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

    // MARK: - SCContentSharingPickerObserver

    func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        DispatchQueue.main.async { self.begin(filter) }
    }

    func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        log.add("picker cancelled")
        DispatchQueue.main.async {
            if self.stream == nil { self.locked { self.state = "idle" } }
        }
    }

    func contentSharingPickerStartDidFailWithError(_ error: any Error) {
        log.add("picker failed to start: \(Self.describe(error))")
        DispatchQueue.main.async { self.locked { self.state = "error" } }
    }

    // MARK: - SCStreamDelegate

    func stream(_ stream: SCStream, didStopWithError error: any Error) {
        log.add("stream stopped: \(Self.describe(error))")
        DispatchQueue.main.async {
            guard self.stream === stream else { return }
            self.stream = nil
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

    /// A small grey picture from the CPU only: GPU rendering is not allowed while the app is in the background.
    /// The pixel format is the system's choice; the first brightness plane (YUV) or the green byte (BGRA) is sampled.
    private static func jpegThumbnail(_ pixels: CVPixelBuffer) -> String? {
        let format = CVPixelBufferGetPixelFormatType(pixels)
        let step: Int      // bytes from one pixel to the next
        let offset: Int    // the byte of a pixel that is sampled
        switch format {
        case kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange:
            (step, offset) = (1, 0)
        case kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange, kCVPixelFormatType_420YpCbCr10BiPlanarFullRange:
            (step, offset) = (2, 1)   // little-endian 16-bit: the high byte
        case kCVPixelFormatType_32BGRA:
            (step, offset) = (4, 1)
        default:
            return nil
        }
        CVPixelBufferLockBaseAddress(pixels, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
        let planar = CVPixelBufferIsPlanar(pixels)
        guard let base = planar ? CVPixelBufferGetBaseAddressOfPlane(pixels, 0) : CVPixelBufferGetBaseAddress(pixels) else { return nil }
        let stride = planar ? CVPixelBufferGetBytesPerRowOfPlane(pixels, 0) : CVPixelBufferGetBytesPerRow(pixels)
        let w = CVPixelBufferGetWidth(pixels)
        let h = CVPixelBufferGetHeight(pixels)
        guard w > 0, h > 0 else { return nil }
        let outWidth = min(180, w)
        let outHeight = max(1, h * outWidth / w)
        let bytes = base.assumingMemoryBound(to: UInt8.self)
        var grey = [UInt8](repeating: 0, count: outWidth * outHeight)
        for y in 0..<outHeight {
            let row = (y * h / outHeight) * stride
            for x in 0..<outWidth {
                grey[y * outWidth + x] = bytes[row + (x * w / outWidth) * step + offset]
            }
        }
        guard let provider = CGDataProvider(data: Data(grey) as CFData),
              let image = CGImage(width: outWidth, height: outHeight, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: outWidth,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: 0),
                                  provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.6)?.base64EncodedString()
    }
}
#endif
