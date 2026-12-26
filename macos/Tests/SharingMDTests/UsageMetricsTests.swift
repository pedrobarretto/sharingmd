import Foundation
import SharingCore
import XCTest
@testable import SharingMD

final class UsageMetricsTests: XCTestCase {
    private let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)

    override func tearDownWithError() throws {
        if FileManager.default.fileExists(atPath: home.path) { try FileManager.default.removeItem(at: home) }
    }

    func testToolDrilldownFiltersBeforeLimitingTheList() async throws {
        let library = Library(home: home, user: home)
        try writeUsageFixture(home)
        let oldest = Calendar.current.date(byAdding: .day, value: -6, to: Calendar.current.startOfDay(for: Date()))!
        let row = #"{"timestamp":"\#(oldest.ISO8601Format())","type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","id":"old","server":"github","tool":"rare","status":"failed"}}}"#
        try row.write(to: home.appendingPathComponent(".codex/sessions/rare.jsonl"), atomically: true, encoding: .utf8)
        let period = try await library.scanUsage()
        let metrics = UsageMetrics(period: period, filter: UsageFilter())
        let events = await metrics.recent(matching: "", failuresOnly: false)
        XCTAssertEqual(events.count, 300)
        XCTAssertFalse(events.contains(where: { $0.tool == "rare" }))
        let matching = await metrics.recent(matching: "github / rare", failuresOnly: true)
        XCTAssertEqual(matching.map(\.title), ["github / rare"])
        let other = UsageMetrics(period: period, filter: UsageFilter(server: "vercel"))
        let excluded = await other.recent(matching: "rare", failuresOnly: false)
        XCTAssertTrue(excluded.isEmpty)
    }

    @MainActor
    func testOneScanForEveryAgentAndServerFilter() async throws {
        let library = Library(home: home, user: home)
        try writeUsageFixture(home)
        let cache = UsageCache()
        let period = try await cache.load(library, days: 7)
        let overall = UsageMetrics(period: period, filter: UsageFilter())
        let codex = UsageMetrics(period: period, filter: UsageFilter(agent: .codex))
        let claude = UsageMetrics(period: period, filter: UsageFilter(agent: .claude))
        XCTAssertEqual(overall.total.tokens.total, claude.total.tokens.total + codex.total.tokens.total)
        XCTAssertEqual(overall.total.tokens.requests, overall.days.reduce(0) { $0 + $1.stats.tokens.requests })
        XCTAssertEqual(overall.total.failures, overall.days.reduce(0) { $0 + $1.stats.failures })
        XCTAssertEqual(codex.files + claude.files, overall.files)
        let github = UsageMetrics(period: period, filter: UsageFilter(server: "github"))
        XCTAssertEqual(github.total.calls, overall.ranks[.servers]?["github"]?.count)
        XCTAssertEqual(github.total.failures, overall.ranks[.servers]?["github"]?.failed)
        XCTAssertNil(github.ranks[.skills])
        XCTAssertEqual(github.total.tokens.requests, 0)
        XCTAssertFalse(github.metrics.contains(.tokens))
        XCTAssertNil(UsageTotals().value(.errors))
        try FileManager.default.removeItem(at: home)
        let cached = try await cache.load(library, days: 7)
        XCTAssertEqual(cached.date, period.date)
        XCTAssertEqual(cached.all.files, 14)
        let refreshed = try await cache.load(library, days: 7, force: true)
        XCTAssertEqual(refreshed.all.files, 0)
    }
}
