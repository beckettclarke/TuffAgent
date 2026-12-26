import Foundation

/// Splits what arrives on a socket into lines.
struct LineBuffer {
    private var data = Data()
    /// The whole lines in it now. Throws when one is longer than anything we would send.
    mutating func add(_ chunk: Data) throws -> [Data] {
        data.append(chunk)
        var lines: [Data] = []
        while let end = data.firstIndex(of: 10) {
            lines.append(Data(data[data.startIndex..<end]))
            data = Data(data[data.index(after: end)...])
        }
        if data.count > Companion.maxMessage { throw Problem("That message is too long.") }
        return lines.filter { !$0.isEmpty }
    }
}

/// The browser's framing: a four-byte length in the machine's byte order, then JSON.
struct NativeFrames {
    private var data = Data()
    static func pack(_ json: Data) -> Data {
        var size = UInt32(json.count)
        return Data(bytes: &size, count: 4) + json
    }
    mutating func add(_ chunk: Data) throws -> [Data] {
        data.append(chunk)
        var out: [Data] = []
        while data.count >= 4 {
            let size = Int(data.prefix(4).withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) })
            guard size <= 64 << 20 else { throw Problem("The browser sent something that isn’t a message.") }
            guard data.count >= 4 + size else { break }
            out.append(Data(data.dropFirst(4).prefix(size)))
            data = Data(data.dropFirst(4 + size))
        }
        return out
    }
}

/// Unix sockets, the few calls we need.
enum Sock {
    private static func withAddress<T>(_ path: String, _ body: (UnsafePointer<sockaddr>, socklen_t) -> T) throws -> T {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else {
            throw Problem("The path \(path) is too long for a socket. Set TUFFAGENT_HOME to a shorter folder.")
        }
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
        return withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { body($0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
    }
    private static func make() throws -> Int32 {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { throw Problem("Couldn’t open a socket: \(String(cString: strerror(errno)))") }
        _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        return fd
    }
    static func listen(_ path: String) throws -> Int32 {
        let fd = try make()
        unlink(path)
        // Nobody else may connect, not even for the moment between bind and chmod.
        let old = umask(0o177)
        let bound = try withAddress(path) { bind(fd, $0, $1) }
        umask(old)
        guard bound == 0, Darwin.listen(fd, 16) == 0 else {
            let why = String(cString: strerror(errno))
            close(fd)
            throw Problem("Couldn’t listen on \(path): \(why)")
        }
        return fd
    }
    /// nil when nothing answers there.
    static func connect(_ path: String) throws -> Int32? {
        let fd = try make()
        let ok = try withAddress(path) { Darwin.connect(fd, $0, $1) }
        guard ok == 0 else { close(fd); return nil }
        return fd
    }
    static func peerIsThisUser(_ fd: Int32) -> Bool {
        var user = uid_t(), group = gid_t()
        return getpeereid(fd, &user, &group) == 0 && user == getuid()
    }
    /// False when the other end is gone, or stopped reading for `patience` seconds.
    @discardableResult
    static func send(_ data: Data, to fd: Int32, patience: Int32 = 5) -> Bool {
        var left = data[...]
        while !left.isEmpty {
            let n = left.withUnsafeBytes { write(fd, $0.baseAddress, $0.count) }
            if n > 0 { left = left.dropFirst(n); continue }
            if errno == EINTR { continue }
            guard errno == EAGAIN else { return false }
            var p = pollfd(fd: fd, events: Int16(POLLOUT), revents: 0)
            if poll(&p, 1, patience * 1000) <= 0 { return false }
        }
        return true
    }
    /// What there is to read; nil at the end.
    static func read(_ fd: Int32) -> Data? {
        var bytes = [UInt8](repeating: 0, count: 65536)
        while true {
            let n = Darwin.read(fd, &bytes, bytes.count)
            if n > 0 { return Data(bytes[0..<n]) }
            if n < 0 && errno == EINTR { continue }
            if n < 0 && errno == EAGAIN { return Data() }
            return nil
        }
    }
}
