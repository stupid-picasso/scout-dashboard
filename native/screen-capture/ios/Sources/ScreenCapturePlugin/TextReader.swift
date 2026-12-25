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

    /// `data`: species, CP multipliers and move names from the web app (JSON), for reader.js.
    init(data: String = "") {
        context?.exceptionHandler = { _, value in CaptureLog.shared.add("reader.js error: \(value?.toString() ?? "?")") }
        if let url = Bundle.module.url(forResource: "reader", withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8) {
            context?.evaluateScript(source)
            reader = context?.evaluateScript("createReader()")
            if !data.isEmpty { reader?.invokeMethod("setData", withArguments: [data]) }
        } else {
            log.add("reader.js is missing from the app")
        }
    }

    /// Recognises the text of one frame and returns the reader's view of it.
    func read(_ pixels: CVPixelBuffer) -> [String: Any]? {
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
        let star = Self.star(pixels)
        if runs <= 3 || runs % 50 == 0 { log.add("star area: gold=\(star["gold"] ?? 0) around=\(star["around"] ?? 0)") }
        return reader?.invokeMethod("feed", withArguments: [lines, size[0], size[1], star])?.toDictionary() as? [String: Any]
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
                let gold = c.r > 200 && c.g > 140 && c.b < 90 && Int(c.r) - Int(c.b) > 130
                if x >= 0.84 && x < 0.96 && y >= 0.065 && y < 0.135 {
                    inside = (inside.gold + (gold ? 1 : 0), inside.all + 1)
                } else {
                    around = (around.gold + (gold ? 1 : 0), around.all + 1)
                }
            }
        }
        return ["gold": Double(inside.gold) / Double(max(inside.all, 1)), "around": Double(around.gold) / Double(max(around.all, 1))]
    }

    func setFlag(index: Int, flag: String, value: String) {
        reader?.invokeMethod("setFlag", withArguments: [index, flag, value])
    }

    func view() -> [String: Any] {
        reader?.invokeMethod("view", withArguments: [])?.toDictionary() as? [String: Any] ?? [:]
    }

    func panel(mode: String) -> [String] {
        reader?.invokeMethod("panel", withArguments: [mode])?.toArray() as? [String] ?? []
    }

    func text() -> String {
        reader?.invokeMethod("text", withArguments: [])?.toString() ?? ""
    }
}
#endif
