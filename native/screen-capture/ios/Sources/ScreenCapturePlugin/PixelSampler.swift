import CoreGraphics
import CoreVideo
import Foundation

/// Colour of single pixels of a captured frame, on the CPU (the GPU is not allowed in the background).
/// The system picks the pixel format: BGRA or bi-planar YUV (8 or 10 bit). The buffer is locked while the sampler lives.
final class PixelSampler {
    let width: Int
    let height: Int
    let colorSpace: CGColorSpace

    private let buffer: CVPixelBuffer
    private let isBGRA: Bool
    private let luma: UnsafeMutablePointer<UInt8>
    private let chroma: UnsafeMutablePointer<UInt8>?
    private let lumaStride: Int
    private let chromaStride: Int
    private let step: Int        // bytes of one sample: 1, or 2 for 10 bit
    private let fullRange: Bool
    private let kr: Double
    private let kb: Double

    init?(_ buffer: CVPixelBuffer) {
        let format = CVPixelBufferGetPixelFormatType(buffer)
        switch format {
        case kCVPixelFormatType_32BGRA:
            (isBGRA, step, fullRange) = (true, 4, true)
        case kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange:
            (isBGRA, step, fullRange) = (false, 1, false)
        case kCVPixelFormatType_420YpCbCr8BiPlanarFullRange:
            (isBGRA, step, fullRange) = (false, 1, true)
        case kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange:
            (isBGRA, step, fullRange) = (false, 2, false)
        case kCVPixelFormatType_420YpCbCr10BiPlanarFullRange:
            (isBGRA, step, fullRange) = (false, 2, true)
        default:
            return nil
        }
        self.buffer = buffer
        width = CVPixelBufferGetWidth(buffer)
        height = CVPixelBufferGetHeight(buffer)
        let primaries = CVBufferCopyAttachment(buffer, kCVImageBufferColorPrimariesKey, nil) as? String
        let name = primaries == kCVImageBufferColorPrimaries_P3_D65 as String ? CGColorSpace.displayP3 : CGColorSpace.sRGB
        colorSpace = CGColorSpace(name: name) ?? CGColorSpaceCreateDeviceRGB()
        let matrix = CVBufferCopyAttachment(buffer, kCVImageBufferYCbCrMatrixKey, nil) as? String
        (kr, kb) = matrix == kCVImageBufferYCbCrMatrix_ITU_R_601_4 as String ? (0.299, 0.114) : (0.2126, 0.0722)

        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        let planar = !isBGRA
        guard width > 0, height > 0,
              let first = planar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 0) : CVPixelBufferGetBaseAddress(buffer)
        else {
            CVPixelBufferUnlockBaseAddress(buffer, .readOnly)
            return nil
        }
        luma = first.assumingMemoryBound(to: UInt8.self)
        lumaStride = planar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 0) : CVPixelBufferGetBytesPerRow(buffer)
        chroma = planar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 1)?.assumingMemoryBound(to: UInt8.self) : nil
        chromaStride = planar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 1) : 0
    }

    deinit { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }

    func rgb(x wantedX: Int, y wantedY: Int) -> (r: UInt8, g: UInt8, b: UInt8) {
        // A region found from text at the edge of the screen may reach past it: never read outside the buffer.
        let x = min(max(wantedX, 0), width - 1)
        let y = min(max(wantedY, 0), height - 1)
        if isBGRA {
            let p = y * lumaStride + x * 4
            return (luma[p + 2], luma[p + 1], luma[p])
        }
        let high = step - 1   // 10 bit samples are little-endian 16 bit words: the high byte is enough
        var l = Double(luma[y * lumaStride + x * step + high])
        var cb = 0.0
        var cr = 0.0
        if let chroma {
            let p = (y / 2) * chromaStride + (x / 2) * 2 * step + high
            cb = Double(chroma[p]) - 128
            cr = Double(chroma[p + step]) - 128
        }
        if !fullRange {
            l = (l - 16) * 255 / 219
            cb *= 255.0 / 224
            cr *= 255.0 / 224
        }
        let r = l + 2 * (1 - kr) * cr
        let b = l + 2 * (1 - kb) * cb
        let g = (l - kr * r - kb * b) / (1 - kr - kb)
        func byte(_ v: Double) -> UInt8 { UInt8(max(0, min(255, v.rounded()))) }
        return (byte(r), byte(g), byte(b))
    }

    /// A small colour picture of the frame, or of the part given as fractions of it.
    func thumbnail(width outWidth: Int, part: CGRect = CGRect(x: 0, y: 0, width: 1, height: 1)) -> CGImage? {
        let left = max(0, Int(part.minX * CGFloat(width)))
        let top = max(0, Int(part.minY * CGFloat(height)))
        let partWidth = min(width - left, Int(part.width * CGFloat(width)))
        let partHeight = min(height - top, Int(part.height * CGFloat(height)))
        guard partWidth > 0, partHeight > 0 else { return nil }
        let w = min(outWidth, partWidth)
        let h = max(1, partHeight * w / partWidth)
        var out = [UInt8](repeating: 255, count: w * h * 4)
        for y in 0..<h {
            for x in 0..<w {
                let c = rgb(x: left + x * partWidth / w, y: top + y * partHeight / h)
                let p = (y * w + x) * 4
                out[p] = c.r
                out[p + 1] = c.g
                out[p + 2] = c.b
            }
        }
        guard let provider = CGDataProvider(data: Data(out) as CFData) else { return nil }
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: colorSpace,
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    }
}
