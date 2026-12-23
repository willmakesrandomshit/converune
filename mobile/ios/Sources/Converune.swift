import SwiftUI
import WebKit

@main
struct Converune: App {
    @AppStorage("home") private var address = ""
    @State private var entry = "https://converune.wilbot.link/app"

    var body: some Scene {
        WindowGroup {
            if let home = valid(address) {
                Chat(home: home)
            } else {
                NavigationStack {
                    Form {
                        Section("Trusted HTTPS app URL") {
                            TextField("Server", text: $entry).keyboardType(.URL)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button("Connect") { address = entry }.disabled(valid(entry) == nil)
                        }
                        Text("The selected server supplies the chat interface. Use an address ending in /app. To reset this choice, remove the app and its data.")
                    }.navigationTitle("Converune")
                }
            }
        }
    }
    func valid(_ s: String) -> URL? {
        guard let url = URL(string:s), url.scheme == "https", url.host != nil,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              url.path.hasSuffix("/app") else { return nil }
        return url
    }
}

struct Chat: UIViewRepresentable {
    let home: URL
    func makeCoordinator() -> Policy { Policy(home) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let view = WKWebView(frame:.zero, configuration:config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        view.load(URLRequest(url:home))
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
    final class Policy: NSObject, WKNavigationDelegate, WKUIDelegate {
        let home: URL
        init(_ url: URL) { home = url }
        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, url.scheme == "https" else { decisionHandler(.cancel); return }
            if url.host == home.host && (url.port ?? 443) == (home.port ?? 443) && action.targetFrame != nil {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            }
        }
        func webView(_ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            let port = origin.port == 0 ? 443 : origin.port
            let ok = frame.isMainFrame && origin.protocol == "https" && origin.host == home.host && port == (home.port ?? 443)
            decisionHandler(ok ? .prompt : .deny)
        }
    }
}
