#if canImport(ScreenCaptureKit)
import AVFoundation
import AVKit
import CoreMedia
import UIKit

/// The floating window over the game: a Picture in Picture window fed with pictures we draw ourselves
/// (AVSampleBufferDisplayLayer content source). Needs the `audio` background mode, no entitlement. Main thread only.
/// The first and last line must stay "PROFESSOR READER" / "PROFESSOR FOOTER" at 90% width: reader.js masks the window with them.
@available(iOS 27.0, *)
final class ReaderPanel: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    private let log = CaptureLog.shared
    private let layer = AVSampleBufferDisplayLayer()
    private var holder: UIView?
    private var controller: AVPictureInPictureController?
    private var observation: NSKeyValueObservation?
    private var lines: [String] = []
    private(set) var status = "off"

    func start(in host: UIView?) {
        if controller != nil { return }
        guard AVPictureInPictureController.isPictureInPictureSupported() else { return fail("not supported on this device") }
        guard let host else { return fail("no view to place it in") }
        do {
            // Mixes with the game's sound.
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            return fail("audio session: \(error.localizedDescription)")
        }
        // The layer has to be on screen for Picture in Picture to be possible.
        let view = UIView(frame: CGRect(x: host.bounds.width - 136, y: host.bounds.height - 200, width: 120, height: 96))
        view.autoresizingMask = [.flexibleLeftMargin, .flexibleTopMargin]
        view.isUserInteractionEnabled = false
        layer.frame = view.bounds
        layer.videoGravity = .resizeAspect
        view.layer.addSublayer(layer)
        host.addSubview(view)
        holder = view
        draw()

        let source = AVPictureInPictureController.ContentSource(sampleBufferDisplayLayer: layer, playbackDelegate: self)
        let pip = AVPictureInPictureController(contentSource: source)
        pip.delegate = self
        pip.requiresLinearPlayback = true
        pip.canStartPictureInPictureAutomaticallyFromInline = true
        controller = pip
        status = "waiting"
    }

    /// Opens the floating window now; if the system is not ready yet, as soon as it is.
    func open() {
        guard let controller, !controller.isPictureInPictureActive else { return }
        draw()
        observation = controller.observe(\.isPictureInPicturePossible, options: [.initial, .new]) { [weak self] pip, _ in
            DispatchQueue.main.async {
                guard let self, self.observation != nil, pip.isPictureInPicturePossible else { return }
                self.observation = nil
                pip.startPictureInPicture()
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            guard let self, self.observation != nil, self.controller === controller else { return }
            self.observation = nil
            self.fail("the system says it is not possible now")
        }
    }

    func update(_ newLines: [String]) {
        lines = newLines
        draw()
    }

    func stop() {
        observation = nil
        controller?.stopPictureInPicture()
        controller = nil
        holder?.removeFromSuperview()
        holder = nil
        layer.removeFromSuperlayer()
        status = "off"
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func fail(_ reason: String) {
        status = "failed: \(reason)"
        log.add("floating window \(status) (reading goes on)")
    }

    private func draw() {
        guard holder != nil else { return }
        let width = 600
        let height = 480
        var pixels: CVPixelBuffer?
        let attributes = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
        guard CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, attributes, &pixels) == kCVReturnSuccess, let pixels else { return }
        CVPixelBufferLockBaseAddress(pixels, [])
        if let context = CGContext(data: CVPixelBufferGetBaseAddress(pixels), width: width, height: height, bitsPerComponent: 8,
                                   bytesPerRow: CVPixelBufferGetBytesPerRow(pixels), space: CGColorSpaceCreateDeviceRGB(),
                                   bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) {
            context.translateBy(x: 0, y: CGFloat(height))
            context.scaleBy(x: 1, y: -1)
            context.setFillColor(UIColor.black.cgColor)
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
            UIGraphicsPushContext(context)
            drawSpanning("PROFESSOR READER", centerY: CGFloat(height) * 0.08, width: CGFloat(width))
            for (index, line) in lines.prefix(8).enumerated() {
                let color: UIColor = line.hasPrefix("✔") || line.hasPrefix("DONE") ? .systemGreen : .white
                // A long value (three moves) is written smaller, so it stays on one line.
                let natural = (line as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: 34, weight: .semibold)]).width
                let font = UIFont.systemFont(ofSize: max(18, min(34, 34 * 560 / max(natural, 1))), weight: .semibold)
                (line as NSString).draw(in: CGRect(x: 24, y: 74 + CGFloat(index) * 43, width: 560, height: 43),
                                        withAttributes: [.font: font, .foregroundColor: color])
            }
            drawSpanning("PROFESSOR FOOTER", centerY: CGFloat(height) * 0.92, width: CGFloat(width))
            UIGraphicsPopContext()
        }
        CVPixelBufferUnlockBaseAddress(pixels, [])
        enqueue(pixels)
    }

    private func drawSpanning(_ text: String, centerY: CGFloat, width: CGFloat) {
        let base = (text as NSString).size(withAttributes: [.font: UIFont.boldSystemFont(ofSize: 40)])
        let font = UIFont.boldSystemFont(ofSize: 40 * width * 0.9 / max(base.width, 1))
        let size = (text as NSString).size(withAttributes: [.font: font])
        (text as NSString).draw(at: CGPoint(x: (width - size.width) / 2, y: centerY - size.height / 2),
                                withAttributes: [.font: font, .foregroundColor: UIColor.systemYellow])
    }

    private func enqueue(_ pixels: CVPixelBuffer) {
        var format: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: pixels, formatDescriptionOut: &format)
        guard let format else { return }
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: pixels, formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample)
        guard let sample else { return }
        if let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true), CFArrayGetCount(attachments) > 0 {
            let first = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
            CFDictionarySetValue(first, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
                                 Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        }
        let renderer = layer.sampleBufferRenderer
        if renderer.status == .failed { renderer.flush() }
        renderer.enqueue(sample)
    }

    // MARK: - AVPictureInPictureControllerDelegate

    func pictureInPictureControllerDidStartPictureInPicture(_ pictureInPictureController: AVPictureInPictureController) {
        status = "on"
        log.add("floating window started")
        draw()
    }

    func pictureInPictureControllerDidStopPictureInPicture(_ pictureInPictureController: AVPictureInPictureController) {
        if controller === pictureInPictureController { status = "closed" }
        log.add("floating window closed")
    }

    func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, failedToStartPictureInPictureWithError error: any Error) {
        let e = error as NSError
        fail("\(e.domain) \(e.code) \(e.localizedDescription)")
    }

    // MARK: - AVPictureInPictureSampleBufferPlaybackDelegate (a live picture: always playing, no seeking)

    func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, setPlaying playing: Bool) {}

    func pictureInPictureControllerTimeRangeForPlayback(_ pictureInPictureController: AVPictureInPictureController) -> CMTimeRange {
        CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }

    func pictureInPictureControllerIsPlaybackPaused(_ pictureInPictureController: AVPictureInPictureController) -> Bool { false }

    func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, didTransitionToRenderSize newRenderSize: CMVideoDimensions) {
        draw()
    }

    func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, skipByInterval skipInterval: CMTime,
                                    completion completionHandler: @escaping () -> Void) {
        completionHandler()
    }
}
#endif
