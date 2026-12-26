// Stands in for the 1Password app's library in scripts/check-companion.mjs: the same two
// functions, and a vault with made-up logins. Only a debug build of the companion loads it.
import Foundation

private func answer(_ request: [String: Any]) -> (Bool, Any) {
    let body = (request["payload"] as? String).flatMap { Data(base64Encoded: $0) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
    guard request["account_name"] as? String == "Test account" else { return (false, ["name": "Other", "message": "no account by that name"]) }
    if request["kind"] as? String == "init_client" { return (true, 1) }
    let call = (body["invocation"] as? [String: Any])?["parameters"] as? [String: Any], about = call?["parameters"] as? [String: Any]
    func site(_ url: String) -> [[String: Any]] { [["url": url, "label": "website", "autofillBehavior": "AnywhereOnWebsite"]] }
    func item(_ id: String, _ title: String, _ url: String) -> [String: Any] { ["id": id, "title": title, "category": "Login", "vaultId": "v1", "state": "active", "websites": site(url)] }
    func field(_ id: String, _ value: String) -> [String: Any] { ["id": id, "title": id, "fieldType": id == "password" ? "Concealed" : "Text", "value": value] }
    switch call?["name"] as? String {
    case "VaultsList": return (true, [["id": "v1", "title": "Personal"]])
    case "ItemsList": return (true, [item("ada", "Shop", "http://127.0.0.1"), item("work", "Shop at work", "http://127.0.0.1"), item("clinic", "Private clinic", "https://clinic.test")])
    case "ItemsGet":
        if about?["item_id"] as? String == "ada" {
            let code: [String: Any] = ["id": "TOTP_1", "title": "one-time password", "sectionId": "more", "fieldType": "Totp", "value": "otpauth://totp/x", "details": ["type": "Otp", "content": ["code": "246810"]]]
            return (true, ["id": "ada", "fields": [field("username", "ada@example.test"), field("password", "Corr3ct!horse&battery"), code]])
        }
        return (true, ["id": "work", "fields": [field("username", "work@example.test"), field("password", "wr0ng-Passw0rd")]])
    default: return (false, ["name": "Other", "message": "unknown call"])
    }
}

@_cdecl("op_sdk_ipc_send_message")
public func send(_ message: UnsafePointer<UInt8>, _ length: Int, _ out: UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>, _ outLength: UnsafeMutablePointer<Int>, _ outCapacity: UnsafeMutablePointer<Int>) -> Int32 {
    guard let request = try? JSONSerialization.jsonObject(with: Data(bytes: message, count: length)) as? [String: Any] else { return -1 }
    let (ok, value) = answer(request)
    let payload = try! JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])
    let reply = try! JSONSerialization.data(withJSONObject: ["success": ok, "payload": payload.map { Int($0) }] as [String: Any])
    let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: reply.count)
    reply.copyBytes(to: buffer, count: reply.count)
    out.pointee = buffer; outLength.pointee = reply.count; outCapacity.pointee = reply.count
    return 0
}

@_cdecl("op_sdk_ipc_free_response")
public func free(_ buffer: UnsafeMutablePointer<UInt8>?, _ length: Int, _ capacity: Int) { buffer?.deallocate() }
