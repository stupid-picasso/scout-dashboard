#if canImport(ScreenCaptureKit)
import CoreML
import CoreVideo
import JavaScriptCore
import Vision

/// Apple Vision text recognition plus reader.js (run in JavaScriptCore, so it works in the background).
/// Use from one queue only.
@available(iOS 27.0, *)
final class TextReader {
    private let context = JSContext()
    private var reader: JSValue?
    private let log = CaptureLog.shared
    private var runs = 0
    private var lastError = ""
    private let store: String
    private var saved = ""

    /// The file the reads of a list are kept in: "reads" (details) or "tag" (tag pass).
    static func file(_ store: String) -> URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("\(store).json")
    }

    /// `data`: species, CP multipliers and move names from the web app (JSON), for reader.js. The reads kept in `store` come back.
    init(data: String = "", store: String = "reads") {
        self.store = store
        context?.exceptionHandler = { _, value in CaptureLog.shared.add("reader.js error: \(value?.toString() ?? "?")") }
        // Keep or transfer ranks, and a hidden CP is worked out, with the web app's own pokemon-mechanics.js, so that both
        // work with the web view asleep.
        if let url = Bundle.main.url(forResource: "pokemon-mechanics", withExtension: "js", subdirectory: "public"),
           let source = try? String(contentsOf: url, encoding: .utf8) {
            context?.evaluateScript("var window = this; function Event() {} window.dispatchEvent = function () {};")
            context?.evaluateScript(source)
            if context?.evaluateScript("typeof PokemonMechanics")?.toString() != "object" { log.add("pokemon-mechanics.js did not load") }
        }
        if let url = Bundle.module.url(forResource: "reader", withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8) {
            context?.evaluateScript(source)
            reader = context?.evaluateScript("createReader()")
            if !data.isEmpty { reader?.invokeMethod("setData", withArguments: [data]) }
            if let kept = try? String(contentsOf: Self.file(store), encoding: .utf8) {
                saved = kept
                reader?.invokeMethod("load", withArguments: [kept])
            }
        } else {
            log.add("reader.js is missing from the app")
        }
    }

    /// Recognises the text of one frame and returns the reader's view of it.
    /// `times`: how often the same picture counts (a screenshot; a live frame counts once).
    func read(_ pixels: CVPixelBuffer, times: Int = 1) -> [String: Any]? {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.recognitionLanguages = ["en-US"]
        // CPU only: the GPU is not available while the app is in the background.
        if let stages = try? request.supportedComputeStageDevices {
            for (stage, devices) in stages {
                let cpu = devices.first { if case .cpu = $0 { return true } else { return false } }
                if let cpu { request.setComputeDevice(cpu, for: stage) }
            }
        }
        let started = Date()
        do {
            try VNImageRequestHandler(cvPixelBuffer: pixels, options: [:]).perform([request])
        } catch {
            if error.localizedDescription != lastError {
                lastError = error.localizedDescription
                log.add("text recognition failed: \(lastError)")
            }
            return nil
        }
        // Vision's boxes have their origin at the bottom left.
        let lines: [[String: Any]] = (request.results ?? []).compactMap { observation in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            let box = observation.boundingBox
            return ["t": text, "x": Double(box.minX), "y": Double(1 - box.maxY), "w": Double(box.width), "h": Double(box.height)]
        }
        runs += 1
        if runs <= 3 || runs % 50 == 0 {
            log.add("text read #\(runs): \(lines.count) lines in \(Int(Date().timeIntervalSince(started) * 1000)) ms")
        }
        let size = [CVPixelBufferGetWidth(pixels), CVPixelBufferGetHeight(pixels)]
        var screen: [String: Any] = Self.star(pixels)
        screen["panel"] = Self.panelRect(pixels)
        // The mega level circles: reader.js says where to look (from the text beside them) and counts them.
        if let region = reader?.invokeMethod("megaRegion", withArguments: [lines])?.toArray() as? [Double], region.count == 4 {
            screen["circles"] = Self.grid(pixels, region)
        }
        // The appraisal bars, the same way: reader.js finds them by their names.
        if let regions = reader?.invokeMethod("barRegions", withArguments: [lines])?.toArray() as? [[Double]], regions.count == 3 {
            screen["bars"] = regions.map { Self.grid(pixels, $0) }
        }
        // The sky above the white card, for a shiny Pokemon's sparkles: only while the reader can still use it.
        if reader?.invokeMethod("wantsSky", withArguments: [lines])?.toBool() == true { screen["sky"] = Self.sky(pixels) }
        if runs <= 3 || runs % 50 == 0 { log.add("star area: gold=\(screen["gold"] ?? 0) around=\(screen["around"] ?? 0), window at \(screen["panel"] ?? [])") }
        var out: [String: Any]?
        var crop: Any?
        var debug: [String] = []
        for _ in 0..<max(1, times) {
            out = reader?.invokeMethod("feed", withArguments: [lines, size[0], size[1], screen])?.toDictionary() as? [String: Any]
            crop = out?["cropFor"] ?? crop
            debug += out?["debug"] as? [String] ?? []
        }
        out?["cropFor"] = crop
        out?["debug"] = debug
        return out
    }

    /// Where our floating window is in the frame: the box around the pixels of its magenta border, as fractions. Empty when
    /// there is none. A box counts only when most of its four sides have the colour, so a magenta picture in the game does not.
    private static func panelRect(_ pixels: CVPixelBuffer) -> [Double] {
        guard let sampler = PixelSampler(pixels) else { return [] }
        let (columns, rows) = (200, 430)
        var hit = [Bool](repeating: false, count: columns * rows)
        var (left, right, top, bottom) = (columns, -1, rows, -1)
        for y in 0..<rows {
            for x in 0..<columns {
                let c = sampler.rgb(x: x * sampler.width / columns, y: y * sampler.height / rows)
                guard c.r > 200, c.b > 200, c.g < 70 else { continue }
                hit[y * columns + x] = true
                (left, right, top, bottom) = (min(left, x), max(right, x), min(top, y), max(bottom, y))
            }
        }
        guard right - left > columns / 8, bottom - top > rows / 50 else { return [] }
        let side = { (count: Int, at: (Int) -> Bool) in Double((0..<count).filter(at).count) / Double(count) }
        let across = right - left + 1
        let down = bottom - top + 1
        let sides = [side(across) { hit[top * columns + left + $0] }, side(across) { hit[bottom * columns + left + $0] },
                     side(down) { hit[(top + $0) * columns + left] }, side(down) { hit[(top + $0) * columns + right] }]
        // The thin strip's short sides are mostly rounded corners, so its two long sides are enough.
        guard sides.filter({ $0 > 0.5 }).count >= 3 || (sides[0] > 0.6 && sides[1] > 0.6) else { return [] }
        return [Double(left) / Double(columns), Double(top) / Double(rows), Double(right + 1) / Double(columns), Double(bottom + 1) / Double(rows)]
    }

    /// RGB of a 200 x 24 grid over a part of the frame, row by row.
    private static func grid(_ pixels: CVPixelBuffer, _ region: [Double]) -> [Int] {
        // Int() traps on a number that is not finite or too large: reader.js sends neither, and this does not rely on it.
        guard region.count == 4, region.allSatisfy({ $0.isFinite && $0 >= 0 && $0 <= 1 }), let sampler = PixelSampler(pixels) else { return [] }
        var out: [Int] = []
        out.reserveCapacity(200 * 24 * 3)
        for yi in 0..<24 {
            for xi in 0..<200 {
                let x = region[0] + (region[2] - region[0]) * (Double(xi) + 0.5) / 200
                let y = region[1] + (region[3] - region[1]) * (Double(yi) + 0.5) / 24
                let c = sampler.rgb(x: Int(x * Double(sampler.width)), y: Int(y * Double(sampler.height)))
                out += [Int(c.r), Int(c.g), Int(c.b)]
            }
        }
        return out
    }

    /// Whiteness (the smallest of r, g, b) of the frame from 7% to 33% of its height, 592 cells wide, each the mean of
    /// four pixels, row by row (reader.js SKY).
    private static func sky(_ pixels: CVPixelBuffer) -> [String: Any] {
        guard let sampler = PixelSampler(pixels) else { return [:] }
        let width = 592
        let height = Int((0.26 * Double(sampler.height) * Double(width) / Double(sampler.width)).rounded())
        let cell = Double(sampler.width) / Double(width)
        let top = 0.07 * Double(sampler.height)
        var out = [Int](repeating: 0, count: width * height)
        for y in 0..<height {
            for x in 0..<width {
                var sum = 0
                for (dx, dy) in [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)] {
                    let c = sampler.rgb(x: Int((Double(x) + dx) * cell), y: Int(top + (Double(y) + dy) * cell))
                    sum += Int(min(c.r, c.g, c.b))
                }
                out[y * width + x] = sum / 4
            }
        }
        return ["w": width, "h": height, "v": out]
    }

    /// The share of gold pixels where the favourite star sits (reader.js STAR) and in the band around it.
    private static func star(_ pixels: CVPixelBuffer) -> [String: Double] {
        guard let sampler = PixelSampler(pixels) else { return ["gold": 0, "around": 1] }
        var inside = (gold: 0, all: 0)
        var around = (gold: 0, all: 0)
        for yi in 0..<110 {
            for xi in 0..<180 {
                let x = 0.81 + 0.18 * Double(xi) / 180
                let y = 0.045 + 0.11 * Double(yi) / 110
                let c = sampler.rgb(x: Int(x * Double(sampler.width)), y: Int(y * Double(sampler.height)))
                let gold = c.r > 200 && c.g > 140 && c.b < 130 && Int(c.r) - Int(c.b) > 80
                if x >= 0.84 && x < 0.96 && y >= 0.065 && y < 0.135 {
                    inside = (inside.gold + (gold ? 1 : 0), inside.all + 1)
                } else {
                    around = (around.gold + (gold ? 1 : 0), around.all + 1)
                }
            }
        }
        return ["gold": Double(inside.gold) / Double(max(inside.all, 1)), "around": Double(around.gold) / Double(max(around.all, 1))]
    }

    func setFlag(id: String, flag: String, value: String) {
        reader?.invokeMethod("setFlag", withArguments: [id, flag, value])
    }

    /// The Pokemon on screen is kept even if it was not read often enough yet (a stopped stream).
    func flush() -> [String: Any] {
        reader?.invokeMethod("flush", withArguments: [])?.toDictionary() as? [String: Any] ?? [:]
    }

    func setMode(_ mode: String) {
        reader?.invokeMethod("setMode", withArguments: [mode])
    }

    /// Writes the reads to their file when they changed.
    func persist() {
        guard let now = reader?.invokeMethod("save", withArguments: [])?.toString(), now != saved else { return }
        saved = now
        let url = Self.file(store)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(now.utf8).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func view() -> [String: Any] {
        reader?.invokeMethod("view", withArguments: [])?.toDictionary() as? [String: Any] ?? [:]
    }

    func panel(mode: String) -> [String] {
        let lines = reader?.invokeMethod("panel", withArguments: [mode])?.toArray() as? [String] ?? []
        // The last entry is the running count; the window draws it in its own column. The list pass counts tiles itself.
        if mode == "grid" { return lines }
        // A verdict also has a card (reader.js card()): the window draws that, tall, in place of the strip.
        let card = reader?.invokeMethod("card", withArguments: [mode])?.toString() ?? ""
        return lines + (card.hasPrefix("{") ? ["@" + card] : []) + ["#\(reader?.invokeMethod("count", withArguments: [mode])?.toInt32() ?? 0)"]
    }

    func text() -> String {
        reader?.invokeMethod("text", withArguments: [])?.toString() ?? ""
    }
}
#endif
