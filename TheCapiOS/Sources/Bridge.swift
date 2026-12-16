import Foundation
import WebKit

/// Phase-1 native bridge: just enough handlers for the shared web UI to boot, sign in, run
/// Chats end to end, and play a video. Every other `AndroidApi.call(name, ...)` the shared
/// app.js/chat.js makes (hot scroll, torrents, Tube, books...) is unimplemented on purpose —
/// see README.md "What phase 1 does NOT do". Those calls degrade the same way the PC build
/// degrades today when a handler is missing: the JS side already expects `null`/an error object,
/// not a crash, because it already runs on three platforms that don't all implement everything.
final class Bridge {
    weak var webView: WKWebView?
    private var asyncSeq = 0

    /// `args` is already-decoded JSON (an array, per android-bridge.js's calling convention).
    /// Returns the JSON STRING to hand straight back as the synchronous XHR response body.
    func call(_ name: String, argsJson: String) -> String {
        let args = (argsJson.data(using: .utf8)).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [Any] ?? []
        func str(_ i: Int) -> String { (args.count > i ? args[i] as? String : nil) ?? "" }
        func boolArg(_ i: Int) -> Bool? { args.count > i ? args[i] as? Bool : nil }

        switch name {
        case "chat_seal":
            return jsonString(["v": Vault.seal(str(0))])
        case "chat_open":
            return jsonString(["v": Vault.open(str(0))])
        case "chat_notif":
            if let mode = args.first as? String { UserDefaults.standard.set(mode, forKey: "chat_notif_mode") }
            if let lock = boolArg(1) { UserDefaults.standard.set(lock, forKey: "chat_notif_lock") }
            return jsonString(["mode": UserDefaults.standard.string(forKey: "chat_notif_mode") ?? "generic",
                                "lock": UserDefaults.standard.bool(forKey: "chat_notif_lock")])
        case "chat_http":
            return asyncHandoff { done in ChatClient.http(pathAndQuery: str(0), bodyJson: str(1)) { done($0) } }
        case "auth_config":
            return jsonString(["ok": true, "configured": true, "mandatory": true])
        case "auth_has_session":
            let ok = !AuthStore.access.isEmpty
            return jsonString(["ok": ok, "grace": ok])
        case "auth_status":
            AuthClient.status { out in self.push(event: "auth_status", payload: out) }
            return jsonString(["ok": true, "pending": true])
        case "auth_sign_in", "auth_sign_up":
            let email = str(0), pass = str(1), mode = name == "auth_sign_in" ? "signin" : "signup"
            let fn = name == "auth_sign_in" ? AuthClient.signIn : AuthClient.signUp
            fn(email, pass) { out in var o = out; o["mode"] = mode; self.push(event: "auth_result", payload: o) }
            return jsonString(["ok": true, "pending": true])
        case "auth_sign_out":
            AuthClient.signOutLocal()
            return jsonString(["ok": true])
        case "play_native":
            DispatchQueue.main.async { NativePlayer.present(url: str(0), label: str(1)) }
            return "null"
        default:
            return "null"
        }
    }

    /// Mirrors android-bridge.js's own `{"__async":id}` + later `window.__capAsync({id,r})` contract
    /// (that file already handles this for EVERY call, not just chat_http — the Android native side
    /// uses it for its own slow/network handlers too, so this isn't an iOS-only invention).
    private func asyncHandoff(_ work: @escaping (@escaping (String) -> Void) -> Void) -> String {
        asyncSeq += 1
        let id = asyncSeq
        work { [weak self] resultJson in
            DispatchQueue.main.async {
                guard let self = self, let webView = self.webView else { return }
                let payload: [String: Any]
                if let d = resultJson.data(using: .utf8), let obj = (try? JSONSerialization.jsonObject(with: d)) {
                    payload = ["id": id, "r": obj]
                } else {
                    payload = ["id": id, "r": NSNull()]
                }
                let js = "window.__capAsync && window.__capAsync(\(self.jsonString(payload)))"
                webView.evaluateJavaScript(js, completionHandler: nil)
            }
        }
        return jsonString(["__async": id])
    }

    func push(event: String, payload: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let webView = self.webView else { return }
            let js = "window.__thecap_push && window.__thecap_push(\(self.jsonString(["event": event, "payload": payload])))"
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func jsonString(_ obj: [String: Any]) -> String {
        (try? JSONSerialization.data(withJSONObject: obj)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    }
}
