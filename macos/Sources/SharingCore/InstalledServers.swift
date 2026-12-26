import Foundation
import TOMLDecoder

// A server the agent loads on this Mac, whether SharingMD wrote it or not.
public struct InstalledServer: Identifiable, Equatable, Sendable {
    public let agent: Agent
    public let name: String
    /// The Claude Code project for a local-scope entry. `nil` applies to every project.
    public let project: String?
    /// Remote servers use HTTP or SSE. Local servers start a command on this Mac.
    public let remote: Bool
    public let summary: String
    public let enabled: Bool
    /// Entries in the agent manifest. Change them in Agentes, not here.
    public let managed: Bool
    let fingerprint: String

    public var id: String { agent.id + "/" + (project ?? "") + "/" + name }
}

private let secretPattern = "key|token|secret|passw|auth|credential|bearer|cookie"

private func secret(_ text: String) -> Bool {
    text.range(of: secretPattern, options: [.regularExpression, .caseInsensitive]) != nil
}

// Show enough to recognize a server. Never return headers, environment values or URL queries.
func redactURL(_ text: String) -> String {
    guard let url = URLComponents(string: text), let scheme = url.scheme?.lowercased(),
          let host = url.host, !host.isEmpty else { return tr("URL inválida", "Invalid URL") }
    let path = url.percentEncodedPath
    return scheme + "://" + host.lowercased() + (url.port.map { ":\($0)" } ?? "") + (path == "/" ? "" : path)
}

func redactArguments(_ args: [String]) -> [String] {
    var hide = false
    return args.map { arg in
        let flag = arg.hasPrefix("-") ? arg.firstIndex(of: "=") : nil
        let result: String
        if hide && !arg.hasPrefix("-") { result = "•••" }
        else if let flag, secret(String(arg[..<flag])) { result = arg[..<flag] + "=•••" }
        else if arg.lowercased().hasPrefix("http://") || arg.lowercased().hasPrefix("https://") { result = redactURL(arg) }
        else if matches(arg, "^[A-Za-z0-9+_.-]{32,}={0,2}$") { result = "•••" }
        else { result = arg }
        hide = flag == nil && arg.count > 1 && arg.hasPrefix("-") && secret(arg)
        return result
    }
}

