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
