import Foundation

public struct ServerDefinition: Sendable {
    public let name: String
    public let json: String
    public let summary: String

    private init(name: String, config: Object) throws {
        self.name = name
        let validated = try serverConfig(String(decoding: encodeJSON(config), as: UTF8.self))
        json = String(decoding: try encodeJSON(validated, pretty: true), as: UTF8.self) + "\n"
        if let url = validated["url"] as? String {
            summary = url
        } else {
            let args = validated["args"] as? [String] ?? []
            summary = ([validated["command"] as? String ?? ""] + args).joined(separator: " ")
        }
    }

    public static func slug(_ title: String) -> String {
        let folded = title.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "pt_BR"))
        let value = folded.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
        return String(value.prefix(64)).trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    }

    public init(input: String, identifier: String = "", variables: String = "") throws {
        let invalid = Failure(tr("Cole uma URL HTTP ou um comando simples, sem credenciais, pipes ou redirecionamentos.", "Paste an HTTP URL or a simple command without credentials, pipes, or redirects."))
        var words = try Self.arguments(input)
        var name = trim(identifier)
        if words.starts(with: ["codex", "mcp", "add"]) || words.starts(with: ["claude", "mcp", "add"]) {
            words.removeFirst(3)
            if words.starts(with: ["--transport", "http"]) || words.starts(with: ["--transport", "stdio"]) {
                words.removeFirst(2)
            }
            guard words.count >= 2, !words[0].hasPrefix("-") else { throw invalid }
            if name.isEmpty { name = Self.slug(words[0]) }
            words.removeFirst()
            if ["--", "--url"].contains(words[0]) { words.removeFirst() }
        }
        let env = variables.split { $0 == "," || $0.isWhitespace }.map(String.init)
        guard let command = words.first, !command.hasPrefix("-") else { throw invalid }
        if command.contains("://") {
            guard words.count == 1, env.count <= 1, let host = URLComponents(string: command)?.host else {
                throw Failure(tr("Use uma única URL HTTP e, se necessário, o nome de uma variável de token.", "Use a single HTTP URL and, if needed, a token variable name."))
            }
            let parts = host.split(separator: ".").filter { !["www", "api", "mcp"].contains($0) }
            if name.isEmpty { name = Self.slug(parts.dropLast().last.map(String.init) ?? host) }
            var config: Object = ["type": "http", "url": command]
            config["tokenEnv"] = env.first
            try self.init(name: name, config: config)
        } else {
            guard !words.contains(where: { $0.contains("=") || $0.lowercased().range(
                of: "^--?(api[-_]?key|token|password|secret|header|authorization|env|bearer-token)$",
                options: .regularExpression) != nil }) else { throw invalid }
            let executable = URL(fileURLWithPath: command).lastPathComponent
            var candidate = executable
            if ["npx", "uvx", "bunx", "node", "python", "python3", "deno"].contains(executable) {
                guard let package = words.dropFirst().first(where: { !$0.hasPrefix("-") }) else { throw invalid }
                let parts = package.split(separator: "/")
                candidate = String(parts.last?.prefix(while: { $0 != "@" }) ?? "")
                if candidate == "mcp", parts.count == 2, parts[0].hasPrefix("@") {
                    candidate = String(parts[0].dropFirst())
                }
            }
            try self.init(name: name.isEmpty ? Self.slug(candidate) : name,
                          config: ["type": "stdio", "command": command, "args": Array(words.dropFirst()), "env": env])
        }
    }

    // Tokenize a pasted command as data. Never evaluate shell expansions or execute it.
    private static func arguments(_ input: String) throws -> [String] {
        let invalid = Failure(tr("Confira as aspas e use uma única linha, sem operadores de shell.", "Check quotation marks and use a single line without shell operators."))
        var result: [String] = [], word = ""
        var quote: Character?, escaped = false, started = false
        for char in trim(input) {
            guard !char.isNewline, char != "\0" else { throw invalid }
            if escaped { word.append(char); escaped = false; started = true }
            else if char == "\\" && quote != "'" { escaped = true }
            else if char == quote { quote = nil }
            else if quote != nil { word.append(char) }
            else if char == "'" || char == "\"" { quote = char; started = true }
            else if char.isWhitespace {
                if started { result.append(word) }
                word = ""
                started = false
            } else {
                guard !"|;&><`$".contains(char) else { throw invalid }
                word.append(char)
                started = true
            }
        }
        guard !escaped, quote == nil else { throw invalid }
        if started || !word.isEmpty { result.append(word) }
        return result
    }

    static func discover(_ data: Data) -> [ServerDefinition] {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? Object else { return [] }
        if let servers = (root["mcpServers"] ?? root["servers"]) as? Object {
            return servers.compactMap { key, value in
                guard var config = value as? Object else { return nil }
                if config["type"] == nil { config["type"] = config["url"] == nil ? "stdio" : "http" }
                let name = slug(key)
                guard (try? validateName(name, kind: .mcps)) != nil else { return nil }
                return try? ServerDefinition(name: name, config: config)
            }
        }
        // MCP registry manifests can require interactive arguments or custom headers.
        // Offer only configurations that can be represented without dropping requirements.
        guard let raw = root["name"] as? String, let last = raw.split(separator: "/").last else { return [] }
        let name = slug(String(last))
        guard (try? validateName(name, kind: .mcps)) != nil else { return [] }
        for remote in root["remotes"] as? [Object] ?? [] {
            if remote["type"] as? String == "streamable-http", remote["headers"] == nil,
               let url = remote["url"] as? String, url.hasPrefix("https://"), !url.contains("{"),
               let server = try? ServerDefinition(input: url, identifier: name) { return [server] }
        }
        for package in root["packages"] as? [Object] ?? [] {
            guard (package["transport"] as? Object)?["type"] as? String == "stdio",
                  package["packageArguments"] == nil, package["runtimeArguments"] == nil,
                  package["environmentVariables"] == nil, package["runtimeHint"] == nil,
                  let id = package["identifier"] as? String, matches(id, "^(@[a-zA-Z0-9_.-]+/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$"),
                  let registry = package["registryType"] as? String, ["npm", "pypi"].contains(registry) else { continue }
            let version = package["version"] as? String
            if let version, !matches(version, "^[a-zA-Z0-9_.+-]+$") { continue }
            let npm = registry == "npm"
            let spec = id + (version.map { (npm ? "@" : "==") + $0 } ?? "")
            if let server = try? ServerDefinition(name: name, config: [
                "type": "stdio", "command": npm ? "npx" : "uvx", "args": npm ? ["-y", spec] : [spec]
            ]) { return [server] }
        }
        return []
    }
}
