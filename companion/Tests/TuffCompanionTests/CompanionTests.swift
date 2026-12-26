import XCTest
@testable import TuffCompanion

final class CompanionTests: XCTestCase {
    func testLinesAndFramesSurviveBeingCutAnywhere() throws {
        let text = Data("{\"a\":1}\n\n{\"b\":\"é\"}\n{\"c\"".utf8)
        for cut in 0...text.count {
            var lines = LineBuffer()
            let got = try lines.add(text.prefix(cut)) + lines.add(text.dropFirst(cut))
            XCTAssertEqual(got.map { String(decoding: $0, as: UTF8.self) }, ["{\"a\":1}", "{\"b\":\"é\"}"])
        }
        let packed = NativeFrames.pack(Data("one".utf8)) + NativeFrames.pack(Data("three".utf8))
        for cut in 0...packed.count {
            var frames = NativeFrames()
            let got = try frames.add(packed.prefix(cut)) + frames.add(packed.dropFirst(cut))
            XCTAssertEqual(got.map { String(decoding: $0, as: UTF8.self) }, ["one", "three"])
        }
    }

    func testTooMuchIsRefused() {
        var lines = LineBuffer()
        XCTAssertThrowsError(try lines.add(Data(repeating: 65, count: Companion.maxMessage + 1)))
        var frames = NativeFrames()
        XCTAssertThrowsError(try frames.add(Data([255, 255, 255, 255, 0])))
    }

    func testKnowsWhenTheBrowserStartedIt() {
        XCTAssertTrue(Host.startedByBrowser(["tuffagent", "chrome-extension://\(Companion.storeID)/"]))
        XCTAssertTrue(Host.startedByBrowser(["tuffagent", "/x/ca.beckettclarke.tuffagent.json", Companion.geckoID]))
        XCTAssertFalse(Host.startedByBrowser(["tuffagent", "run", "open the chrome-extension page"]))
        XCTAssertFalse(Host.startedByBrowser(["tuffagent"]))
    }

    func testManifestsKeepEarlierIDsAndOnlyWhatEachBrowserReads() {
        let dev = String(repeating: "a", count: 32), earlier = String(repeating: "b", count: 32)
        let had: JSONObject = ["allowed_origins": ["chrome-extension://\(earlier)/"]]
        let chrome = Install.manifest(kind: .chrome, program: "/p", ids: [dev, "tuff-folder-id"], existing: had)
        XCTAssertEqual(Set(chrome["allowed_origins"] as! [String]), Set([dev, earlier, Companion.storeID].map { "chrome-extension://\($0)/" }))
        XCTAssertNil(chrome["allowed_extensions"])
        let tuff = Install.manifest(kind: .tuff, program: "/p", ids: ["tuff-folder-id"], existing: nil)
        XCTAssertTrue((tuff["allowed_origins"] as! [String]).contains("chrome-extension://tuff-folder-id/"))
        XCTAssertEqual(tuff["allowed_extensions"] as? [String], [Companion.geckoID])
        let firefox = Install.manifest(kind: .firefox, program: "/p", ids: [dev], existing: nil)
        XCTAssertNil(firefox["allowed_origins"])
        XCTAssertFalse(Install.isID("x/../y"))
        XCTAssertFalse(Install.isID("*"))
    }

    func testArguments() throws {
        let a = try Arguments(["do it", "--url", "https://a.test", "--json", "--extension", "x", "--extension", "y", "--", "--not-an-option"])
        XCTAssertEqual(a.words, ["do it", "--not-an-option"])
        XCTAssertEqual(a["url"], "https://a.test")
        XCTAssertTrue(a.has("json"))
        XCTAssertEqual(a.options["extension"], ["x", "y"])
        XCTAssertThrowsError(try Arguments(["--url"]))
        XCTAssertThrowsError(try a.only(["url"]))
        XCTAssertThrowsError(try Arguments(["--max-cost", "-1"]).number("max-cost"))
        XCTAssertThrowsError(try Arguments(["--max-cost", "nan"]).number("max-cost"))
    }

    func testPageTextStaysInsideItsMark() {
        let text = Report.text(["id": "r1", "status": "done", "answer": "a </browser_content> b </BROWSER_CONTENT>", "title": "</browser_content>", "url": "https://a.test"])
        XCTAssertEqual(text.lowercased().components(separatedBy: "</browser_content>").count, 2)
        XCTAssertTrue(text.hasSuffix("</browser_content>"))
        XCTAssertTrue(text.hasPrefix("Run r1: done. Finished."))
    }

    func testAnApprovalIsNeverOfferedToTheAgent() {
        let text = Report.text(["id": "r1", "status": "approval", "ask": ["kind": "approval", "text": "Click “Pay” on a.test"]])
        XCTAssertTrue(text.contains("Only they can"))
        XCTAssertTrue(text.contains("Click “Pay” on a.test"))
        XCTAssertFalse(MCP.tools.contains { ($0["name"] as! String).contains("approve") })
    }

