import XCTest
@testable import SharingCore

final class UsageTests: XCTestCase {
    func testSessionHistory() throws {
        let base = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: base) }
        let library = Library(home: base.appendingPathComponent(".sharingmd"), user: base)
        let fixtures = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Fixtures")
        for agent in Agent.allCases {
            let dir = base.appendingPathComponent(agent == .claude ? ".claude/projects/example" : ".codex/sessions/2026/12")
            try directory(dir)
            let source = fixtures.appendingPathComponent(agent.id + ".jsonl")
            let session = dir.appendingPathComponent("session.jsonl")
            try fm.copyItem(at: source, to: session)
            try fm.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_800_000_000)], ofItemAtPath: session.path)
            try fm.createSymbolicLink(at: dir.appendingPathComponent("loop"), withDestinationURL: base)
        }
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-12-10T12:15:00Z"))
        let report = library.usage(now: now)
        XCTAssertEqual(report.files, 2)
        XCTAssertFalse(report.partial)
        XCTAssertEqual(report.days.count, 7)
        XCTAssertEqual(report.events.count, 7)
        XCTAssertTrue(report.events.contains { $0.name == "docs" && $0.tool == "list" })
        XCTAssertEqual(report.events.first?.name, "review")
        XCTAssertEqual(report.events.filter { $0.kind == .read }.count, 1)
        XCTAssertEqual(report.events.filter { $0.kind == .skill }.count, 2)
        XCTAssertEqual(report.events.filter { $0.kind == .mcp && $0.failed != nil }.count, 3)
        XCTAssertEqual(report.events.filter { $0.failed == true }.count, 2)
        XCTAssertFalse(String(describing: report).contains("secret"))
        XCTAssertEqual(library.usage(agent: .claude, now: now).events.count, 2)
        XCTAssertTrue(library.usage(now: now.addingTimeInterval(10 * 86400)).events.isEmpty)
        XCTAssertFalse(fm.fileExists(atPath: library.home.path))
    }
}

extension UsageTests {
    func testTokenBreakdownCountsRequestsOnceAndExcludesSessionContent() throws {
        let home = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: home) }
        let library = Library(home: home, user: home)
        let claude = home.appendingPathComponent(".claude/projects")
        let codex = home.appendingPathComponent(".codex/sessions")
        try directory(claude)
        try directory(codex)
        let now = Date()
        let at = now.addingTimeInterval(-60).ISO8601Format()
        func message(_ output: Int) -> String {
            #"{"timestamp":"\#(at)","type":"assistant","requestId":"secret","message":{"id":"m1","usage":{"input_tokens":10,"cache_creation_input_tokens":200,"cache_read_input_tokens":5000,"output_tokens":\#(output)}}}"#
        }
        func count(_ total: Int, _ date: String) -> String {
            #"{"timestamp":"\#(date)","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":\#(total)},"last_token_usage":{"input_tokens":900,"cached_input_tokens":600,"output_tokens":50}}}}"#
        }
        try [message(1), message(40)].joined(separator: "\n").write(to: claude.appendingPathComponent("a.jsonl"), atomically: false, encoding: .utf8)
        let rows = [count(950, at), count(950, now.ISO8601Format()), count(1900, now.ISO8601Format())]
        for name in ["a", "b"] {
            try rows.joined(separator: "\n").write(to: codex.appendingPathComponent(name + ".jsonl"), atomically: false, encoding: .utf8)
        }
        let report = library.usage(now: now)
        XCTAssertTrue(report.events.isEmpty)
        XCTAssertFalse(report.partial)
        XCTAssertFalse(String(describing: report).contains("secret"))
        let claudeTokens = try XCTUnwrap(report.tokens[.claude]?.values.first)
        XCTAssertEqual([claudeTokens.requests, claudeTokens.input, claudeTokens.cached, claudeTokens.output], [1, 210, 5000, 40])
        let codexTokens = try XCTUnwrap(report.tokens[.codex]?.values.reduce(into: TokenUsage(), +=))
        XCTAssertEqual([codexTokens.requests, codexTokens.input, codexTokens.cached, codexTokens.output], [2, 600, 1200, 100])
        XCTAssertNil(library.usage(agent: .claude, now: now).tokens[.codex])
        XCTAssertTrue(library.usage(now: now.addingTimeInterval(10 * 86400)).tokens.isEmpty)
    }
}

