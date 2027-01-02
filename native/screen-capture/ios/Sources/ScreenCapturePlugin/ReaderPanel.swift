#if canImport(ScreenCaptureKit)
import AVFoundation
import AVKit
import CoreMedia
import UIKit

/// The floating window over the game: a Picture in Picture window fed with pictures we draw ourselves
/// (AVSampleBufferDisplayLayer content source). Needs the `audio` background mode, no entitlement. Main thread only.
/// No coloured edge: reader.js finds a tall window in the captured frames by its footer text, so that its own text is not read.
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

    /// The window's shape is chosen before it is made and never changes while it lives: iOS did not reshape it well.
    /// Keep or transfer has a tall window for its cards; every other reading has the flat strip.
    private var tall = false

    func shape(tall wanted: Bool) {
        if wanted == tall { return }
        if controller != nil { stop() }
        tall = wanted
    }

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
        let size = tall ? CGSize(width: 68, height: 120) : CGSize(width: 120, height: 30)
        let view = UIView(frame: CGRect(x: host.bounds.width - size.width - 16, y: host.bounds.height - size.height - 98, width: size.width, height: size.height))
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
        let card = lines.first(where: { $0.hasPrefix("@") }).flatMap { try? JSONSerialization.jsonObject(with: Data($0.dropFirst().utf8)) as? [String: Any] }
        let width = tall ? 540 : 900
        let height = tall ? 954 : 220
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
            if tall { drawTall(card, context, width: width, height: height) } else { strip(context, width: width, height: height) }
            UIGraphicsPopContext()
        }
        CVPixelBufferUnlockBaseAddress(pixels, [])
        enqueue(pixels)
    }

    /// The marks of reader.js panel(): one line of the strip each, cells apart by tabs, "mark label|value"; or the
    /// whole strip green when nothing is missing.
    private func strip(_ context: CGContext, width: Int, height: Int) {
        var inner = CGRect(x: 20, y: 20, width: width - 40, height: height - 40)   // the margin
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

    /// The tall window of Keep or transfer: the Pokemon's page as read (blue), then the verdict (green keep, red
    /// transfer, yellow check, gold for a shiny one). Without a card it lists what the strip would say. The pictures are
    /// the app's own sprites, from the web files inside the app.
    private func drawTall(_ card: [String: Any]?, _ context: CGContext, width: Int, height: Int) {
        func rgb(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> UIColor { UIColor(red: r / 255, green: g / 255, blue: b / 255, alpha: 1) }
        let text = { (key: String) -> String in card?[key] as? String ?? "" }
        let number = { (key: String) -> Int in (card?[key] as? NSNumber)?.intValue ?? 0 }
        let word = text("word"), shiny = (card?["shiny"] as? NSNumber)?.boolValue ?? false
        let (back, ink, accent): (UIColor, UIColor, UIColor) = shiny ? (rgb(255, 232, 150), rgb(74, 51, 0), rgb(160, 110, 0))
            : word == "KEEP" ? (rgb(228, 246, 234), rgb(15, 61, 34), rgb(30, 138, 71))
            : word == "TRANSFER" ? (rgb(253, 234, 234), rgb(74, 21, 17), rgb(192, 57, 43))
            : word == "CHECK" ? (rgb(255, 244, 214), rgb(74, 51, 0), rgb(176, 120, 0))
            : (rgb(232, 240, 253), rgb(16, 48, 94), rgb(26, 102, 210))
        let inner = CGRect(x: 14, y: 14, width: width - 28, height: height - 28)   // the margin
        context.setFillColor(back.cgColor)
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let left = inner.minX + 20, room = inner.width - 40
        var y = inner.minY + 22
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
        func box(_ rect: CGRect, _ color: UIColor, _ radius: CGFloat) {
            color.setFill()
            UIBezierPath(roundedRect: rect, cornerRadius: radius).fill()
        }
        func pill(_ value: String) {
            box(CGRect(x: left, y: y, width: room, height: 66), accent, 33)
            y += 11
            write(value, 36, .white, .center, weight: .heavy)
            y += 11
        }
        func picture(_ dex: Int, bottom: CGFloat) {
            let space = bottom - y
            guard dex > 0, space > 90, let url = Bundle.main.url(forResource: "\(dex)", withExtension: "webp", subdirectory: "public/sprites"),
                  let image = UIImage(contentsOfFile: url.path) else { return }
            let side = min(space, 330)
            image.draw(in: CGRect(x: inner.midX - side / 2, y: y + (space - side) / 2, width: side, height: side))
        }
        // reader.js ownWindow() finds the window by these two texts at these places: change them together.
        func footer() {
            y = inner.maxY - 48
            write("PROFESSOR", 28, accent)
            if let count = lines.last, count.hasPrefix("#") {
                y = inner.maxY - 48
                write(String(count.dropFirst()) + " read", 28, accent, .right)
            }
        }
        let moves = (card?["moves"] as? [String] ?? []).joined(separator: "  \u{00B7}  ")
        guard card != nil else {
            // No card: a line for each mark the strip would show, a red bar for one still missing.
            write("Reading", 30, accent)
            y += 10
            for line in lines where !line.hasPrefix("#") && !line.hasPrefix("@") {
                for cell in line.components(separatedBy: "\t") where y < inner.maxY - 120 {
                    let missing = cell.hasPrefix("\u{2610}")
                    let marked = missing || cell.hasPrefix("\u{2714}") || cell.hasPrefix("\u{2013}") || cell.hasPrefix("?")
                    let value = (marked ? String(cell.dropFirst(2)) : cell).replacingOccurrences(of: "|", with: "  ")
                    if missing { box(CGRect(x: left - 8, y: y - 2, width: room + 16, height: 46), rgb(192, 57, 43), 10) }
                    write(value, 34, missing ? .white : ink)
                    y += 6
                }
            }
            return footer()
        }
        if word.isEmpty {
            write(text("title"), 28, accent)
            y += 6
            write(text("name"), 54, ink, weight: .heavy)
            write([number("cp") > 0 ? "CP \(number("cp"))" : "", number("hp") > 0 ? "HP \(number("hp"))" : ""].filter { !$0.isEmpty }.joined(separator: "  \u{00B7}  "), 34, ink)
            if !text("iv").isEmpty { write("\(text("iv"))  \u{00B7}  \(number("pct"))%", 50, ink, weight: .heavy) }
            y += 6
            write(moves, 28, ink, weight: .semibold)
            write((card?["flags"] as? [String] ?? []).joined(separator: "  \u{00B7}  "), 26, accent)
            y += 14
            if card?["weight"] != nil {
                let half = (room - 12) / 2
                for (i, (label, value)) in [("WEIGHT", text("weight")), ("HEIGHT", text("height"))].enumerated() {
                    let x = left + CGFloat(i) * (half + 12)
                    box(CGRect(x: x, y: y, width: half, height: 92), .white, 18)
                    (label as NSString).draw(at: CGPoint(x: x + 16, y: y + 12), withAttributes: [.font: UIFont.systemFont(ofSize: 20, weight: .bold), .foregroundColor: accent])
                    ((value.isEmpty ? "not read" : value) as NSString).draw(at: CGPoint(x: x + 16, y: y + 42), withAttributes: [.font: UIFont.systemFont(ofSize: 32, weight: .heavy), .foregroundColor: ink])
                }
                y += 104
            }
            let missing = card?["missing"] as? [String] ?? []
            if !missing.isEmpty {
                box(CGRect(x: left - 8, y: y, width: room + 16, height: 50), rgb(192, 57, 43), 12)
                y += 6
                write("Missing: " + missing.joined(separator: ", "), 30, .white, .center)
                y += 14
            }
            picture(number("dex"), bottom: inner.maxY - 150)
            y = inner.maxY - 132
            if !text("pill").isEmpty { pill(text("pill")) }
            return footer()
        }
        write((card?["saved"] as? NSNumber)?.boolValue == true ? "In your box" : "Not saved yet", 28, accent)
        y += 6
        write((shiny ? "\u{2728} " : "") + text("name"), 54, ink, weight: .heavy)
        write(number("cp") > 0 ? "CP \(number("cp"))" : "CP hidden", 34, ink)
        write("\(text("iv"))  \u{00B7}  \(number("pct"))%", 50, ink, weight: .heavy)
        write(text("as").uppercased(), 26, accent)
        write(moves, 28, ink, weight: .semibold)
        y += 12
        pill(shiny ? "\(word) \u{00B7} SHINY" : word)
        write(text("why"), 28, ink, .center, weight: .semibold)
        if let best = card?["best"] as? [String: Any] {
            y += 10
            write("BEST \(best["league"] as? String ?? "")", 26, accent, .center)
            write("\(best["text"] as? String ?? "")  \(best["place"] as? String ?? "")", 70, ink, .center, weight: .heavy)
        }
        picture(number("art"), bottom: inner.maxY - 52)
        footer()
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
