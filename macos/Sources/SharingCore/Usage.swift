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

public struct UsageReport: Sendable {
    public fileprivate(set) var events: [UsageEvent] = []
    public fileprivate(set) var files = 0
    public fileprivate(set) var partial = false
    public fileprivate(set) var days: [Date] = []
}

extension Library {
    public func usage(days: Int = 7, agent: Agent? = nil) -> UsageReport {
        usage(days: days, agent: agent, now: Date(), environment: ProcessInfo.processInfo.environment)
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
            report.partial = report.partial || scan.partial
            report.events.append(contentsOf: scan.calls.values)
        }
        report.events.sort { $0.date > $1.date }
        return report
    }
}

// Read only on request, off the UI thread. Call IDs never leave this scanner.
private final class SessionScan {
    let agent: Agent
    let start: Date
    let now: Date
    var calls: [String: UsageEvent] = [:]
    var partial = false
    var files = 0
    private let iso = ISO8601DateFormatter()
    private let fractional = ISO8601DateFormatter()
    private var sources: [(url: URL, modified: Date, size: Int)] = []

    init(agent: Agent, start: Date, now: Date) {
        self.agent = agent
        self.start = start
        self.now = now
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    }

    private func discover(_ dir: URL, depth: Int = 0) {
        do {
            guard let type = try fileType(dir) else { return }
            guard type == .typeDirectory, depth <= 8 else { partial = true; return }
            for path in try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) {
                guard let attr = try? fm.attributesOfItem(atPath: path.path) else { partial = true; continue }
                if attr[.type] as? FileAttributeType == .typeDirectory {
                    discover(path, depth: depth + 1)
                } else if attr[.type] as? FileAttributeType == .typeRegular, path.pathExtension == "jsonl",
                          let date = attr[.modificationDate] as? Date, date >= start,
                          let size = attr[.size] as? Int, size > 0 {
                    sources.append((path, date, size))
                }
            }
        } catch { partial = true }
    }

    func read(_ dir: URL) {
        discover(dir)
        var budget = 512 * 1024 * 1024
        for source in sources.sorted(by: { $0.modified > $1.modified }) {
            guard budget > 0, !Task.isCancelled else { partial = true; break }
            let size = min(source.size, budget)
            budget -= size
            do {
                try readLines(source.url, offset: source.size - size, count: size)
                files += 1
            } catch { partial = true }
        }
    }

    private func readLines(_ url: URL, offset: Int, count: Int) throws {
        let fd = open(url.path, O_RDONLY | O_NOFOLLOW)
        guard fd >= 0 else { throw Failure(tr("Arquivo de sessão indisponível.", "Session file unavailable.")) }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var remaining = count
        var line = Data()
        var skip = offset > 0
        if skip {
            partial = true
            try handle.seek(toOffset: UInt64(offset))
        }
        while remaining > 0, let chunk = try handle.read(upToCount: min(remaining, 65536)), !chunk.isEmpty {
            try Task.checkCancellation()
            remaining -= chunk.count
            var rest = chunk[...]
            while !rest.isEmpty {
                let end = rest.firstIndex(of: 10) ?? rest.endIndex
                if !skip { line.append(rest[..<end]) }
                if line.count > 2 * 1024 * 1024 { partial = true; skip = true }
                if end == rest.endIndex { break }
                if !skip { parse(line) }
                line.removeAll(keepingCapacity: true)
                skip = false
                rest = rest[(end + 1)...]
            }
        }
        if !skip { parse(line) }
        if remaining > 0 { partial = true }
    }

    private static let signals = ["tool_use", "tool_result", "mcp__", "mcp_tool_call_end", "McpToolCall", "SKILL.md"].map { Data($0.utf8) }
    private func parse(_ line: Data) {
        guard Self.signals.contains(where: { line.range(of: $0) != nil }) else { return }
        guard let row = try? JSONSerialization.jsonObject(with: line) as? Object else { partial = true; return }
        guard let stamp = row["timestamp"] as? String, let date = fractional.date(from: stamp) ?? iso.date(from: stamp),
              date >= start, date <= now, let type = row["type"] as? String else { return }

        func add(_ id: Any?, _ kind: UsageEvent.Kind, _ name: Any?, _ tool: Any? = nil, failed: Bool? = nil) {
            func valid(_ value: String) -> Bool {
                value.utf8.count <= 128 && value.range(of: #"^[A-Za-z0-9_][A-Za-z0-9_.:-]*\z"#, options: .regularExpression) != nil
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
        func mcp(_ id: Any?, _ name: String) {
            guard name.hasPrefix("mcp__"), let split = name.dropFirst(5).range(of: "__") else { return }
            add(id, .mcp, String(name[..<split.lowerBound].dropFirst(5)), String(name[split.upperBound...]))
        }
        if agent == .claude {
            guard let blocks = (row["message"] as? Object)?["content"] as? [Object] else { return }
            for block in blocks {
                if type == "assistant", block["type"] as? String == "tool_use", let name = block["name"] as? String {
                    if name == "Skill" { add(block["id"], .skill, (block["input"] as? Object)?["skill"]) }
                    else { mcp(block["id"], name) }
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
        }
        if type == "event_msg", event == "item_completed", let item = p["item"] as? Object, item["type"] as? String == "McpToolCall" {
            let status = item["status"] as? String
            let failed: Bool? = status == "failed" || isError(item["result"] as? Object) ? true : (status == "completed" ? false : nil)
            add(item["id"], .mcp, item["server"], item["tool"], failed: failed)
        }
        guard type == "response_item" else { return }
        if event == "function_call", let name = p["name"] as? String {
            if let ns = p["namespace"] as? String, ns.hasPrefix("mcp__") { mcp(p["call_id"], ns + "__" + name) }
            else { mcp(p["call_id"], name) }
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

    private func capture(_ pattern: String, in text: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
              let range = Range(match.range(at: 1), in: text) else { return nil }
        return String(text[range])
    }
}
