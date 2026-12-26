import Foundation

/// A browser with the companion switched on, as an agent's side reaches it.
struct Browser {
    let socket: String
    let name: String
    let version: String
    /// This copy of the extension's own id for itself: pairings are kept by it.
    let instance: String

    /// Every browser connected now, the latest first. Sockets left by a crash are cleared away.
    static func connected() throws -> [Browser] {
        let folder = Paths.sockets
        let names = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.creationDateKey])) ?? []
        let made = { (url: URL) in (try? url.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast }
        var out: [Browser] = []
        for url in names.filter({ $0.pathExtension == "sock" }).sorted(by: { made($0) > made($1) }) {
            guard let fd = try Sock.connect(url.path) else { unlink(url.path); continue }
            defer { close(fd) }
            guard let info = try? call(fd, "info", [:], name: "", token: nil, timeout: 5) as? JSONObject else { continue }
            out.append(Browser(
                socket: url.path, name: info["browser"] as? String ?? "Browser",
                version: info["version"] as? String ?? "", instance: info["instance"] as? String ?? ""
            ))
        }
        return out
    }

    /// The one to use: `wanted` by name where given, else the one connected last.
    static func pick(_ wanted: String?) throws -> Browser {
        let all = try connected()
        guard !all.isEmpty else {
            throw Problem("No browser is connected. Open the browser TuffAgent is in, and turn on TuffAgent › Settings › Agent › Companion.", code: "offline")
        }
        guard let wanted, !wanted.isEmpty else { return all[0] }
        if let match = all.first(where: { $0.name.lowercased().contains(wanted.lowercased()) }) { return match }
        throw Problem("\(wanted) isn’t connected. Connected now: \(all.map(\.name).joined(separator: ", ")).", code: "offline")
    }

    /// One question and its answer. A connection takes one at a time.
    static func call(_ fd: Int32, _ method: String, _ params: JSONObject, name: String, token: String?, timeout: TimeInterval) throws -> Any {
        var message: JSONObject = ["id": 1, "method": method, "params": params, "name": name]
        if let token { message["token"] = token }
        let line = try JSON.data(message)
        guard line.count < Companion.maxMessage else { throw Problem("That message is too long.") }
        let gone = Problem("The browser went away.", code: "offline")
        guard Sock.send(line + [10], to: fd) else { throw gone }
        let until = Date().addingTimeInterval(timeout)
        var lines = LineBuffer()
        while true {
            let left = until.timeIntervalSinceNow
            guard left > 0 else { throw Problem("The browser didn’t answer in time.", code: "timeout") }
            var p = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
            let ready = poll(&p, 1, Int32(min(left * 1000 + 1, 60_000)))
            if ready == 0 || (ready < 0 && errno == EINTR) { continue }
            guard let chunk = Sock.read(fd) else { throw gone }
            for line in try lines.add(chunk) {
                guard let reply = JSON.object(line), reply["id"] as? Int == 1 else { continue }
                if let error = reply["error"] as? JSONObject {
                    throw Problem(error["message"] as? String ?? "It didn’t work.", code: error["code"] as? String ?? "failed")
                }
                return reply["result"] ?? NSNull()
            }
        }
    }
}

/// An agent talking to a browser: pairs the first time it is needed.
final class Agent: @unchecked Sendable {
    let name: String
    let wanted: String?
    /// Told when the user has something to do in the browser before the call can go on.
    var onPairing: ((Browser) -> Void)?
    private let pairing = NSLock()

    init(name: String, browser: String? = nil) {
        let clean = name.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }.map(String.init).joined()
        self.name = String(clean.trimmingCharacters(in: .whitespaces).prefix(60)).nilIfEmpty ?? "Unnamed agent"
        wanted = browser ?? ProcessInfo.processInfo.environment["TUFFAGENT_BROWSER"]
    }

    @discardableResult
    func call(_ method: String, _ params: JSONObject = [:], timeout: TimeInterval = 30) throws -> JSONObject {
        let browser = try Browser.pick(wanted)
        let token = try Tokens.get(name, browser: browser.instance) ?? pair(browser, replacing: nil)
        do {
            return try ask(browser, method, params, token: token, timeout: timeout)
        } catch let problem as Problem where problem.code == "unpaired" {
            // The user removed it in Settings, or the extension was installed afresh.
            return try ask(browser, method, params, token: pair(browser, replacing: token), timeout: timeout)
        }
    }

    private func ask(_ browser: Browser, _ method: String, _ params: JSONObject, token: String?, timeout: TimeInterval) throws -> JSONObject {
        guard let fd = try Sock.connect(browser.socket) else { throw Problem("The browser went away.", code: "offline") }
        defer { close(fd) }
        return try Browser.call(fd, method, params, name: name, token: token, timeout: timeout) as? JSONObject ?? [:]
    }

    /// Asks the user, in the browser. Calls made meanwhile wait for the same answer.
    private func pair(_ browser: Browser, replacing old: String?) throws -> String {
        pairing.lock(); defer { pairing.unlock() }
        if let now = Tokens.get(name, browser: browser.instance), now != old { return now }
        onPairing?(browser)
        let reply = try ask(browser, "pair", [:], token: nil, timeout: 150)
        guard let token = reply["token"] as? String, !token.isEmpty else { throw Problem("Pairing didn’t work.") }
        try Tokens.set(token, name: name, browser: browser.instance)
        return token
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
