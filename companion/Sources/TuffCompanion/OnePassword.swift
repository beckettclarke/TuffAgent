import Foundation

/// Reads logins from the 1Password app, for the extension's sign_in tool. It talks to the app
/// as 1Password's own SDKs do (github.com/1Password/onepassword-sdk-go, v0.5.0, MIT): JSON
/// through a library inside the app. 1Password asks the user, with Touch ID or their
/// password, and lets go after ten minutes unused or when it is locked.
///
/// What a login may be used for is decided here: a value leaves only for an item the
/// extension was offered, on a page that matches a website saved in it, and only the kinds
/// of value asked for.
final class OnePassword {
    typealias Send = (Data) throws -> Data

    private let account: String
    private let send: Send
    private var client: UInt64?
    private var list: (at: Date, items: [Item])?
    private var offered: Set<String> = []

    struct Item {
        let vault: String, id: String, title: String
        let websites: [(url: String, behavior: String)]
        var key: String { "\(vault)/\(id)" }
    }

    init(account: String, send: @escaping Send) {
        self.account = account
        self.send = send
    }

    // MARK: What the extension asks

    /// How many vaults it can see: that everything works.
    func check() throws -> JSONObject { ["vaults": try vaults().count] }

    /// The logins saved for the page: `urls` is its address and, for a form in a frame, the frame's too.
    func find(_ urls: [String]) throws -> [JSONObject] {
        guard Self.safe(urls) else { throw Problem("Logins are only filled in on https pages.") }
        let hits = try items().filter { item in urls.allSatisfy { Self.matches(item.websites, $0) } }.prefix(20)
        return try hits.map { item in
            // The list has no usernames, and the user needs them to choose.
            let fields = try details(item)
            offered.insert(item.key)
            return ["id": item.key, "title": item.title, "username": Self.value(fields, "username") ?? ""]
        }
    }

    /// The values asked for (`username`, `password`, `code`), as many as the item has.
    func get(_ key: String, urls: [String], want: [String]) throws -> JSONObject {
        guard offered.contains(key), let item = try items().first(where: { $0.key == key }) else { throw Problem("That login wasn’t offered for this page.") }
        guard Self.safe(urls), urls.allSatisfy({ Self.matches(item.websites, $0) }) else {
            throw Problem("That login isn’t saved for this address.", code: "elsewhere")
        }
        let fields = try details(item)
        var out: JSONObject = [:]
        for kind in Set(want).intersection(["username", "password", "code"]) {
            if let value = Self.value(fields, kind) { out[kind] = value }
        }
        return out
    }

    // MARK: Which pages an item is for

