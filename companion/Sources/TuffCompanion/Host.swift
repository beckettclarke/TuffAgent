import Foundation

/// The native messaging host. The browser starts it when the companion is switched on in
/// TuffAgent's settings and ends it by closing its input. It passes messages between the
/// extension and the agents connected to its socket, and decides nothing there: who may ask,
/// and what they get, is the extension's business. It also asks 1Password for logins, for the
/// extension alone (OnePassword.swift).
///
/// To the extension: { hello }, { c, m } (a message from connection c), { c, closed }, { op },
/// { beat }. From it: { c, m }, { op } (a question about logins, answered with the same id), { beat }.
enum Host {
    /// Whether the browser started us, going by what each one passes: Chrome and Tuff the
    /// extension's address, Firefox our manifest's path and the extension's id.
    static func startedByBrowser(_ arguments: [String]) -> Bool {
        arguments.dropFirst().contains { $0.hasPrefix("chrome-extension://") || $0 == Companion.geckoID }
    }

    /// How often the extension hears from us. Tuff puts an extension's background script to sleep
    /// after half a minute without an event, which ends the connection without telling either side.
    static let beat: TimeInterval = 10
    /// Beats without an answer after which nobody is there.
    static let missed = 4

    static func run(input: Int32 = STDIN_FILENO, output: Int32 = STDOUT_FILENO, beat: TimeInterval = Host.beat) throws {
        signal(SIGPIPE, SIG_IGN)
        try Paths.makePrivate(Paths.home)
        try Paths.makePrivate(Paths.sockets)
        let path = Paths.sockets.appendingPathComponent("\(getpid()).sock").path
        let door = try Sock.listen(path)
        defer { close(door); unlink(path) }

        struct Client { let fd: Int32; var lines = LineBuffer() }
        var clients: [Int: Client] = [:]
        var next = 1
        var frames = NativeFrames()
        let writing = NSLock()
        func tell(_ message: JSONObject) -> Bool {
            guard let json = try? JSON.data(message) else { return true }
            writing.lock(); defer { writing.unlock() }
            return Sock.send(NativeFrames.pack(json), to: output)
        }
        // Apart from the rest: 1Password answers only once the user has said yes.
        let logins = Logins(), asking = DispatchQueue(label: "1password")
        func drop(_ id: Int) {
            guard let client = clients.removeValue(forKey: id) else { return }
            close(client.fd)
            _ = tell(["c": id, "closed": true])
        }
        guard tell(["hello": ["version": Companion.version, "wire": Companion.wire, "can": ["1password"]]]) else { return }

        // Only an extension that answers beats is held to it.
        var unanswered = 0, answers = false, due = Date().addingTimeInterval(beat)
        while true {
            if Date() >= due {
                if answers, unanswered >= missed { return }
                guard tell(["beat": 1]) else { return }
                unanswered += 1
                due = Date().addingTimeInterval(beat)
            }
            let ids = Array(clients.keys)
            var fds = [pollfd(fd: input, events: Int16(POLLIN), revents: 0), pollfd(fd: door, events: Int16(POLLIN), revents: 0)]
            fds += ids.map { pollfd(fd: clients[$0]!.fd, events: Int16(POLLIN), revents: 0) }
            if poll(&fds, nfds_t(fds.count), Int32(max(0, due.timeIntervalSinceNow) * 1000) + 1) < 0 { if errno == EINTR { continue }; return }

            if fds[0].revents != 0 {
                // The browser closed our input: it quit, or the switch went off.
                guard let chunk = Sock.read(input) else { return }
                unanswered = 0
                for frame in try frames.add(chunk) {
                    if JSON.object(frame)?["beat"] != nil { answers = true; continue }
                    if let question = JSON.object(frame)?["op"] as? JSONObject {
                        asking.async { _ = tell(["op": logins.answer(question).merging(["id": question["id"] ?? NSNull()]) { a, _ in a }]) }
                        continue
                    }
                    guard let message = JSON.object(frame), let id = message["c"] as? Int, let client = clients[id],
                          let body = message["m"], let line = try? JSON.data(body) else { continue }
                    if !Sock.send(line + [10], to: client.fd) { drop(id) }
                }
            }
            if fds[1].revents != 0 {
                let fd = accept(door, nil, nil)
                if fd >= 0 {
                    _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
                    _ = fcntl(fd, F_SETFL, O_NONBLOCK)
                    var on: Int32 = 1
                    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
                    if Sock.peerIsThisUser(fd), clients.count < 64 { clients[next] = Client(fd: fd); next += 1 } else { close(fd) }
                }
            }
            for (i, id) in ids.enumerated() where fds[i + 2].revents != 0 {
                guard clients[id] != nil else { continue }
                guard let chunk = Sock.read(clients[id]!.fd), let lines = try? clients[id]!.lines.add(chunk) else { drop(id); continue }
                for line in lines {
                    guard let message = JSON.object(line) else { drop(id); break }
                    guard tell(["c": id, "m": message]) else { return }
                }
            }
        }
    }
}
