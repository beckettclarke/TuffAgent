import Foundation

/// Tells browsers where the companion is, with a native messaging manifest in each one's folder.
enum Install {
    enum Kind { case chrome, firefox, tuff }
    static let browsers: [(name: String, folder: String, kind: Kind)] = [
        ("Tuff", "TuffBrowser", .tuff),
        ("Chrome", "Google/Chrome", .chrome),
        ("Chrome Beta", "Google/Chrome Beta", .chrome),
        ("Chrome Dev", "Google/Chrome Dev", .chrome),
        ("Chrome Canary", "Google/Chrome Canary", .chrome),
        ("Chrome for Testing", "Google/Chrome for Testing", .chrome),
        ("Chromium", "Chromium", .chrome),
        ("Edge", "Microsoft Edge", .chrome),
        ("Brave", "BraveSoftware/Brave-Browser", .chrome),
        ("Arc", "Arc/User Data", .chrome),
        ("Vivaldi", "Vivaldi", .chrome),
        ("Opera", "com.operasoftware.Opera", .chrome),
        ("Firefox", "Mozilla", .firefox),
    ]

    static func isChromeID(_ id: String) -> Bool { id.range(of: "^[a-p]{32}$", options: .regularExpression) != nil }
    /// Tuff names an extension loaded from a folder in its own way.
    static func isID(_ id: String) -> Bool { id.range(of: "^[A-Za-z0-9@._{}-]{3,80}$", options: .regularExpression) != nil }

    /// The manifest for one kind of browser: the ids already allowed, the store's and `ids`.
    static func manifest(kind: Kind, program: String, ids: [String], existing: JSONObject?) -> JSONObject {
        var out: JSONObject = [
            "name": Companion.hostName, "description": "TuffAgent companion", "path": program, "type": "stdio",
        ]
        if kind != .firefox {
            let had = (existing?["allowed_origins"] as? [String] ?? []).map { $0.replacingOccurrences(of: "chrome-extension://", with: "").replacingOccurrences(of: "/", with: "") }
            // Chrome turns down a manifest with an id it can't read, so it only gets its own kind.
            let all = Set([Companion.storeID] + had + ids).filter { kind == .chrome ? isChromeID($0) : isID($0) && $0 != Companion.geckoID }
            out["allowed_origins"] = all.sorted().map { "chrome-extension://\($0)/" }
        }
        if kind != .chrome { out["allowed_extensions"] = [Companion.geckoID] }
        return out
    }

    private static func write(_ manifest: JSONObject, to folder: URL) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data(JSON.pretty(manifest).utf8).write(to: folder.appendingPathComponent(Companion.hostName + ".json"), options: .atomic)
    }

    /// Copies this program to a place that stays put, and writes the manifests. Returns the browsers done.
    static func install(ids: [String], folders: [String]) throws -> [String] {
        if let bad = ids.first(where: { !isID($0) }) { throw Problem("“\(bad)” isn’t an extension ID.") }
        let files = FileManager.default
        try Paths.makePrivate(Paths.home)
        try Paths.makePrivate(Paths.program.deletingLastPathComponent())
        guard let running = Bundle.main.executableURL?.resolvingSymlinksInPath() else { throw Problem("Couldn’t find this program’s own file.") }
        if running.path != Paths.program.resolvingSymlinksInPath().path {
            // Moved into place whole: overwriting a program that is running would end it.
            let fresh = Paths.program.deletingLastPathComponent().appendingPathComponent("tuffagent.\(getpid()).new")
            try? files.removeItem(at: fresh)
            try files.copyItem(at: running, to: fresh)
            try files.setAttributes([.posixPermissions: 0o755], ofItemAtPath: fresh.path)
            guard rename(fresh.path, Paths.program.path) == 0 else { throw Problem("Couldn’t put the companion at \(Paths.program.path).") }
        }
        var places = folders.map { (name: $0, folder: URL(fileURLWithPath: $0), kind: Kind.chrome) }
        if folders.isEmpty {
            let support = files.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
            places = browsers.compactMap { browser in
                let folder = support.appendingPathComponent(browser.folder)
                // Only browsers that are here.
                return files.fileExists(atPath: folder.path) ? (browser.name, folder.appendingPathComponent("NativeMessagingHosts"), browser.kind) : nil
            }
        }
        guard !places.isEmpty else { throw Problem("No supported browser was found.") }
        for place in places {
            let had = (try? Data(contentsOf: place.folder.appendingPathComponent(Companion.hostName + ".json"))).flatMap(JSON.object)
            try write(manifest(kind: place.kind, program: Paths.program.path, ids: ids, existing: had), to: place.folder)
        }
        return places.map(\.name)
    }

    /// Takes away everything install and pairing made.
    static func uninstall() -> [String] {
        let files = FileManager.default
        let support = files.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        let done = browsers.filter { browser in
            let file = support.appendingPathComponent("\(browser.folder)/NativeMessagingHosts/\(Companion.hostName).json")
            return (try? files.removeItem(at: file)) != nil
        }
        // Only what is ours, by name: the folder itself may hold something else.
        for item in [Paths.sockets, Paths.tokens, Paths.home.appendingPathComponent("tokens.lock"), Paths.program] { try? files.removeItem(at: item) }
        for folder in [Paths.program.deletingLastPathComponent(), Paths.home] { rmdir(folder.path) }
        return done.map(\.name)
    }
}