    /// https, or this very machine.
    static func safe(_ urls: [String]) -> Bool {
        !urls.isEmpty && urls.allSatisfy { text in
            guard let url = URL(string: text), let host = host(url) else { return false }
            return url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(host))
        }
    }
    private static func host(_ url: URL) -> String? {
        guard var host = url.host?.lowercased(), !host.isEmpty else { return nil }
        if host.hasSuffix(".") { host.removeLast() }
        return host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    }
    private static func port(_ url: URL) -> Int { url.port ?? (url.scheme == "http" ? 80 : 443) }

    /// Whether a page is on one of an item's websites, by the rule set for that website. Never
    /// sideways: a login for accounts.example.com isn't for shop.example.com, since without a
    /// list of shared domains the two can't be told from two people's sites on one host.
    static func matches(_ websites: [(url: String, behavior: String)], _ page: String) -> Bool {
        guard let page = URL(string: page), let at = host(page) else { return false }
        return websites.contains { website in
            let text = website.url.trimmingCharacters(in: .whitespaces)
            guard website.behavior != "Never", let saved = URL(string: text.contains("://") ? text : "https://\(text)"), let home = host(saved) else { return false }
            if website.behavior == "ExactDomain" { return at == home && port(page) == port(saved) }
            let base = home.hasPrefix("www.") ? String(home.dropFirst(4)) : home
            // A name with no dot, or an address in numbers, has no subdomains.
            return at == home || at == base || (base.contains(".") && Int(base.split(separator: ".").last ?? "") == nil && at.hasSuffix(".\(base)"))
        }
    }

    // MARK: Items

    private func vaults() throws -> [String] {
        guard let all = try invoke("VaultsList", ["params": NSNull()]) as? [JSONObject] else { throw Self.odd }
        return all.compactMap { $0["id"] as? String }
    }
    /// The logins' names and websites, no secrets; kept for a minute, as a sign-in asks several times.
    private func items() throws -> [Item] {
        if let list, Date().timeIntervalSince(list.at) < 60 { return list.items }
        var out: [Item] = []
        for vault in try vaults() {
            guard let all = try invoke("ItemsList", ["vault_id": vault, "filters": [Any]()]) as? [JSONObject] else { throw Self.odd }
            for item in all where item["category"] as? String == "Login" && item["state"] as? String != "archived" {
                guard let id = item["id"] as? String else { continue }
                let sites = (item["websites"] as? [JSONObject] ?? []).compactMap { site in
                    (site["url"] as? String).map { (url: $0, behavior: site["autofillBehavior"] as? String ?? "AnywhereOnWebsite") }
                }
                out.append(Item(vault: vault, id: id, title: item["title"] as? String ?? "Login", websites: sites))
            }
        }
        list = (Date(), out)
        return out
    }
    private func details(_ item: Item) throws -> [JSONObject] {
        guard let whole = try invoke("ItemsGet", ["vault_id": item.vault, "item_id": item.id]) as? JSONObject else { throw Self.odd }
        return whole["fields"] as? [JSONObject] ?? []
    }
    static func value(_ fields: [JSONObject], _ kind: String) -> String? {
        if kind == "code" {
            let details = fields.first { $0["fieldType"] as? String == "Totp" }?["details"] as? JSONObject
            return ((details?["content"] as? JSONObject)?["code"] as? String)?.nilIfEmpty
        }
        // The built-in fields; ones the user added have ids of their own.
        return (fields.first { $0["id"] as? String == kind && $0["sectionId"] is NSNull? }?["value"] as? String)?.nilIfEmpty
            ?? (fields.first { $0["id"] as? String == kind }?["value"] as? String)?.nilIfEmpty
    }

    // MARK: The app

    private static let odd = Problem("1Password answered in a way this companion doesn’t know. Update the companion.")

    private func connect() throws -> UInt64 {
        // sdkVersion and programmingLanguage name the protocol spoken; integrationName is who we are.
        let config: JSONObject = [
            "serviceAccountToken": "", "programmingLanguage": "Go", "sdkVersion": "0050001",
            "integrationName": "TuffAgent", "integrationVersion": Companion.version,
            "requestLibraryName": "net/http", "requestLibraryVersion": "go1.24", "os": "darwin", "osVersion": "0.0.0",
            "architecture": "arm64", "account_name": account,
        ]
        let reply = try ask("init_client", JSON.data(config))
        guard let id = UInt64(String(decoding: reply, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) else { throw Self.odd }
        client = id
        return id
    }

    private func invoke(_ name: String, _ parameters: JSONObject) throws -> Any {
        func once(_ id: UInt64) throws -> Any {
            let call: JSONObject = ["invocation": ["clientId": id, "parameters": ["name": name, "parameters": parameters] as JSONObject] as JSONObject]
            return try JSONSerialization.jsonObject(with: ask("invoke", JSON.data(call)), options: [.fragmentsAllowed])
        }
        do {
            return try once(client ?? connect())
        } catch let problem as Problem where problem.code == "DesktopSessionExpired" {
            // Ten minutes unused, or locked since: 1Password asks the user again.
            client = nil
            return try once(connect())
        }
    }

    private func ask(_ kind: String, _ payload: Data) throws -> Data {
        let reply = try send(JSON.data(["kind": kind, "account_name": account, "payload": payload.base64EncodedString()]))
        guard let envelope = JSON.object(reply), let success = envelope["success"] as? Bool else { throw Self.odd }
        // Bytes, which the app writes as a list of numbers and the SDKs as base64.
        let body: Data
        if let text = envelope["payload"] as? String, let data = Data(base64Encoded: text) { body = data }
        else if let numbers = envelope["payload"] as? [NSNumber] { body = Data(numbers.map(\.uint8Value)) }
        else { throw Self.odd }
        if success { return body }
        let error = JSON.object(body)
        throw Problem("1Password: \(error?["message"] as? String ?? String(decoding: body.prefix(300), as: UTF8.self))", code: error?["name"] as? String ?? "failed")
    }
}

