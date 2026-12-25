#if canImport(ScreenCaptureKit)
import CoreVideo
import UIKit

/// Small pictures of the model area, one per Pokemon read, so the owner can confirm shiny, background and so on.
@available(iOS 27.0, *)
enum CropStore {
    private static let limit = 300   // about 6 MB; reads beyond it have no picture

    private static var folder: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("crops", isDirectory: true)
    }

    private static func file(_ index: Int) -> URL { folder.appendingPathComponent("\(index).jpg") }

    static func save(_ pixels: CVPixelBuffer, index: Int) {
        // reader.js MODEL is the same rectangle.
        guard index >= 0, index < limit,
              let image = PixelSampler(pixels)?.thumbnail(width: 240, part: CGRect(x: 0.12, y: 0.12, width: 0.76, height: 0.24)),
              let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.7)
        else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? jpeg.write(to: file(index), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func base64(_ index: Int) -> String {
        (try? Data(contentsOf: file(index)))?.base64EncodedString() ?? ""
    }

    static func clear() {
        try? FileManager.default.removeItem(at: folder)
    }
}
#endif
