// Drives the Safari engine that ships with macOS (no download needed). One JSON command per line on stdin, one JSON answer per line on stdout.
import AppKit
import WebKit

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 390, height: 664), configuration: config)
view.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"
let window = NSWindow(contentRect: NSRect(x: -4000, y: -4000, width: 390, height: 664), styleMask: [.borderless], backing: .buffered, defer: false)
window.contentView = view
window.orderFrontRegardless()
// The window sits off screen; without this the page counts as hidden and animations never finish.
typealias SetFlag = @convention(c) (AnyObject, Selector, Bool) -> Void
let occlusion = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
if view.responds(to: occlusion) { unsafeBitCast(view.method(for: occlusion), to: SetFlag.self)(view, occlusion, false) }

func answer(_ value: Any?, _ error: String? = nil) {
  let body: [String: Any] = error == nil ? ["ok": value ?? NSNull()] : ["error": error!]
  let data = try! JSONSerialization.data(withJSONObject: body, options: [.fragmentsAllowed])
  FileHandle.standardOutput.write(data + Data([10]))
}
final class Navigation: NSObject, WKNavigationDelegate {
  func webView(_ v: WKWebView, didFinish n: WKNavigation!) { answer(true) }
  func webView(_ v: WKWebView, didFail n: WKNavigation!, withError e: Error) { answer(nil, "\(e)") }
  func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { answer(nil, "\(e)") }
}
let navigation = Navigation()
view.navigationDelegate = navigation

func run(_ line: String) {
  guard let c = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: String], let op = c["op"], let text = c["arg"] else { return answer(nil, "bad command") }
  switch op {
  case "goto": view.load(URLRequest(url: URL(string: text)!))
  case "js": view.callAsyncJavaScript(text, arguments: [:], in: nil, in: .page) { r in
    switch r { case .success(let v): answer(v as? String); case .failure(let e): answer(nil, "\((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e)") } }
  case "shot": view.takeSnapshot(with: nil) { image, e in
    guard let t = image?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) else { return answer(nil, "\(String(describing: e))") }
    try? png.write(to: URL(fileURLWithPath: text)); answer(true) }
  default: answer(nil, "unknown command")
  }
}
Thread.detachNewThread {
  while let line = readLine() { DispatchQueue.main.async { run(line) } }
  exit(0)
}
app.run()
