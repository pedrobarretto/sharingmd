import Foundation

public struct UsageEvent: Sendable {
    public enum Kind: Sendable { case mcp, skill, read }
    public let agent: Agent
    public let date: Date
    public let kind: Kind
    public let name: String
    public let tool: String?
    public var failed: Bool?
    public var title: String { name + (tool.map { " / " + $0 } ?? "") }
}

/// Input excludes cache reads. Claude cache creation is part of new input.
public struct TokenUsage: Sendable, Equatable {
    public private(set) var input = 0
    public private(set) var cached = 0
    public private(set) var output = 0
    public private(set) var requests = 0
    public var total: Int { input + cached + output }

    public init() {}

    fileprivate init(input: Int, cached: Int, output: Int) {
        self.input = input
        self.cached = cached
        self.output = output
        requests = 1
    }

    public static func += (sum: inout TokenUsage, value: TokenUsage) {
        sum.input += value.input
        sum.cached += value.cached
        sum.output += value.output
        sum.requests += value.requests
    }
}

/// Diagnostics are counts only. Paths, prompts, credentials and arguments never enter a report.
public struct ScanIssues: Sendable, Equatable {
    public fileprivate(set) var inaccessible = 0
    public fileprivate(set) var skippedFiles = 0
    public fileprivate(set) var truncatedFiles = 0
    public fileprivate(set) var malformed = 0
    public fileprivate(set) var oversized = 0
    public fileprivate(set) var invalidCounts = 0

    fileprivate static func += (left: inout Self, right: Self) {
        left.inaccessible += right.inaccessible
        left.skippedFiles += right.skippedFiles
        left.truncatedFiles += right.truncatedFiles
        left.malformed += right.malformed
        left.oversized += right.oversized
        left.invalidCounts += right.invalidCounts
    }
}

public struct UsageReport: Sendable {
    public fileprivate(set) var tokens: [Agent: [Date: TokenUsage]] = [:]
    public fileprivate(set) var events: [UsageEvent] = []
    public fileprivate(set) var files = 0
    public fileprivate(set) var issues = ScanIssues()
    public var partial: Bool { issues != ScanIssues() }
    public fileprivate(set) var days: [Date] = []
}

/// Both agents share the same time boundaries. Agent filters reuse the scan, including its
/// own file counts and warnings. No session content is persisted or shared across windows.
public struct UsagePeriod: Sendable {
    public let date: Date
    public let all: UsageReport
    public let agents: [Agent: UsageReport]
}

extension Library {
    private var sessionEnvironment: [String: String] {
        user == fm.homeDirectoryForCurrentUser ? ProcessInfo.processInfo.environment : [:]
    }

    public func scanUsage(days: Int = 7, now: Date = Date()) async throws -> UsagePeriod {
        let environment = sessionEnvironment
        return try await withThrowingTaskGroup(of: (Agent, UsageReport).self) { group in
            for key in Agent.allCases {
                group.addTask {
                    let result = usage(days: days, agent: key, now: now, environment: environment)
                    try Task.checkCancellation()
                    return (key, result)
                }
            }
            var agents: [Agent: UsageReport] = [:]
            for try await (key, report) in group { agents[key] = report }
            var all = UsageReport(days: agents[.claude]?.days ?? [])
            for key in Agent.allCases {
                guard let report = agents[key] else { continue }
                all.files += report.files
                all.issues += report.issues
                all.tokens[key] = report.tokens[key]
                all.events.append(contentsOf: report.events)
            }
            all.events.sort { $0.date > $1.date }
            return UsagePeriod(date: now, all: all, agents: agents)
        }
    }

    public func usage(days: Int = 7, agent: Agent? = nil) -> UsageReport {
        // Explicit user roots (e.g. the screenshot library) must stay self-contained.
        return usage(days: days, agent: agent, now: Date(), environment: sessionEnvironment)
    }