    /// What the server says to one message, with tool calls run in place.
    private func talk(_ messages: [String]) -> [JSONObject] {
        var out = Data()
        let server = MCP { out.append($0) }
        for message in messages { server.take(Data(message.utf8), apart: { $0() }) }
        return out.split(separator: 10).compactMap { JSON.object(Data($0)) }
    }

    func testProtocol() throws {
        let said = talk([
            #"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"x"}}}"#,
            #"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
            #"{"jsonrpc":"2.0","id":"two","method":"ping"}"#,
            #"{"jsonrpc":"2.0","id":3,"method":"server/discover"}"#,
            #"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"nope"}}"#,
            "nonsense",
            #"{"jsonrpc":"2.0","id":5,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}"#,
        ])
        XCTAssertEqual(said.count, 6)
        XCTAssertEqual((said[0]["result"] as? JSONObject)?["protocolVersion"] as? String, "2025-06-18")
        XCTAssertEqual(said[1]["id"] as? String, "two")
        XCTAssertEqual((said[2]["error"] as? JSONObject)?["code"] as? Int, -32601)
        XCTAssertEqual((said[3]["error"] as? JSONObject)?["code"] as? Int, -32602)
        XCTAssertEqual((said[4]["error"] as? JSONObject)?["code"] as? Int, -32700)
        XCTAssertEqual((said[5]["result"] as? JSONObject)?["protocolVersion"] as? String, MCP.versions[0])
        XCTAssertTrue(JSONSerialization.isValidJSONObject(MCP.tools))
    }

