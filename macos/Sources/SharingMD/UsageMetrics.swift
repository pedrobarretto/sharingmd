import Foundation
import SharingCore

/// A window keeps at most two scans (7 and 30 days). Changing agent or server never reads a file.
@MainActor final class UsageCache {
    private var periods: [Int: UsagePeriod] = [:]
    private var running: [Int: Task<UsagePeriod, Error>] = [:]

    deinit { for scan in running.values { scan.cancel() } }

    func load(_ library: Library, days: Int, force: Bool = false) async throws -> UsagePeriod {
        if let pending = running[days] { return try await pending.value }
        if !force, let saved = periods[days], -60...0 ~= saved.date.timeIntervalSinceNow,
           Calendar.current.isDateInToday(saved.date) { return saved }
        let task = Task { try await library.scanUsage(days: days) }
        running[days] = task
        defer { running[days] = nil }
        let result = try await task.value
        periods[days] = result
        return result
    }
}

enum UsageMetric: Hashable {
    case tokens, calls, skills, errors

    var title: String {
        switch self {
        case .tokens: tr("Total de tokens", "Total tokens")
        case .calls: tr("Chamadas MCP", "MCP calls")
        case .skills: tr("Usos de skills", "Skill uses")
        case .errors: tr("Taxa de erro", "Error rate")
        }
    }
}

struct UsageTotals: Sendable {
    var tokens = TokenUsage()
    var calls = 0
    var failures = 0
    var known = 0
    var reads = 0
    var invocations = 0
    var skills: Int { reads + invocations }

    mutating func add(_ event: UsageEvent) {
        switch event.kind {
        case .mcp:
            calls += 1
            if event.failed != nil { known += 1 }
            if event.failed == true { failures += 1 }
        case .read: reads += 1
        case .skill: invocations += 1
        }
    }

    func value(_ metric: UsageMetric) -> Double? {
        switch metric {
        case .tokens: Double(tokens.total)
        case .calls: Double(calls)
        case .skills: Double(skills)
        case .errors: known == 0 ? nil : Double(failures) / Double(known)
        }
    }

    func formatted(_ metric: UsageMetric) -> String {
        guard let number = value(metric) else { return "—" }
        let locale = AppLanguage.preferred.locale
        return metric == .errors
            ? number.formatted(.percent.precision(.fractionLength(0...1)).locale(locale))
            : Int(number).formatted(.number.locale(locale))
    }
}

struct UsageDay: Identifiable, Sendable {
    let id: Date
    var stats = UsageTotals()
}

struct UsageRank: Identifiable, Sendable {
    let id: String
    let source: String
    let last: Date
    var count = 0
    var failed = 0

    mutating func add(_ event: UsageEvent) {
        count += 1
        if event.failed == true { failed += 1 }
    }
}

enum UsageList: CaseIterable, Sendable {
    case servers, tools, skills, agents, recent, unused

    var title: String {
        switch self {
        case .servers: "MCPs"
        case .tools: tr("Ferramentas", "Tools")
        case .skills: "Skills"
        case .agents: tr("Agentes", "Agents")
        case .recent: tr("Recentes", "Recent")
        case .unused: tr("Sem uso", "Unused")
        }
    }
}

struct UsageFilter: Equatable, Sendable {
    var days = 7
    var agent: Agent?
    var server = ""
}

/// Aggregate once per filter, away from the main thread. Hover updates only the selected point.
struct UsageMetrics: Sendable {
    let filter: UsageFilter
    let timestamp: Date
    let files: Int
    let issues: ScanIssues
    let partial: Bool
    let servers: [String]
    let days: [UsageDay]
    let total: UsageTotals
    let agents: [Agent: UsageTotals]
    let ranks: [UsageList: [String: UsageRank]]
    private let events: [UsageEvent]

    var metrics: [UsageMetric] {
        if !filter.server.isEmpty { return [.calls, .errors] }
        return total.tokens.requests == 0 ? [.calls, .skills, .errors] : [.tokens, .calls, .skills, .errors]
    }

    var isEmpty: Bool { total.calls == 0 && total.skills == 0 && total.tokens.requests == 0 }

    init(period: UsagePeriod, filter: UsageFilter) {
        self.filter = filter
        timestamp = period.date
        let report = filter.agent.flatMap { period.agents[$0] } ?? period.all
        files = report.files
        issues = report.issues
        partial = report.partial
        var points = report.days.map { UsageDay(id: $0) }
        let index = Dictionary(uniqueKeysWithValues: report.days.enumerated().map { ($0.element, $0.offset) })
        var sum = UsageTotals()
        var perAgent: [Agent: UsageTotals] = [:]
        if filter.server.isEmpty {
            for (agent, tokens) in report.tokens {
                for (day, value) in tokens {
                    if let n = index[day] { points[n].stats.tokens += value }
                    sum.tokens += value
                    perAgent[agent, default: UsageTotals()].tokens += value
                }
            }
        }
        var groups: [UsageList: [String: UsageRank]] = [:]
        var names = Set<String>()
        let calendar = Calendar.current
        for event in report.events {
            if event.kind == .mcp { names.insert(event.name) }
            guard filter.server.isEmpty || (event.kind == .mcp && event.name == filter.server) else { continue }
            if let n = index[calendar.startOfDay(for: event.date)] { points[n].stats.add(event) }
            sum.add(event)
            perAgent[event.agent, default: UsageTotals()].add(event)
            func update(_ group: UsageList, _ id: String) {
                groups[group, default: [:]][id, default: UsageRank(id: id, source: event.name, last: event.date)].add(event)
            }
            if event.kind == .mcp {
                update(.servers, event.name)
                update(.tools, event.title)
            } else { update(.skills, event.name) }
            update(.agents, event.agent.title)
        }
        servers = names.sorted()
        days = points
        total = sum
        agents = perAgent
        ranks = groups
        events = report.events
    }

    /// Limit the rows after matching so a rarely used tool still opens its own history.
    func recent(matching text: String, failuresOnly: Bool) async -> [UsageEvent] {
        let query = text.trimmingCharacters(in: .whitespacesAndNewlines)
        var matches: [UsageEvent] = []
        for event in events {
            if Task.isCancelled { return [] }
            if !filter.server.isEmpty && (event.kind != .mcp || event.name != filter.server) { continue }
            if failuresOnly && event.failed != true { continue }
            if !query.isEmpty && !(event.title + " " + event.agent.title).localizedStandardContains(query) { continue }
            matches.append(event)
            if matches.count == 300 { break }
        }
        return matches
    }
}
