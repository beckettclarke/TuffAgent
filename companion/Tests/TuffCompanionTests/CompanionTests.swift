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
}
