import Foundation
import CryptoKit
import Security

/// iOS twin of ChatNative.kt (Android) / chat.py's seal()/open_() (PC).
/// Message crypto itself runs in chat.js; this only seals the local chat
/// store with a device-held key, matching the exact base64(iv||ciphertext+tag)
/// wire format the other two platforms already use (AES-GCM, 12-byte nonce).
enum Vault {
    private static let service = "app.thecap.chatvault"
    private static let account = "capchat_vault_v1"

    private static func loadOrCreateKey() -> SymmetricKey {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
        ]
        var item: CFTypeRef?
        if SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data, data.count == 32 {
            return SymmetricKey(data: data)
        }
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, 32, &bytes)
        let data = Data(bytes)
        let addQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemDelete(addQuery as CFDictionary)
        SecItemAdd(addQuery as CFDictionary, nil)
        return SymmetricKey(data: data)
    }

    /// base64(utf8 bytes) in -> base64(nonce||ciphertext||tag) out; "" on failure.
    static func seal(_ plainB64: String) -> String {
        guard let plain = Data(base64Encoded: plainB64) else { return "" }
        do {
            let box = try AES.GCM.seal(plain, using: loadOrCreateKey())
            guard let combined = box.combined else { return "" }
            return combined.base64EncodedString()
        } catch { return "" }
    }

    static func open(_ sealedB64: String) -> String {
        guard let raw = Data(base64Encoded: sealedB64) else { return "" }
        do {
            let box = try AES.GCM.SealedBox(combined: raw)
            let plain = try AES.GCM.open(box, using: loadOrCreateKey())
            return plain.base64EncodedString()
        } catch { return "" }
    }
}
