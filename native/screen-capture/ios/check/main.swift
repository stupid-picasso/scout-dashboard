// Run by ios-build.yml on the Mac runner: PixelSampler must give the right colours for the formats the capture may deliver.
import CoreVideo
import Foundation

func buffer(_ format: OSType) -> CVPixelBuffer {
    var out: CVPixelBuffer?
    CVPixelBufferCreate(nil, 4, 4, format, [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary, &out)
    return out!
}

var failed = 0
func check(_ name: String, _ pixels: CVPixelBuffer, _ want: (Int, Int, Int)) {
    guard let sampler = PixelSampler(pixels) else { print("FAIL \(name): unsupported"); failed += 1; return }
    let c = sampler.rgb(x: 2, y: 2)
    let got = (Int(c.r), Int(c.g), Int(c.b))
    if abs(got.0 - want.0) > 4 || abs(got.1 - want.1) > 4 || abs(got.2 - want.2) > 4 { print("FAIL \(name): got \(got) want \(want)"); failed += 1 }
}

func fill(_ pixels: CVPixelBuffer, plane: Int, _ bytes: [UInt8]) {
    CVPixelBufferLockBaseAddress(pixels, [])
    let planar = CVPixelBufferIsPlanar(pixels)
    let base = (planar ? CVPixelBufferGetBaseAddressOfPlane(pixels, plane) : CVPixelBufferGetBaseAddress(pixels))!.assumingMemoryBound(to: UInt8.self)
    let stride = planar ? CVPixelBufferGetBytesPerRowOfPlane(pixels, plane) : CVPixelBufferGetBytesPerRow(pixels)
    let rows = planar ? CVPixelBufferGetHeightOfPlane(pixels, plane) : CVPixelBufferGetHeight(pixels)
    for y in 0..<rows { for x in 0..<stride { base[y * stride + x] = bytes[x % bytes.count] } }
    CVPixelBufferUnlockBaseAddress(pixels, [])
}

// The orange of a full IV bar, BGRA.
let bgra = buffer(kCVPixelFormatType_32BGRA)
fill(bgra, plane: 0, [50, 150, 230, 255])
check("BGRA", bgra, (230, 150, 50))

// Pure red in BT.709: video range Y 63, Cb 102, Cr 240; full range Y 54, Cb 99, Cr 255.
let video = buffer(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
fill(video, plane: 0, [63]); fill(video, plane: 1, [102, 240])
check("420 video range", video, (255, 0, 0))
let full = buffer(kCVPixelFormatType_420YpCbCr8BiPlanarFullRange)
fill(full, plane: 0, [54]); fill(full, plane: 1, [99, 255])
check("420 full range", full, (255, 0, 0))
let ten = buffer(kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange)
fill(ten, plane: 0, [0, 63]); fill(ten, plane: 1, [0, 102, 0, 240])
check("420 10 bit", ten, (255, 0, 0))

// Past the edges: the nearest pixel, never memory outside the buffer (reading there crashed the app).
for (name, pixels, want) in [("BGRA", bgra, (230, 150, 50)), ("420 full range", full, (255, 0, 0)), ("420 10 bit", ten, (255, 0, 0))] {
    for (x, y) in [(-100_000, 0), (0, -100_000), (100_000, 3), (3, 100_000), (Int.max, Int.min)] {
        guard let sampler = PixelSampler(pixels) else { break }
        let c = sampler.rgb(x: x, y: y)
        if abs(Int(c.r) - want.0) > 4 || abs(Int(c.g) - want.1) > 4 || abs(Int(c.b) - want.2) > 4 { print("FAIL \(name) at \(x),\(y)"); failed += 1 }
    }
}

print(failed == 0 ? "PixelSampler colours ok" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