extension UsageTests {
    func testGatewaySkillReadsSkipFailuresAssetsAndContinuationPages() throws {
        let home = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: home) }
        let library = Library(home: home, user: home)
        let claude = home.appendingPathComponent(".claude/projects")
        let codex = home.appendingPathComponent(".codex/sessions")
        try directory(claude)
        try directory(codex)
        let now = Date()
        let at = now.ISO8601Format()
        let messages = #"""
        {"timestamp":"\#(at)","type":"assistant","message":{"content":[{"type":"tool_use","id":"1","name":"mcp__sharingmd__read_skill","input":{"id":"review"}}]}}
        {"timestamp":"\#(at)","type":"assistant","message":{"content":[{"type":"tool_use","id":"2","name":"mcp__sharingmd__read_skill","input":{"id":"blocked"}}]}}
        {"timestamp":"\#(at)","type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"1"},{"type":"tool_result","tool_use_id":"2","is_error":true}]}}
        """#
        try messages.write(to: claude.appendingPathComponent("a.jsonl"), atomically: false, encoding: .utf8)
        let rows = #"""
        {"timestamp":"\#(at)","type":"response_item","payload":{"type":"function_call","namespace":"mcp__sharingmd","name":"read_skill","call_id":"1","arguments":"{\"id\":\"test\"}"}}
        {"timestamp":"\#(at)","type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","id":"1","server":"sharingmd","tool":"read_skill","status":"completed"}}}
        {"timestamp":"\#(at)","type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","id":"2","server":"sharingmd","tool":"read_skill","arguments":{"id":"asset","path":"notes.md"},"status":"completed"}}}
        {"timestamp":"\#(at)","type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","id":"3","server":"sharingmd","tool":"read_skill","arguments":{"id":"extra","offset":50},"status":"completed"}}}
        """#
        try rows.write(to: codex.appendingPathComponent("a.jsonl"), atomically: false, encoding: .utf8)
        let report = library.usage(now: now)
        XCTAssertEqual(report.events.filter { $0.kind == .read }.map(\.name).sorted(), ["review", "test"])
        XCTAssertEqual(report.events.filter { $0.kind == .mcp }.count, 5)
    }
}

extension UsageTests {
    func testPartialScanDistinguishesMalformedAndLargeRecordsAndResumesAfterThem() async throws {
        let home = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: home) }
        let library = Library(home: home, user: home)
        let root = home.appendingPathComponent(".codex/sessions")
        try directory(root)
        let now = Date()
        let stamp = now.addingTimeInterval(-5).ISO8601Format(.init(includingFractionalSeconds: true))
        let valid = #"{"timestamp":"\#(stamp)","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":100},"last_token_usage":{"input_tokens":90,"cached_input_tokens":60,"output_tokens":10}}}}"#
        let bad = valid.replacingOccurrences(of: "total_tokens\":100", with: "total_tokens\":110")
            .replacingOccurrences(of: "cached_input_tokens\":60", with: "cached_input_tokens\":999")
        let large = String(repeating: "x", count: 3 * 1024 * 1024)
        try [large, #"{"type":"token_count""#, bad, valid].joined(separator: "\n")
            .write(to: root.appendingPathComponent("test.jsonl"), atomically: false, encoding: .utf8)
        let report = try await library.scanUsage(now: now)
        XCTAssertTrue(report.all.partial)
        XCTAssertEqual(report.all.issues.oversized, 1)
        XCTAssertEqual(report.all.issues.malformed, 1)
        XCTAssertEqual(report.all.issues.invalidCounts, 1)
        XCTAssertEqual(report.all.tokens[.codex]?.values.first?.total, 100)
        XCTAssertEqual(report.agents[.claude]?.partial, false)
    }
}
