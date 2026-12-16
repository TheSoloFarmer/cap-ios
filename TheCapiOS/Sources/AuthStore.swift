import Foundation
import Security

/// iOS twin of SettingsStore's auth* fields (Android) / Account's token fields (PC).
/// Supabase access/refresh tokens only; never the password itself.
enum AuthStore {
    private static let service = "app.thecap.auth"

    private static func set(_ key: String, _ value: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
        SecItemDelete(query as CFDictionary)
        guard !value.isEmpty, let data = value.data(using: .utf8) else { return }
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    private static func get(_ key: String) -> String {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key, kSecReturnData as String: true]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return "" }
        return String(data: data, encoding: .utf8) ?? ""
    }

    static var access: String { get { get("access") } set { set("access", newValue) } }
    static var refresh: String { get { get("refresh") } set { set("refresh", newValue) } }
    static var email: String { get { get("email") } set { set("email", newValue) } }

    static func signOutLocal() { access = ""; refresh = "" }
}
