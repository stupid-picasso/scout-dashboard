#if canImport(ScreenCaptureKit)
import AVFoundation
import AVKit
import CoreMedia
import UIKit

/// The floating window over the game: a Picture in Picture window fed with pictures we draw ourselves
/// (AVSampleBufferDisplayLayer content source). Needs the `audio` background mode, no entitlement. Main thread only.
/// The magenta border must stay: TextReader.swift finds the window in the captured frames by it, so that our own text is not read.
@available(iOS 27.0, *)
final class ReaderPanel: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    private let log = CaptureLog.shared
    private let layer = AVSampleBufferDisplayLayer()
    private var holder: UIView?
    private var controller: AVPictureInPictureController?
    private var observation: NSKeyValueObservation?
    private var lines: [String] = []
    private(set) var status = "off"
    private var drawnAt: TimeInterval = 0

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
        let view = UIView(frame: CGRect(x: host.bounds.width - 136, y: host.bounds.height - 128, width: 120, height: 30))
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

    /// A new picture when the marks changed, else once a second (the window must keep getting pictures).
    func update(_ newLines: [String]) {
        if newLines == lines && ProcessInfo.processInfo.systemUptime - drawnAt < 1 { return }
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
        drawnAt = ProcessInfo.processInfo.systemUptime
        // As flat as two lines of marks; how flat iOS really lets the window be is not yet checked on a phone.
        // A verdict comes with a card: the window turns tall for it, and is a flat strip again for the next reading.
        let card = lines.first(where: { $0.hasPrefix("@") }).flatMap { try? JSONSerialization.jsonObject(with: Data($0.dropFirst().utf8)) as? [String: Any] }
        let width = card == nil ? 900 : 540
        let height = card == nil ? 220 : 800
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
            // The border: TextReader.swift finds the window in the captured frame by this colour, so that it is not read.
            context.setStrokeColor(UIColor(red: 1, green: 0, blue: 1, alpha: 1).cgColor)
            context.stroke(CGRect(x: 0, y: 0, width: width, height: height), width: 40)
            if let card { draw(card, context, width: width, height: height) } else { strip(context, width: width, height: height) }
            UIGraphicsPopContext()
        }
        CVPixelBufferUnlockBaseAddress(pixels, [])
        enqueue(pixels)
    }

    /// The marks of reader.js panel(): one line of the strip each, cells apart by tabs, "mark label|value"; or the
    /// whole strip green when nothing is missing.
    private func strip(_ context: CGContext, width: Int, height: Int) {
        var inner = CGRect(x: 20, y: 20, width: width - 40, height: height - 40)   // inside the border
        var lines = self.lines.filter { !$0.hasPrefix("@") }
        let centred = NSMutableParagraphStyle()
        centred.alignment = .center
        centred.lineBreakMode = .byTruncatingTail
        func write(_ text: String, _ box: CGRect, _ size: CGFloat, _ color: UIColor) {
            // A long value (a name) is written smaller, so that it fits its cell.
            let natural = (text as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: size, weight: .bold)]).width
            let fitted = max(20, min(size, size * (box.width - 6) / max(natural, 1)))
            (text as NSString).draw(in: box, withAttributes: [.font: UIFont.systemFont(ofSize: fitted, weight: .bold),
                                                              .foregroundColor: color, .paragraphStyle: centred])
        }
        // "#12", the count of Pokemon read: a column of its own on the right, large enough to read in a small window.
        if let last = lines.last, last.hasPrefix("#") {
            lines.removeLast()
            inner.size.width -= 160
            write(String(last.dropFirst()), CGRect(x: inner.maxX, y: inner.midY - 60, width: 160, height: 120), 96, .white)
        }
        if lines.first == "✓ NEXT" {
            context.setFillColor(UIColor.systemGreen.cgColor)
            context.fill(inner)
            if lines.count < 2 { return write("✓ NEXT", inner.insetBy(dx: 0, dy: 30), 100, .black) }
            write("✓ NEXT", CGRect(x: inner.minX, y: inner.minY + 4, width: inner.width, height: 130), 100, .black)
            return write(lines[1], CGRect(x: inner.minX, y: inner.maxY - 46, width: inner.width, height: 40), 32, .black)
        }
        // Step 1 of Keep or transfer: what the Pokemon's page showed, one line each.
        if lines.first?.hasPrefix("1/2") == true {
            let rowHeight = inner.height / CGFloat(lines.count)
            for (i, row) in lines.enumerated() {
                write(row, CGRect(x: inner.minX, y: inner.minY + CGFloat(i) * rowHeight + 2, width: inner.width, height: rowHeight - 2),
                      i == 0 ? 36 : 30, i == 0 ? .systemGreen : .white)
            }
            return
        }
        let verdicts: [String: UIColor] = ["KEEP": .systemGreen, "TRANSFER": .systemRed, "CHECK": .systemYellow]
        if let word = lines.first, let colour = verdicts[word] {
            // With league ranks: "KEEP: your best Great Raichu" and the ranks under it, on black. The dot has the colour.
            if lines.count > 2 {
                let dots = ["KEEP": "\u{1F7E2}", "TRANSFER": "\u{1F534}", "CHECK": "\u{1F7E1}"]
                let rows = ["\(dots[word] ?? "") \(word): \(lines[1])"] + Array(lines.dropFirst(2))
                let rowHeight = inner.height / CGFloat(rows.count)
                for (i, row) in rows.enumerated() {
                    write(row, CGRect(x: inner.minX, y: inner.minY + CGFloat(i) * rowHeight + 4, width: inner.width, height: rowHeight - 4),
                          i == 0 ? 46 : 38, .white)
                }
                return
            }
            context.setFillColor(colour.cgColor)
            context.fill(inner)
            write(word, CGRect(x: inner.minX, y: inner.minY + 4, width: inner.width, height: 130), 104, .black)
            return write(lines.count > 1 ? lines[1] : "", CGRect(x: inner.minX, y: inner.maxY - 46, width: inner.width, height: 40), 32, .black)
        }
        let marks: [Character] = ["✔", "☐", "–", "?"]
        guard let first = lines.first?.first, marks.contains(first) else {
            return write(lines.first ?? "", inner.insetBy(dx: 0, dy: 65), 40, .white)
        }
        let rowHeight = inner.height / CGFloat(max(lines.count, 1))
        for (row, line) in lines.enumerated() {
            let cells = line.components(separatedBy: "\t")
            // The name gets the room of two cells.
            let units = cells.reduce(0) { $0 + ($1.dropFirst(2).hasPrefix("NAME") ? 2 : 1) }
            var x = inner.minX
            for cell in cells {
                let mark = cell.first ?? "☐"
                let parts = cell.dropFirst(2).components(separatedBy: "|")
                let label = parts[0]
                let cellWidth = inner.width * CGFloat(label == "NAME" ? 2 : 1) / CGFloat(max(units, 1))
                let box = CGRect(x: x, y: inner.minY + CGFloat(row) * rowHeight, width: cellWidth, height: rowHeight)
                x += cellWidth
                if mark == "☐" {   // red block, so that it is seen at a glance: scroll to it
                    context.setFillColor(UIColor.systemRed.cgColor)
                    context.fill(box.insetBy(dx: 3, dy: 2))
                }
                let value = parts.count > 1 ? parts[1] : mark == "✔" ? "✓" : mark == "☐" ? "✗" : String(mark)
                let color: UIColor = mark == "☐" ? .white : mark == "✔" ? .systemGreen : .gray
                write(label, CGRect(x: box.minX, y: box.minY + 4, width: box.width, height: 30), 24, mark == "☐" ? .white : .lightGray)
                write(value, CGRect(x: box.minX, y: box.minY + 32, width: box.width, height: rowHeight - 34), 44, color)
            }
        }
    }

    /// The tall card of a verdict: green keep, red transfer, yellow check, gold for a shiny one. The picture is the
    /// app's own sprite, from the web files inside the app.
    private func draw(_ card: [String: Any], _ context: CGContext, width: Int, height: Int) {
        let text = { (key: String) -> String in card[key] as? String ?? "" }
        let number = { (key: String) -> Int in (card[key] as? NSNumber)?.intValue ?? 0 }
        let word = text("word"), shiny = (card["shiny"] as? NSNumber)?.boolValue ?? false
        func rgb(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> UIColor { UIColor(red: r / 255, green: g / 255, blue: b / 255, alpha: 1) }
        let (back, ink, accent): (UIColor, UIColor, UIColor) = shiny ? (rgb(255, 232, 150), rgb(74, 51, 0), rgb(160, 110, 0))
            : word == "KEEP" ? (rgb(228, 246, 234), rgb(15, 61, 34), rgb(30, 138, 71))
            : word == "TRANSFER" ? (rgb(253, 234, 234), rgb(74, 21, 17), rgb(192, 57, 43))
            : (rgb(255, 244, 214), rgb(74, 51, 0), rgb(176, 120, 0))
        let inner = CGRect(x: 20, y: 20, width: width - 40, height: height - 40)   // inside the border
        context.setFillColor(back.cgColor)
        context.fill(inner)
        let left = inner.minX + 14, room = inner.width - 28
        var y = inner.minY + 14
        func write(_ value: String, _ size: CGFloat, _ color: UIColor, _ align: NSTextAlignment = .left, weight: UIFont.Weight = .bold) {
            if value.isEmpty { return }
            let style = NSMutableParagraphStyle()
            style.alignment = align
            style.lineBreakMode = .byTruncatingTail
            let natural = (value as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: size, weight: weight)]).width
            let fitted = max(20, min(size, size * (room - 6) / max(natural, 1)))
            let line = ceil(size * 1.22)
            (value as NSString).draw(in: CGRect(x: left, y: y, width: room, height: line),
                                     withAttributes: [.font: UIFont.systemFont(ofSize: fitted, weight: weight), .foregroundColor: color, .paragraphStyle: style])
            y += line
        }
        write((shiny ? "\u{2728} " : "") + text("name"), 52, ink)
        write(number("cp") > 0 ? "CP \(number("cp"))" : "CP hidden", 30, ink)
        write("\(text("iv"))  \u{00B7}  \(number("pct"))%", 46, ink, weight: .heavy)
        write((card["moves"] as? [String] ?? []).joined(separator: "  \u{00B7}  "), 26, ink, weight: .semibold)
        y += 8
        let pill = CGRect(x: left, y: y, width: room, height: 62)
        accent.setFill()
        UIBezierPath(roundedRect: pill, cornerRadius: 31).fill()
        y += 9
        write(shiny ? "\(word) \u{00B7} SHINY" : word, 36, .white, .center, weight: .heavy)
        y += 10
        write(text("why"), 26, ink, .center, weight: .semibold)
        if let best = card["best"] as? [String: Any] {
            y += 4
            write("BEST \((best["league"] as? String ?? "").uppercased()) \u{00B7} \(best["name"] as? String ?? "")", 24, accent, .center)
            write("\(best["text"] as? String ?? "")  \(best["place"] as? String ?? "")", 56, ink, .center, weight: .heavy)
        }
        for rank in card["ranks"] as? [String] ?? [] { write(rank, 24, ink, .center, weight: .regular) }
        // The picture takes the room that is left.
        let space = inner.maxY - y - 44
        if number("dex") > 0, space > 80, let url = Bundle.main.url(forResource: "\(number("dex"))", withExtension: "webp", subdirectory: "public/sprites"),
           let picture = UIImage(contentsOfFile: url.path) {
            let side = min(space, 260)
            picture.draw(in: CGRect(x: inner.midX - side / 2, y: y + (space - side) / 2, width: side, height: side))
        }
        y = inner.maxY - 40
        write("PROFESSOR", 22, accent)
        if let count = lines.last, count.hasPrefix("#") {
            y = inner.maxY - 40
            write(String(count.dropFirst()) + " read", 22, accent, .right)
        }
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
        // Pictures the window has not taken are dropped, never piled up.
        if renderer.status == .failed || !renderer.isReadyForMoreMediaData { renderer.flush() }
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