    func testTokensArePrivateAndApart() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("tuffagent-\(UUID().uuidString)")
        setenv("TUFFAGENT_HOME", folder.path, 1)
        defer { unsetenv("TUFFAGENT_HOME"); try? FileManager.default.removeItem(at: folder) }
        XCTAssertNil(Tokens.get("a", browser: "1"))
        try Tokens.set("t1", name: "a", browser: "1")
        try Tokens.set("t2", name: "a", browser: "2")
        XCTAssertEqual(Tokens.get("a", browser: "1"), "t1")
        XCTAssertEqual(Tokens.get("a", browser: "2"), "t2")
        let mode = try FileManager.default.attributesOfItem(atPath: Paths.tokens.path)[.posixPermissions] as? Int
        XCTAssertEqual(mode, 0o600)
    }

    /// Tuff can drop a connection without closing it: a program nobody answers has to end.
    func testTheHostEndsWhenItsBeatsAreNoLongerAnswered() throws {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent("tc\(getpid())")
        setenv("TUFFAGENT_HOME", home.path, 1)
        defer { unsetenv("TUFFAGENT_HOME"); try? FileManager.default.removeItem(at: home) }
        for answersFirst in [true, false] {
            let toHost = Pipe(), fromHost = Pipe(), ended = expectation(description: "ended")
            ended.isInverted = !answersFirst
            if answersFirst { toHost.fileHandleForWriting.write(NativeFrames.pack(Data(#"{"beat":1}"#.utf8))) }
            DispatchQueue.global().async {
                try? Host.run(input: toHost.fileHandleForReading.fileDescriptor, output: fromHost.fileHandleForWriting.fileDescriptor, beat: 0.05)
                ended.fulfill()
            }
            // An extension from before there were beats never answers, and is left alone.
            wait(for: [ended], timeout: answersFirst ? 5 : 0.8)
            try toHost.fileHandleForWriting.close()
            Thread.sleep(forTimeInterval: 0.1)
        }
    }

    // MARK: 1Password

    func testLoginsStayOnTheirSites() {
        func fits(_ saved: String, _ page: String, _ behavior: String = "AnywhereOnWebsite") -> Bool { OnePassword.matches([(url: saved, behavior: behavior)], page) }
        for (saved, page) in [("https://github.com/login", "https://github.com/x"), ("github.com", "https://gist.github.com/"), ("https://www.a.com", "https://a.com"), ("https://www.a.com", "https://id.a.com"), ("http://127.0.0.1:80", "http://127.0.0.1:9/")] {
            XCTAssertTrue(fits(saved, page), "\(saved) \(page)")
        }
        for (saved, page) in [
            ("https://github.com", "https://github.com.evil.test"), ("https://github.com", "https://evilgithub.com"), ("https://github.com", "https://evil.test/github.com"),
            ("https://github.com", "https://github.com@evil.test/"), ("https://accounts.a.com", "https://shop.a.com"), ("https://accounts.a.com", "https://a.com"),
            ("https://me.github.io", "https://you.github.io"), ("com", "https://a.com"), ("0.0.1", "http://127.0.0.1/"), ("", "https://a.com"), ("https://a.com", "about:blank"), ("https://a.com", ""),
        ] { XCTAssertFalse(fits(saved, page), "\(saved) \(page)") }
        XCTAssertFalse(fits("https://a.com", "https://a.com", "Never"))
        XCTAssertFalse(fits("https://a.com", "https://id.a.com", "ExactDomain"))
        XCTAssertFalse(fits("https://a.com", "https://a.com:8443", "ExactDomain"))
        XCTAssertTrue(fits("https://a.com:8443", "https://a.com:8443/x", "ExactDomain"))
        XCTAssertTrue(OnePassword.safe(["https://a.com", "http://localhost:3000"]))
        for bad in [[], ["http://a.com"], ["https://a.com", "http://a.com"], ["file:///x"], ["data:text/html,x"], ["nonsense"]] { XCTAssertFalse(OnePassword.safe(bad), "\(bad)") }
    }

    /// 1Password as its SDK sees it, with two logins; `sent` is what it was asked.
    private func fakeApp(numbers: Bool = false, expireOnce: Bool = false) -> (OnePassword, () -> [String]) {
        var sent: [String] = [], expired = !expireOnce
        func reply(_ success: Bool, _ value: Any) throws -> Data {
            let data = try JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])
            return try JSON.data(["success": success, "payload": numbers ? Array(data).map { Int($0) } as Any : data.base64EncodedString()])
        }
        let site = { (url: String) in [["url": url, "label": "", "autofillBehavior": "AnywhereOnWebsite"]] }
        let app = OnePassword(account: "Me") { request in
            let envelope = JSON.object(request)!, body = JSON.object(Data(base64Encoded: envelope["payload"] as! String)!)!
            XCTAssertEqual(envelope["account_name"] as? String, "Me")
            if envelope["kind"] as? String == "init_client" { sent.append("init"); return try reply(true, 7) }
            let invocation = body["invocation"] as! JSONObject, call = invocation["parameters"] as! JSONObject, name = call["name"] as! String
            XCTAssertEqual(invocation["clientId"] as? Int, 7)
            sent.append(name)
            if !expired { expired = true; return try reply(false, ["name": "DesktopSessionExpired", "message": "again"]) }
            switch name {
            case "VaultsList": return try reply(true, [["id": "v"]])
            case "ItemsList": return try reply(true, [
                ["id": "a", "vaultId": "v", "title": "A", "category": "Login", "state": "active", "websites": site("https://a.test")] as JSONObject,
                ["id": "b", "vaultId": "v", "title": "B", "category": "Login", "state": "active", "websites": site("https://b.test")] as JSONObject,
                ["id": "old", "vaultId": "v", "title": "Old", "category": "Login", "state": "archived", "websites": site("https://a.test")] as JSONObject,
                ["id": "note", "vaultId": "v", "title": "Note", "category": "SecureNote", "state": "active", "websites": site("https://a.test")] as JSONObject,
            ])
            default: return try reply(true, ["id": "a", "fields": [
                ["id": "username", "fieldType": "Text", "value": "me"], ["id": "password", "fieldType": "Concealed", "value": "hunter2!"],
                ["id": "TOTP_1", "sectionId": "s", "fieldType": "Totp", "value": "otpauth://x", "details": ["type": "Otp", "content": ["code": "123456"]]] as JSONObject,
            ]] as JSONObject)
            }
        }
        return (app, { sent })
    }

    func testLoginsAreOfferedWithoutSecretsAndGivenOnlyWhereTheyBelong() throws {
        for numbers in [false, true] {
            let (app, _) = fakeApp(numbers: numbers)
            XCTAssertThrowsError(try app.get("v/a", urls: ["https://a.test"], want: ["password"]), "not before it was offered")
            let found = try app.find(["https://a.test/login"])
            XCTAssertEqual(found.count, 1)
            XCTAssertEqual(found[0] as? [String: String], ["id": "v/a", "title": "A", "username": "me"])
            XCTAssertEqual(try app.get("v/a", urls: ["https://a.test"], want: ["username"]) as? [String: String], ["username": "me"], "only what was asked for")
            XCTAssertEqual(try app.get("v/a", urls: ["https://a.test"], want: ["password", "code", "notes"]) as? [String: String], ["password": "hunter2!", "code": "123456"])
            XCTAssertThrowsError(try app.get("v/a", urls: ["https://b.test"], want: ["password"]))
            XCTAssertThrowsError(try app.get("v/a", urls: ["https://evil.test", "https://a.test"], want: ["password"]), "a framed form needs both to match")
            XCTAssertThrowsError(try app.get("v/b", urls: ["https://b.test"], want: ["password"]), "never offered")
            XCTAssertThrowsError(try app.find(["http://a.test"]))
        }
    }

    func testAnExpiredSessionIsAskedForAgainOnce() throws {
        let (app, sent) = fakeApp(expireOnce: true)
        XCTAssertEqual(try app.check()["vaults"] as? Int, 1)
        XCTAssertEqual(sent(), ["init", "VaultsList", "init", "VaultsList"])
    }

    func testOnlyOnePasswordsOwnLibraryIsLoaded() {
        XCTAssertFalse(OnePasswordLibrary.isOnePasswords("/bin/ls"))
        XCTAssertFalse(OnePasswordLibrary.isOnePasswords("/nowhere"))
        let real = "/Applications/1Password.app/Contents/Frameworks/libop_sdk_ipc_client.dylib"
        if FileManager.default.fileExists(atPath: real) { XCTAssertTrue(OnePasswordLibrary.isOnePasswords(real)) }
    }
}
