import Foundation

struct NetResp { let code: Int; let body: String }

/// Thin synchronous-callback wrapper so Bridge.swift reads like the Kotlin/Python it mirrors.
enum Net {
    static func postFull(_ url: String, _ bodyJson: String, _ headers: [String: String], done: @escaping (NetResp?) -> Void) {
        guard let u = URL(string: url) else { done(nil); return }
        var req = URLRequest(url: u, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.httpBody = bodyJson.data(using: .utf8)
        headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            guard let http = resp as? HTTPURLResponse else { done(nil); return }
            done(NetResp(code: http.statusCode, body: data.flatMap { String(data: $0, encoding: .utf8) } ?? ""))
        }.resume()
    }
}
