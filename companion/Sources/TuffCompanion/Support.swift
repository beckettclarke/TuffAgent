import Foundation

public typealias JSONObject = [String: Any]

public enum Companion {
    public static let version = "0.2.1"
    /// Raised when the messages between the companion and the extension change incompatibly.
    public static let wire = 1
    public static let hostName = "ca.beckettclarke.tuffagent"
    public static let storeID = "nknnbegpmeogngiojobpmempjmjdbien"
    public static let geckoID = "tuffagent@beckettclarke.ca"
    /// The longest message passed on, either way. Chrome takes 1 MB at most from a native host.
    public static let maxMessage = 900_000
}

/// Something to tell the person or agent who asked, in words they can act on.
public struct Problem: LocalizedError, Equatable {
    public let code: String
    public let message: String
    public var errorDescription: String? { message }
    public init(_ message: String, code: String = "failed") { self.message = message; self.code = code }
}

enum JSON {
    static func data(_ value: Any) throws -> Data {
        guard JSONSerialization.isValidJSONObject(value) else { throw Problem("Not a JSON object.") }
        return try JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes])
    }
    static func object(_ data: Data) -> JSONObject? {
        (try? JSONSerialization.jsonObject(with: data)) as? JSONObject
    }
    static func pretty(_ value: Any) -> String {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
        else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}

public enum Paths {
    /// Everything the companion keeps. TUFFAGENT_HOME moves it (the checks use that).
    public static var home: URL {
        if let set = ProcessInfo.processInfo.environment["TUFFAGENT_HOME"], set.hasPrefix("/") {
            return URL(fileURLWithPath: set, isDirectory: true)
        }
        return FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/TuffAgent", isDirectory: true)
    }
    static var sockets: URL { home.appendingPathComponent("run", isDirectory: true) }
    static var tokens: URL { home.appendingPathComponent("tokens.json") }
    static var program: URL { home.appendingPathComponent("bin/tuffagent") }

    /// Makes a folder only this user can open.
    static func makePrivate(_ folder: URL) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder.path)
    }
}

/// The tokens this Mac's agents were given when the user allowed them, one per agent and browser.
enum Tokens {
    private static let lock = NSLock()
    private static func key(_ name: String, _ browser: String) -> String { "\(name)@\(browser)" }
    private static func read() -> [String: String] {
        guard let data = try? Data(contentsOf: Paths.tokens) else { return [:] }
        return JSON.object(data) as? [String: String] ?? [:]
    }
    static func get(_ name: String, browser: String) -> String? {
        lock.lock(); defer { lock.unlock() }
        return read()[key(name, browser)]
    }
    static func set(_ token: String?, name: String, browser: String) throws {
        lock.lock(); defer { lock.unlock() }
        try Paths.makePrivate(Paths.home)
        // Two agents' processes may write at once: one at a time, by a lock on a file beside it.
        let guardFile = open(Paths.home.appendingPathComponent("tokens.lock").path, O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
        if guardFile >= 0 { flock(guardFile, LOCK_EX) }
        defer { if guardFile >= 0 { close(guardFile) } }
        var all = read()
        all[key(name, browser)] = token
        // Written under another name with its permissions already set, so it is never readable by others.
        let fresh = Paths.home.appendingPathComponent("tokens.\(getpid()).new")
        try? FileManager.default.removeItem(at: fresh)
        guard FileManager.default.createFile(atPath: fresh.path, contents: try JSON.data(all), attributes: [.posixPermissions: 0o600]),
              rename(fresh.path, Paths.tokens.path) == 0
        else { throw Problem("Couldn’t save the pairing in \(Paths.tokens.path).") }
    }
}