/// The library in the 1Password app, checked to be 1Password's before it is loaded.
final class OnePasswordLibrary {
    private typealias SendFunction = @convention(c) (
        UnsafePointer<UInt8>, Int, UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>, UnsafeMutablePointer<Int>, UnsafeMutablePointer<Int>
    ) -> Int32
    private typealias FreeFunction = @convention(c) (UnsafeMutablePointer<UInt8>?, Int, Int) -> Void
    private let sendMessage: SendFunction
    private let freeResponse: FreeFunction

    static let team = "2BUA8C4S2C"

    init() throws {
        var trusted = false
        var path = ["/Applications", FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications").path]
            .map { "\($0)/1Password.app/Contents/Frameworks/libop_sdk_ipc_client.dylib" }
            .first { FileManager.default.fileExists(atPath: $0) }
        #if DEBUG
        // The checks' stand-in for the app (scripts/fake-1password.swift). Not in a release build.
        if let stand = ProcessInfo.processInfo.environment["TUFFAGENT_FAKE_1PASSWORD"] { path = stand; trusted = true }
        #endif
        guard let path else { throw Problem("The 1Password app isn’t installed on this Mac.") }
        guard trusted || Self.isOnePasswords(path) else { throw Problem("The 1Password app here isn’t signed by 1Password, so it wasn’t used.") }
        guard let library = dlopen(path, RTLD_NOW | RTLD_LOCAL), let send = dlsym(library, "op_sdk_ipc_send_message"), let free = dlsym(library, "op_sdk_ipc_free_response") else {
            throw Problem("This version of the 1Password app doesn’t take connections. Update 1Password.")
        }
        sendMessage = unsafeBitCast(send, to: SendFunction.self)
        freeResponse = unsafeBitCast(free, to: FreeFunction.self)
    }

    static func isOnePasswords(_ path: String) -> Bool {
        var code: SecStaticCode?, rule: SecRequirement?
        guard SecStaticCodeCreateWithPath(URL(fileURLWithPath: path) as CFURL, [], &code) == errSecSuccess, let code,
              SecRequirementCreateWithString("anchor apple generic and certificate leaf[subject.OU] = \"\(team)\"" as CFString, [], &rule) == errSecSuccess
        else { return false }
        return SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), rule) == errSecSuccess
    }

    func send(_ message: Data) throws -> Data {
        var out: UnsafeMutablePointer<UInt8>?, length = 0, capacity = 0
        let code = message.withUnsafeBytes { sendMessage($0.bindMemory(to: UInt8.self).baseAddress!, message.count, &out, &length, &capacity) }
        switch code {
        case 0: break
        case -3, -7: throw Problem("1Password isn’t taking connections. Open it, and turn on Settings › Developer › Integrate with 1Password SDKs.", code: "off")
        default: throw Problem("1Password didn’t answer (code \(code)).")
        }
        guard let out else { throw Problem("1Password sent nothing back.") }
        defer { freeResponse(out, length, capacity) }
        return Data(bytes: out, count: length)
    }
}

/// The extension's questions about logins, one at a time: { id, method, account, … }.
/// They come over the browser's own pipe. Agents on the socket have no way to ask them.
final class Logins {
    private var library: OnePasswordLibrary?
    private var open: (account: String, app: OnePassword)?

    func answer(_ m: JSONObject) -> JSONObject {
        do {
            guard let account = (m["account"] as? String)?.trimmingCharacters(in: .whitespaces).nilIfEmpty else { throw Problem("Say which 1Password account to use.") }
            if open?.account != account {
                let library = try self.library ?? OnePasswordLibrary()
                self.library = library
                open = (account, OnePassword(account: account, send: library.send))
            }
            let app = open!.app, urls = m["urls"] as? [String] ?? []
            switch m["method"] as? String {
            case "check": return ["result": try app.check()]
            case "find": return ["result": ["logins": try app.find(urls)] as JSONObject]
            case "get": return ["result": try app.get(m["login"] as? String ?? "", urls: urls, want: m["want"] as? [String] ?? [])]
            default: throw Problem("The companion doesn’t know that. Update it.")
            }
        } catch {
            return ["error": ["code": (error as? Problem)?.code ?? "failed", "message": error.localizedDescription] as JSONObject]
        }
    }
}