    func usage(days: Int = 7, agent: Agent? = nil, now: Date, environment: [String: String] = [:]) -> UsageReport {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        let dates = ((days == 30 ? -29 : -6)...0).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
        var report = UsageReport(days: dates)
        for key in Agent.allCases where agent == nil || key == agent {
            let custom = environment[key == .claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"]
            let base = custom.map { URL(fileURLWithPath: $0) } ?? user.appendingPathComponent("." + key.id)
            let scan = SessionScan(agent: key, start: dates[0], now: now)
            scan.read(base.appendingPathComponent(key == .claude ? "projects" : "sessions"))
            report.files += scan.files
            report.issues += scan.issues
            report.events.append(contentsOf: scan.calls.values)
            for (id, skill) in scan.skillReads {
                guard let call = scan.calls[id], call.failed == false else { continue }
                report.events.append(UsageEvent(agent: key, date: call.date, kind: .read, name: skill, tool: nil))
            }
            for (date, tokens) in scan.requests.values {
                report.tokens[key, default: [:]][calendar.startOfDay(for: date), default: TokenUsage()] += tokens
            }
        }
        report.events.sort { $0.date > $1.date }
        return report
    }
}

// Session data stays off the UI thread. Neither request nor call IDs leave the scanner.
private final class SessionScan {
    let agent: Agent
    let start: Date
    let now: Date
    var calls: [String: UsageEvent] = [:]
    var skillReads: [String: String] = [:]
    var requests: [String: (Date, TokenUsage)] = [:]
    private var previousTotal: Int?
    var issues = ScanIssues()
    var files = 0
    private let iso = Date.ISO8601FormatStyle()
    private let fractional = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    private var sources: [(url: URL, modified: Date, size: Int)] = []

    init(agent: Agent, start: Date, now: Date) {
        self.agent = agent
        self.start = start
        self.now = now
    }

    private func discover(_ dir: URL, depth: Int = 0) {
        do {
            guard let type = try fileType(dir) else { return }
            guard type == .typeDirectory, depth <= 8 else { issues.inaccessible += 1; return }
            for path in try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) {
                guard !Task.isCancelled else { return }
                guard let attr = try? fm.attributesOfItem(atPath: path.path) else { issues.inaccessible += 1; continue }
                if attr[.type] as? FileAttributeType == .typeDirectory {
                    discover(path, depth: depth + 1)
                } else if attr[.type] as? FileAttributeType == .typeRegular, path.pathExtension == "jsonl",
                          let date = attr[.modificationDate] as? Date, date >= start,
                          let size = attr[.size] as? Int, size > 0 {
                    sources.append((path, date, size))
                }
            }
        } catch { issues.inaccessible += 1 }
    }

    func read(_ dir: URL) {
        discover(dir)
        var budget = 512 * 1024 * 1024
        for (index, source) in sources.sorted(by: { $0.modified > $1.modified }).enumerated() {
            guard !Task.isCancelled else { return }
            guard budget > 0 else { issues.skippedFiles += sources.count - index; break }
            let size = min(source.size, budget)
            budget -= size
            do {
                try readLines(source.url, offset: source.size - size, count: size)
                files += 1
            } catch { issues.inaccessible += 1 }
        }
    }

    private func readLines(_ url: URL, offset: Int, count: Int) throws {
        previousTotal = nil
        let fd = open(url.path, O_RDONLY | O_NOFOLLOW)
        guard fd >= 0 else { throw Failure(tr("Arquivo de sessão indisponível.", "Session file unavailable.")) }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var remaining = count
        var line = Data()
        var skip = offset > 0
        let newline = Data([10])
        if skip {
            issues.truncatedFiles += 1
            try handle.seek(toOffset: UInt64(offset))
        }
        while remaining > 0, let chunk = try handle.read(upToCount: min(remaining, 256 * 1024)), !chunk.isEmpty {
            try Task.checkCancellation()
            remaining -= chunk.count
            var rest = chunk[...]
            while !rest.isEmpty {
                let end = rest.range(of: newline)?.lowerBound ?? rest.endIndex
                if !skip && line.count + (end - rest.startIndex) > 2 * 1024 * 1024 {
                    issues.oversized += 1
                    skip = true
                }
                if !skip { line.append(rest[..<end]) }
                if end == rest.endIndex { break }
                if !skip { parse(line) }
                line.removeAll(keepingCapacity: true)
                skip = false
                rest = rest[(end + 1)...]
            }
        }
        if !skip { parse(line) }
        if remaining > 0 { issues.truncatedFiles += 1 }
    }

