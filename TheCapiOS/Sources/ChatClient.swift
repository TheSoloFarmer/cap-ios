import Foundation

/// iOS twin of ChatNative.http (Android) / chat.py's http() (PC): same path allow-list, same
/// one-shot 401-refresh-and-retry, same "_code" field appended so chat.js's existing error
/// handling (which already expects this shape from the other two platforms) needs no changes.
enum ChatClient {
    static func http(pathAndQuery: String, bodyJson: String, done: @escaping (String) -> Void) {
        guard pathAndQuery.hasPrefix("/"), !pathAndQuery.contains(".."), pathAndQuery.count <= 300 else {
            done(#"{"error":"bad"}"#); return
        }
        let token = AuthStore.access
        guard !token.isEmpty else { done(#"{"error":"signed_out"}"#); return }

        func call(_ t: String, retried: Bool) {
            Net.postFull(Config.capChatBase + pathAndQuery, bodyJson.isEmpty ? "{}" : bodyJson,
                         ["Authorization": "Bearer " + t, "Content-Type": "application/json", "Accept": "application/json"]) { r in
                guard let r = r else { done(#"{"error":"offline"}"#); return }
                if r.code == 401, !retried {
                    AuthClient.refreshNow { nt in
                        if let nt = nt { call(nt, retried: true) } else { done(withCode(r.body, r.code)) }
                    }
                    return
                }
                done(withCode(r.body, r.code))
            }
        }
        call(token, retried: false)
    }

    private static func withCode(_ body: String, _ code: Int) -> String {
        guard let d = body.data(using: .utf8),
              var obj = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else {
            return (try? String(data: JSONSerialization.data(withJSONObject: ["error": "bad_reply", "_code": code]), encoding: .utf8)) ?? "{\"error\":\"bad_reply\"}"
        }
        obj["_code"] = code
        return (try? String(data: JSONSerialization.data(withJSONObject: obj), encoding: .utf8)) ?? "{\"error\":\"bad_reply\"}"
    }
}
