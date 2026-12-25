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
        return reader?.invokeMethod("feed", withArguments: [lines, size[0], size[1]])?.toDictionary() as? [String: Any]
    }

    func panel(mode: String) -> [String] {
        reader?.invokeMethod("panel", withArguments: [mode])?.toArray() as? [String] ?? []
    }

    func text() -> String {
        reader?.invokeMethod("text", withArguments: [])?.toString() ?? ""
    }
}
#endif
