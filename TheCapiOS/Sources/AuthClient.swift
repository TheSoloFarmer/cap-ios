import Foundation

/// iOS twin of Auth.kt (Android) / Account (PC) - same Supabase GoTrue endpoints, same JSON shapes,
/// so the shared chat_http()/auth_* contract the web layer already expects just works unmodified.
enum AuthClient {
    private static func headers(_ jwt: String?) -> [String: String] {
        ["apikey": Config.supabaseAnonKey, "Authorization": "Bearer " + (jwt ?? Config.supabaseAnonKey), "Content-Type": "application/json"]
    }

    private static func parse(_ body: String) -> [String: Any]? {
        guard let d = body.data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
    }

    private static func persist(_ j: [String: Any]) {
        if let t = j["access_token"] as? String, !t.isEmpty { AuthStore.access = t }
        if let t = j["refresh_token"] as? String, !t.isEmpty { AuthStore.refresh = t }
        if let u = j["user"] as? [String: Any], let email = u["email"] as? String, !email.isEmpty { AuthStore.email = email }
    }

    static func signIn(email: String, password: String, done: @escaping ([String: Any]) -> Void) {
        guard !email.isEmpty, !password.isEmpty else { done(["ok": false, "reason": "bad_input"]); return }
        let body = (try? JSONSerialization.data(withJSONObject: ["email": email, "password": password])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        Net.postFull(Config.supabaseUrl + "/auth/v1/token?grant_type=password", body, headers(nil)) { r in
            guard let r = r else { done(["ok": false, "reason": "offline"]); return }
            guard (200...299).contains(r.code) else { done(["ok": false, "reason": (400...403).contains(r.code) ? "bad_credentials" : "signin_failed"]); return }
            guard let j = parse(r.body) else { done(["ok": false, "reason": "signin_failed"]); return }
            persist(j)
            done(["ok": true, "email": AuthStore.email.isEmpty ? email : AuthStore.email])
        }
    }

    static func signUp(email: String, password: String, done: @escaping ([String: Any]) -> Void) {
        guard !email.isEmpty, !password.isEmpty else { done(["ok": false, "reason": "bad_input"]); return }
        let body = (try? JSONSerialization.data(withJSONObject: ["email": email, "password": password])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        Net.postFull(Config.supabaseUrl + "/auth/v1/signup", body, headers(nil)) { r in
            guard let r = r else { done(["ok": false, "reason": "offline"]); return }
            guard (200...299).contains(r.code) else { done(["ok": false, "reason": "signup_failed"]); return }
            guard let j = parse(r.body) else { done(["ok": false, "reason": "signup_failed"]); return }
            if j["access_token"] != nil { persist(j); done(["ok": true, "email": email]) }
            else { done(["ok": true, "email": email, "reason": "confirm_email"]) }
        }
    }

    static func refreshNow(done: @escaping (String?) -> Void) {
        let rt = AuthStore.refresh
        guard !rt.isEmpty else { done(nil); return }
        let body = (try? JSONSerialization.data(withJSONObject: ["refresh_token": rt])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        Net.postFull(Config.supabaseUrl + "/auth/v1/token?grant_type=refresh_token", body, headers(nil)) { r in
            guard let r = r, (200...299).contains(r.code), let j = parse(r.body), let tok = j["access_token"] as? String, !tok.isEmpty else { done(nil); return }
            persist(j)
            done(tok)
        }
    }

    static func status(done: @escaping ([String: Any]) -> Void) {
        let token = AuthStore.access
        guard !token.isEmpty else { done(["ok": false, "reason": "signed_out", "configured": true]); return }
        // Supabase's /auth/v1/user is a GET; a tiny inline GET avoids widening Net's surface for phase 1.
        var req = URLRequest(url: URL(string: Config.supabaseUrl + "/auth/v1/user")!, timeoutInterval: 15)
        headers(token).forEach { req.setValue($1, forHTTPHeaderField: $0) }
        URLSession.shared.dataTask(with: req) { _, resp, _ in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if (200...299).contains(code) { done(["ok": true, "configured": true, "email": AuthStore.email]); return }
            if code == 401 {
                refreshNow { nt in
                    if let nt = nt { done(["ok": true, "configured": true, "email": AuthStore.email]); _ = nt }
                    else { done(["ok": false, "reason": "signed_out", "configured": true]) }
                }
                return
            }
            done(["ok": false, "reason": "offline", "configured": true])
        }.resume()
    }

    static func signOutLocal() { AuthStore.signOutLocal() }
}