    private static let claudeSignals = [#""usage""#, "tool_use", "tool_result"].map { Data($0.utf8) }
    private static let codexSignals = [#""token_count""#, "mcp__", "mcp_tool_call_end", "McpToolCall", "SKILL.md"].map { Data($0.utf8) }

    private func parse(_ line: Data) {
        let signals = agent == .claude ? Self.claudeSignals : Self.codexSignals
        guard signals.contains(where: { line.range(of: $0) != nil }) else { return }
        guard let row = try? JSONSerialization.jsonObject(with: line) as? Object else { issues.malformed += 1; return }
        guard let stamp = row["timestamp"] as? String,
              let date = try? (stamp.contains(".") ? fractional : iso).parse(stamp),
              date <= now, let type = row["type"] as? String else { return }
        // A limit refresh shortly after midnight can repeat yesterday's counters.
        recordTokens(row, type: type, date: date)
        guard date >= start else { return }

        func add(_ id: Any?, _ kind: UsageEvent.Kind, _ name: Any?, _ tool: Any? = nil, failed: Bool? = nil) {
            func valid(_ value: String) -> Bool {
                guard let first = value.first, value.utf8.count <= 128, !".:-".contains(first) else { return false }
                return value.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || "_.:-".contains($0)) }
            }
            guard let id = id as? String, !id.isEmpty, id.utf8.count <= 256, let name = name as? String, valid(name),
                  kind != .mcp || valid(tool as? String ?? ""), calls[id] == nil || failed != nil else { return }
            var server = name
            var action = tool as? String
            if kind == .mcp, name == "sharingmd", let value = action,
               value.range(of: #"^[a-z0-9]+(?:[-_][a-z0-9]+)*__[a-zA-Z0-9_-]+\z"#, options: .regularExpression) != nil,
               let split = value.range(of: "__") {
                server = String(value[..<split.lowerBound])
                action = String(value[split.upperBound...])
            }
            calls[id] = UsageEvent(agent: agent, date: calls[id]?.date ?? date, kind: kind, name: server,
                                   tool: action, failed: failed)
        }
        // A gateway read is both an MCP call and a skill read. Ignore assets and continuation pages.
        func readSkill(_ id: Any?, _ arguments: Any?) {
            guard let id = id as? String, let call = calls[id], call.name == "sharingmd", call.tool == "read_skill" else { return }
            var input = arguments as? Object
            if let raw = arguments as? String {
                input = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? Object
            }
            guard let input, let skill = input["id"] as? String, skill.utf8.count <= 64,
                  matches(skill, "^[a-z0-9]+(-[a-z0-9]+)*$"),
                  input["path"] == nil || input["path"] as? String == "SKILL.md",
                  input["offset"] == nil || input["offset"] as? Int == 0 else { return }
            skillReads[id] = skill
        }
        func mcp(_ id: Any?, _ name: String, _ arguments: Any?) {
            guard name.hasPrefix("mcp__"), let split = name.dropFirst(5).range(of: "__") else { return }
            add(id, .mcp, String(name[..<split.lowerBound].dropFirst(5)), String(name[split.upperBound...]))
            readSkill(id, arguments)
        }
        if agent == .claude {
            guard let blocks = (row["message"] as? Object)?["content"] as? [Object] else { return }
            for block in blocks {
                if type == "assistant", block["type"] as? String == "tool_use", let name = block["name"] as? String {
                    if name == "Skill" { add(block["id"], .skill, (block["input"] as? Object)?["skill"]) }
                    else { mcp(block["id"], name, block["input"]) }
                }
                if type == "user", block["type"] as? String == "tool_result", let id = block["tool_use_id"] as? String {
                    calls[id]?.failed = block["is_error"] as? Bool ?? false
                }
            }
            return
        }
        guard let p = row["payload"] as? Object, let event = p["type"] as? String else { return }
        func isError(_ result: Object?) -> Bool {
            result?["isError"] as? Bool == true || result?["is_error"] as? Bool == true
        }
        if type == "event_msg", event == "mcp_tool_call_end", let invocation = p["invocation"] as? Object {
            let result = p["result"] as? Object
            let ok = result?["Ok"] as? Object
            let failed: Bool? = result?["Err"] != nil || isError(ok) ? true : (ok == nil ? nil : false)
            add(p["call_id"], .mcp, invocation["server"], invocation["tool"], failed: failed)
            readSkill(p["call_id"], invocation["arguments"])
        }
        if type == "event_msg", event == "item_completed", let item = p["item"] as? Object, item["type"] as? String == "McpToolCall" {
            let status = item["status"] as? String
            let failed: Bool? = status == "failed" || isError(item["result"] as? Object) ? true : (status == "completed" ? false : nil)
            add(item["id"], .mcp, item["server"], item["tool"], failed: failed)
            readSkill(item["id"], item["arguments"])
        }
        guard type == "response_item" else { return }
        if event == "function_call", let name = p["name"] as? String {
            if let ns = p["namespace"] as? String, ns.hasPrefix("mcp__") { mcp(p["call_id"], ns + "__" + name, p["arguments"]) }
            else { mcp(p["call_id"], name, p["arguments"]) }
            guard ["exec_command", "shell_command", "read_file"].contains(name), let raw = p["arguments"] as? String, raw.contains("SKILL.md"),
                  let args = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? Object else { return }
            let command = (args["cmd"] ?? args["command"]) as? String ?? ""
            let path = name == "read_file" ? args["file_path"] as? String :
                capture(#"^(?:cat|head(?: -n \d+)?|sed -n ['"]\d+,\d+p['"])\s+['"]?([^;&|<>\s'"]+)['"]?$"#, in: command)
            let skill = capture(#"(?:^|/)skills/([\w.:-]+)/SKILL\.md$"#, in: path ?? "")
            add(p["call_id"], .read, skill)
        }
        if event == "message", p["role"] as? String == "user", let blocks = p["content"] as? [Object] {
            for block in blocks where block["type"] as? String == "input_text" {
                if let text = block["text"] as? String,
                   let skill = capture(#"^<skill>\s*<name>([\w.:-]+)</name>\s*<path>[^\n]+/SKILL\.md</path>"#, in: text) {
                    add("skill:" + stamp + ":" + skill, .skill, skill)
                }
            }
        }
    }

    private func recordTokens(_ row: Object, type: String, date: Date) {
        let key: String, usage: Object
        if agent == .claude {
            // Each content block repeats its message usage. Later blocks may update the output count.
            guard date >= start, type == "assistant", let message = row["message"] as? Object,
                  let counts = message["usage"] as? Object, let id = message["id"] as? String,
                  !id.isEmpty, id.utf8.count <= 256 else { return }
            let request = row["requestId"] as? String ?? ""
            guard request.utf8.count <= 256 else { return }
            key = id + ":" + request
            usage = counts
        } else {
            // Dedupe consecutive limit updates within a file, then copied rows across resumed sessions.
            guard type == "event_msg", let payload = row["payload"] as? Object,
                  payload["type"] as? String == "token_count", let info = payload["info"] as? Object,
                  let counts = info["last_token_usage"] as? Object,
                  let total = (info["total_token_usage"] as? Object)?["total_tokens"] as? Int,
                  total >= 0, total != previousTotal else { return }
            previousTotal = total
            guard date >= start else { return }
            key = "\(date.timeIntervalSince1970):\(total)"
            usage = counts
        }
        // Bound untrusted per-request counts so even the maximum scan cannot overflow Int.
        func count(_ field: String) -> Int? {
            guard let raw = usage[field] else { return 0 }
            guard let value = raw as? Int, (0...1_000_000_000).contains(value) else { return nil }
            return value
        }
        guard let input = count("input_tokens"), let output = count("output_tokens"),
              let creation = count("cache_creation_input_tokens"),
              let cached = count(agent == .claude ? "cache_read_input_tokens" : "cached_input_tokens"),
              agent == .claude || cached <= input else { issues.invalidCounts += 1; return }
        let fresh = agent == .claude ? input + creation : input - cached
        requests[key] = (date, TokenUsage(input: fresh, cached: cached, output: output))
    }

    private func capture(_ pattern: String, in text: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
              let range = Range(match.range(at: 1), in: text) else { return nil }
        return String(text[range])
    }
}