private let tomlHeader = try! NSRegularExpression(pattern: #"^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$"#)

// Remove a whole [mcp_servers.NAME] table and its subtables, then prove by reparsing
// that nothing else changed. Inline tables and unusual layouts are left to the Codex CLI.
func withoutTable(_ raw: String, _ name: String) -> String? {
    let keys = [name, "\"" + name + "\"", "'" + name + "'"].map { "mcp_servers." + $0 }
    func owned(_ path: String) -> Bool {
        let normalized = path.replacingOccurrences(of: #"\s*\.\s*"#, with: ".", options: .regularExpression)
        return keys.contains { normalized == $0 || normalized.hasPrefix($0 + ".") }
    }
    func header(_ line: String) -> String? {
        let text = line.hasSuffix("\r") ? String(line.dropLast()) : line
        let range = NSRange(text.startIndex..., in: text)
        guard let match = tomlHeader.firstMatch(in: text, range: range),
              let path = Range(match.range(at: 1), in: text) else { return nil }
        return String(text[path])
    }
    var parts = raw.components(separatedBy: "\n")
    let last = parts.removeLast()
    var lines = parts.map { $0 + "\n" }
    if !last.isEmpty { lines.append(last) }
    var kept: [String] = []
    var removing: [String] = []
    var skipping = false
    var removed = false
    for line in lines {
        if let path = header(line.hasSuffix("\n") ? String(line.dropLast()) : line) {
            let mine = owned(path)
            if skipping && !mine {
                // Comments directly above the next table belong to it.
                var start = removing.count
                while start > 0 && trim(removing[start - 1]).hasPrefix("#") { start -= 1 }
                kept += removing[start...]
                removing = []
            }
            skipping = mine
            removed = removed || mine
        }
        if skipping { removing.append(line) } else { kept.append(line) }
    }
    guard removed else { return nil }
    if skipping { while let line = kept.last, trim(line).isEmpty { kept.removeLast() } }
    let next = kept.joined()
    func document(_ text: String) -> Object? {
        guard let table = try? tomlTable(text), var value = try? Object(table) else { return nil }
        if var servers = value["mcp_servers"] as? Object {
            servers.removeValue(forKey: name)
            value["mcp_servers"] = servers.isEmpty ? nil : servers
        }
        return value
    }
    guard let expected = document(raw), let actual = document(next),
          (expected as NSDictionary).isEqual(to: actual),
          (try? codexServers(raw))?[name] != nil, (try? codexServers(next))?[name] == nil else { return nil }
    return next
}

extension Library {
    func nativeConfig(_ agent: Agent) -> URL {
        let custom = ProcessInfo.processInfo.environment[agent == .claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"]
        if agent == .claude {
            return (custom.map { URL(fileURLWithPath: $0) } ?? user).appendingPathComponent(".claude.json")
        }
        return (custom.map { URL(fileURLWithPath: $0) } ?? user.appendingPathComponent(".codex"))
            .appendingPathComponent("config.toml")
    }

    private func managedNames(_ agent: Agent) -> Set<String> {
        guard let data = try? readFile(home.appendingPathComponent(agent.id + ".json")),
              let state = try? JSONSerialization.jsonObject(with: data) as? Object else { return [] }
        if agent == .claude { return Set((state["servers"] as? Object ?? [:]).keys) }
        if let block = state["toml"] as? String, let servers = try? codexServers(block) { return Set(servers.keys) }
        return Set(state["managed"] as? [String] ?? [])
    }

    func describe(_ agent: Agent, _ name: String, _ value: Any, project: String?,
                  managed: Set<String>) -> InstalledServer? {
        guard let entry = value as? Object else { return nil }
        let url = entry["url"] as? String ?? entry["serverUrl"] as? String
        let type = entry["type"] as? String ?? (url == nil ? "stdio" : "http")
        let remote = url != nil || ["http", "sse", "streamable-http"].contains(type)
        let args = (entry["args"] as? [Any] ?? []).map { "\($0)" }
        let summary: String
        if remote { summary = url.map(redactURL) ?? tr("Remoto", "Remote") } else {
            summary = ([entry["command"] as? String ?? "?"] + redactArguments(args)).joined(separator: " ")
        }
        // Same digest as the CLI, so either one can check a request published by the other.
        let parts = [type, url ?? "", entry["command"] as? String ?? ""] + args
        return InstalledServer(agent: agent, name: name, project: project, remote: remote, summary: summary,
                               enabled: entry["enabled"] as? Bool != false && entry["disabled"] as? Bool != true,
                               managed: project == nil && (name == "sharingmd" || managed.contains(name)),
                               fingerprint: digest(Data(parts.joined(separator: "\u{0}").utf8)))
    }

    func entries(_ agent: Agent) throws -> [InstalledServer] {
        guard let raw = try readFile(nativeConfig(agent)) else { return [] }
        let managed = managedNames(agent)
        var results: [InstalledServer] = []
        if agent == .claude {
            guard let document = try? JSONSerialization.jsonObject(with: raw) as? Object else {
                throw Failure(tr("Confira o JSON de configuração do Claude Code.", "Check the Claude Code settings JSON."))
            }
            for (name, value) in document["mcpServers"] as? Object ?? [:] {
                if let server = describe(agent, name, value, project: nil, managed: managed) {
                    results.append(server)
                }
            }
            for (project, settings) in document["projects"] as? Object ?? [:] {
                for (name, value) in (settings as? Object)?["mcpServers"] as? Object ?? [:] {
                    if let server = describe(agent, name, value, project: project, managed: managed) {
                        results.append(server)
                    }
                }
            }
        } else {
            for (name, value) in try codexServers(String(decoding: raw, as: UTF8.self)) {
                if let server = describe(agent, name, value, project: nil, managed: managed) {
                    results.append(server)
                }
            }
        }
        return results
    }

    public func installedServers() -> (servers: [InstalledServer], problems: [String]) {
        var servers: [InstalledServer] = []
        var problems: [String] = []
        for agent in Agent.allCases {
            do { servers += try entries(agent) }
            catch { problems.append(tr("Não foi possível ler a configuração de ", "Couldn’t read settings for ") + agent.title + ".") }
        }
        servers.sort {
            ($0.agent.id, $0.project ?? "", $0.name) < ($1.agent.id, $1.project ?? "", $1.name)
        }
        return (servers, problems)
    }

    /// Removes the entry from the agent's own file and returns the backup.
    @discardableResult
    public func removeInstalled(_ server: InstalledServer) throws -> URL {
        try locked { try removeEntry(server) }
    }

    // Callers hold the library lock.
    func removeEntry(_ server: InstalledServer) throws -> URL {
        do {
            guard let current = try entries(server.agent).first(where: { $0.id == server.id }) else {
                throw Failure(tr("MCP não encontrado em \(server.agent.title). Atualize a lista.", "MCP not found in \(server.agent.title). Refresh the list."))
            }
            guard !current.managed else {
                throw Failure(tr("O SharingMD gerencia esta conexão. Em Agentes, revise o acesso ou desconecte o agente.",
                                 "SharingMD manages this connection. Open Agents to review access or disconnect the agent."))
            }
            guard current.fingerprint == server.fingerprint else {
                throw Failure(tr("A configuração mudou. Atualize a lista antes de remover.", "The configuration changed. Refresh the list before removing this server."))
            }
            let file = nativeConfig(server.agent)
            guard let raw = try readFile(file) else { throw Failure(tr("Configuração ausente. Atualize a lista.", "Settings file missing. Refresh the list.")) }
            let next: Data
            if server.agent == .claude {
                guard var document = try? JSONSerialization.jsonObject(with: raw) as? Object else {
                    throw Failure(tr("Confira o JSON de configuração do Claude Code.", "Check the Claude Code settings JSON."))
                }
                if let project = server.project {
                    var projects = document["projects"] as? Object ?? [:]
                    var settings = projects[project] as? Object ?? [:]
                    var servers = settings["mcpServers"] as? Object ?? [:]
                    servers.removeValue(forKey: server.name)
                    settings["mcpServers"] = servers
                    projects[project] = settings
                    document["projects"] = projects
                } else {
                    var servers = document["mcpServers"] as? Object ?? [:]
                    servers.removeValue(forKey: server.name)
                    document["mcpServers"] = servers
                }
                next = try encodeJSON(document, pretty: true) + Data([10])
            } else {
                guard let text = String(data: raw, encoding: .utf8), let result = withoutTable(text, server.name) else {
                    throw Failure(tr("O app não conseguiu isolar esta entrada. Revise o servidor no Codex.", "SharingMD couldn’t isolate this entry. Review the server in Codex."))
                }
                next = Data(result.utf8)
            }
            let backup = home.appendingPathComponent("backups/" + UUID().uuidString + "/" + String(file.path.dropFirst()))
            try writeFile(raw, to: backup)
            guard try readFile(file) == raw else { throw Failure(tr("O arquivo mudou. Atualize a lista e tente novamente.", "The file changed. Refresh the list and try again.")) }
            try writeFile(next, to: file)
            return backup
        }
    }
}
