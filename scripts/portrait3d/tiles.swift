import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers
// tiles.swift img out kind x y w h ... : a mask per crop, so each crop gets the model's full resolution
let a = CommandLine.arguments
let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[1]) as CFURL, nil)!
let full = CIImage(cgImage: CGImageSourceCreateImageAtIndex(src, 0, nil)!)
let ctx = CIContext()
let raw = CIContext(options: [.workingColorSpace: NSNull()])
let H = full.extent.height
let t = a[4...].map { Double($0)! }
for i in stride(from: 0, to: t.count, by: 4) {
  let r = CGRect(x: t[i], y: H - t[i+1] - t[i+3], width: t[i+2], height: t[i+3])
  // lift the shadows so the model can see the figure against the dark rock
  let c = full.cropped(to: r).applyingFilter("CIExposureAdjust", parameters: ["inputEV": 1.3]).applyingFilter("CIGaussianBlur", parameters: ["inputRadius": 1.2]).cropped(to: r)
  let cg = ctx.createCGImage(c, from: r)!
  let h = VNImageRequestHandler(cgImage: cg, options: [:])
  var m: CIImage? = nil
  if a[3] == "fg" {
    let q = VNGenerateForegroundInstanceMaskRequest(); try? h.perform([q])
    if let o = q.results?.first, let b = try? o.generateScaledMaskForImage(forInstances: o.allInstances, from: h) { m = CIImage(cvPixelBuffer: b); print(i/4, "inst", o.allInstances.count) }
  } else {
    let q = VNGeneratePersonSegmentationRequest(); q.qualityLevel = .accurate; q.outputPixelFormat = kCVPixelFormatType_OneComponent8; try? h.perform([q])
    if let o = q.results?.first { let b = CIImage(cvPixelBuffer: o.pixelBuffer); print(i/4, "person", b.extent.size); m = b.transformed(by: CGAffineTransform(scaleX: r.width / b.extent.width, y: r.height / b.extent.height)) }
  }
  guard let mm = m, let out = raw.createCGImage(mm, from: CGRect(x: 0, y: 0, width: r.width, height: r.height), format: .L8, colorSpace: CGColorSpaceCreateDeviceGray()) else { print(i/4, "none"); continue }
  let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: "\(a[2])\(i/4).png") as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(d, out, nil); CGImageDestinationFinalize(d)
}
