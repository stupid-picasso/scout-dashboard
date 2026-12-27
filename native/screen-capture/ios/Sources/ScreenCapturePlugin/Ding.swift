#if canImport(ScreenCaptureKit)
import AVFoundation

/// A short two-note sound for a completely read Pokemon. Made here, so no sound file is bundled. It mixes with the game's
/// sound and plays through the same audio session as the floating window (background mode `audio`). Main thread only.
enum Ding {
    static var on: Bool {
        get { UserDefaults.standard.object(forKey: "readerDing") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "readerDing") }
    }
    /// Keep or transfer: the phone says the verdict instead of the notes.
    static var speaks: Bool {
        get { UserDefaults.standard.object(forKey: "readerSpeak") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "readerSpeak") }
    }
    private static var player: AVAudioPlayer?
    private static let voice = AVSpeechSynthesizer()

    /// `missed`: the Pokemon was left with something missing. Two falling notes; the "read" sound rises.
    static func play(missed: Bool = false, verdict: String? = nil) {
        let spoken = speaks ? verdict.flatMap { verdicts[$0] != nil ? $0.lowercased() : nil } : nil
        guard on || spoken != nil else { return }
        do {
            // The same session as the floating window: speech mixes with the game's sound and does not stop it or the capture.
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
            try AVAudioSession.sharedInstance().setActive(true)
            if let spoken {
                voice.stopSpeaking(at: .immediate)   // only the Pokemon on screen matters
                let utterance = AVSpeechUtterance(string: spoken)
                utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
                voice.speak(utterance)
                return
            }
            player = try AVAudioPlayer(data: verdict.flatMap { verdicts[$0] } ?? (missed ? low : wav))
            if player?.play() != true { CaptureLog.shared.add("ding did not play") }
        } catch {
            CaptureLog.shared.add("ding failed: \(error.localizedDescription)")
        }
    }

    /// Keep or transfer: three rising notes; one long low note; the same middle note twice.
    private static let verdicts: [String: Data] = [
        "KEEP": tones([(660, 0.1), (880, 0.1), (1320, 0.25)]),
        "TRANSFER": tones([(196, 0.6)]),
        "CHECK": tones([(587, 0.12), (0, 0.08), (587, 0.12)]),
    ]
    private static let wav = tones([(880, 0.1), (1320, 0.15)])
    private static let low = tones([(440, 0.15), (294, 0.3)])

    /// 16-bit mono WAV of the notes (Hz, seconds), each fading out.
    private static func tones(_ notes: [(Double, Double)]) -> Data {
        let rate = 22_050
        var samples: [Int16] = []
        for (frequency, seconds) in notes {
            let count = Int(Double(rate) * seconds)
            for i in 0..<count {
                let fade = 1 - Double(i) / Double(count)
                samples.append(Int16(sin(2 * .pi * frequency * Double(i) / Double(rate)) * fade * 24_000))
            }
        }
        var data = Data()
        func text(_ s: String) { data.append(contentsOf: s.utf8) }
        func number<T: FixedWidthInteger>(_ n: T) { withUnsafeBytes(of: n.littleEndian) { data.append(contentsOf: $0) } }
        let bytes = UInt32(samples.count * 2)
        text("RIFF"); number(36 + bytes); text("WAVEfmt ")
        number(UInt32(16)); number(UInt16(1)); number(UInt16(1))
        number(UInt32(rate)); number(UInt32(rate * 2)); number(UInt16(2)); number(UInt16(16))
        text("data"); number(bytes)
        samples.forEach { number($0) }
        return data
    }
}
#endif
