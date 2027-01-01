// Reads the QR codes in pictures, as a phone's camera would, with macOS's own Vision. A PDF's first page is drawn at 203 dots an inch, as a receipt printer does.
//   swiftc -O decode.swift -o <work>/decode && <work>/decode a.png slip.pdf
import AppKit
import Vision

func picture(_ path: String) -> CGImage? {
  guard path.hasSuffix(".pdf") else { return NSImage(contentsOfFile: path)?.cgImage(forProposedRect: nil, context: nil, hints: nil) }
  guard let page = CGPDFDocument(URL(fileURLWithPath: path) as CFURL)?.page(at: 1) else { return nil }
  let box = page.getBoxRect(.mediaBox), scale = 203.0 / 72
  let (width, height) = (Int(box.width * scale), Int(box.height * scale))
  guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return nil }
  context.setFillColor(gray: 1, alpha: 1)
  context.fill(CGRect(x: 0, y: 0, width: width, height: height))
  context.scaleBy(x: scale, y: scale)
  context.drawPDFPage(page)
  guard let image = context.makeImage() else { return nil }
  let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
  try? png?.write(to: URL(fileURLWithPath: path + ".png"))
  return image
}

let answers: [[String: Any]] = CommandLine.arguments.dropFirst().map { path in
  guard let image = picture(path) else { return ["path": path, "error": "unreadable"] }
  let request = VNDetectBarcodesRequest()
  request.symbologies = [.qr]
  try? VNImageRequestHandler(cgImage: image).perform([request])
  let found = (request.results ?? []).map { code in ["text": code.payloadStringValue ?? "", "width": Int(code.boundingBox.width * Double(image.width))] as [String: Any] }
  return ["path": path, "codes": found]
}
print(String(data: try! JSONSerialization.data(withJSONObject: answers), encoding: .utf8)!)
