import UIKit
import WebKit

/// Hosts the SAME web/ folder the phone and PC builds use (app.js, chat.js, chat-crypto.js,
/// style.css, index.html - copied verbatim, see Web/README in this target). The only new file
/// is ios-bridge.js, which defines window.AndroidApi.call the way android-bridge.js already
/// expects it to exist - everything downstream of that one function is untouched shared code.
final class ViewController: UIViewController, WKURLSchemeHandler, WKUIDelegate {
    private var webView: WKWebView!
    private let bridge = Bridge()

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "capbridge")
        config.allowsInlineMediaPlayback = true
        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.uiDelegate = self
        view.addSubview(webView)
        bridge.webView = webView

        guard let webRoot = Bundle.main.url(forResource: "Web", withExtension: nil),
              let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") else {
            fatalError("Web/ folder missing from the app bundle - see project.yml resources")
        }
        webView.loadFileURL(index, allowingReadAccessTo: webRoot)
    }

    // MARK: WKURLSchemeHandler - capbridge://call/<handler>?a=<urlencoded JSON args array>
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let url = urlSchemeTask.request.url
        let name = url?.lastPathComponent ?? url?.host ?? ""
        let argsJson = URLComponents(url: url ?? URL(string: "capbridge://x")!, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "a" })?.value ?? "[]"
        let resultJson = bridge.call(name, argsJson: argsJson)
        let data = resultJson.data(using: .utf8) ?? Data()
        let response = URLResponse(url: url!, mimeType: "application/json", expectedContentLength: data.count, textEncodingName: "utf-8")
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
