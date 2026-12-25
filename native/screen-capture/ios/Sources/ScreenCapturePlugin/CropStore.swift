#if canImport(ScreenCaptureKit)
import CoreVideo
import UIKit

/// Small pictures of the model area, one per Pokemon read (file name: the read's id), so the owner can confirm shiny, background and so on.
@available(iOS 27.0, *)
enum CropStore {
    private static let limit = 1500   // about 30 MB; reads beyond it have no picture

    private static var folder: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("crops", isDirectory: true)
    }

    private static func file(_ id: String) -> URL {
        folder.appendingPathComponent(String(id.filter { $0.isLetter || $0.isNumber || $0 == "-" }) + ".jpg")
    }

    static func save(_ pixels: CVPixelBuffer, id: String) {
        // reader.js MODEL is the same rectangle.
        let count = (try? FileManager.default.contentsOfDirectory(atPath: folder.path))?.count ?? 0
        guard count < limit,
              let image = PixelSampler(pixels)?.thumbnail(width: 240, part: CGRect(x: 0.12, y: 0.12, width: 0.76, height: 0.24)),
              let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.7)
        else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? jpeg.write(to: file(id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func base64(_ id: String) -> String {
        (try? Data(contentsOf: file(id)))?.base64EncodedString() ?? ""
    }

    /// Removes every picture except those of `keep`: saved Pokemon still waiting for a yes or no.
    static func clear(keep: [String] = []) {
        let kept = Set(keep.map { file($0).lastPathComponent })
        for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where !kept.contains(name) {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }
}
#endif
