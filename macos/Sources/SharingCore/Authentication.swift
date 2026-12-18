import Foundation

public enum AuthenticationStatus: Equatable {
    case pending, signedOut, oauth, connected, unknown, unavailable, failed, unreachable

    public var label: String {
        switch self {
        case .pending: "Aplique em Agentes"
        case .signedOut: "Login necessário"
        case .oauth: "OAuth configurado"
        case .connected: "Conectado"
        case .unknown: "OAuth não informado"
        case .unavailable: "CLI não encontrada"
        case .failed: "Não foi possível verificar"
        case .unreachable: "Falha ao conectar"
        }
    }

    public var isAuthenticated: Bool { self == .oauth || self == .connected }
    public var canLogin: Bool { self != .pending && self != .unavailable && self != .failed }
}

extension Item {
    public var oauthEndpoint: String? {
        guard kind == .mcps, let config = try? serverConfig(body), config["tokenEnv"] == nil else { return nil }
        return config["url"] as? String
    }
}

// Direct connections use the agent’s own OAuth flow. Never return CLI output (which may contain secrets) to the UI.
public struct AgentAuthentication {
    public let agent: Agent
    private let executable: URL?
    private let directory: URL
    private let path: String

    public init(agent: Agent, library: Library) {
        self.agent = agent
        directory = library.user
        let directories = [library.user.path + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin",
                           library.user.path + "/.volta/bin", "/Applications/Codex.app/Contents/Resources"]
            + (ProcessInfo.processInfo.environment["PATH"] ?? "").split(separator: ":").map(String.init).filter { $0.hasPrefix("/") }
        path = directories.joined(separator: ":")
        executable = directories.map { URL(fileURLWithPath: $0).appendingPathComponent(agent.id) }
            .first { fm.isExecutableFile(atPath: $0.path) }
    }

    private func run(_ arguments: [String], timeout: Double, in folder: URL? = nil) throws -> Data {
        guard let executable else { throw Failure("Instale a CLI do " + agent.title + ".") }
        let task = Process()
        task.executableURL = executable
        task.currentDirectoryURL = folder ?? directory
        task.arguments = ["mcp"] + arguments
        var environment = ProcessInfo.processInfo.environment
        environment["PATH"] = path
        environment["NO_COLOR"] = "1"
        task.environment = environment
        task.standardInput = FileHandle.nullDevice
        let pipe = Pipe()
        let login = arguments.first == "login"
        task.standardError = login ? pipe.fileHandleForWriting : FileHandle.nullDevice
        task.standardOutput = pipe
        try task.run()
        let stop = DispatchWorkItem { if task.isRunning { task.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: stop)
        defer { stop.cancel() }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else {
            if login {
                let output = String(decoding: data, as: UTF8.self).lowercased()
                if output.contains("unknown command") || output.contains("unrecognized subcommand") {
                    throw Failure("Atualize a CLI do " + agent.title + " para usar mcp login ou ative o gateway em Agentes.")
                }
                if output.contains("access_denied") || output.contains("cancelled") {
                    throw Failure("Autorização cancelada ou recusada no " + agent.title + ".")
                }
                if task.terminationReason == .uncaughtSignal || output.contains("timed out") {
                    throw Failure("Login interrompido. Tente novamente e conclua a autorização em até três minutos.")
                }
                throw Failure("Falha no login direto. Para ver o diagnóstico local, execute " + agent.id
                              + " mcp login " + (arguments.last ?? "") + " no Terminal.")
            }
            throw Failure("Não foi possível consultar a CLI do " + agent.title + ".")
        }
        return data
    }

    static func codexStatus(_ data: Data, item: Item) -> AuthenticationStatus {
        guard let servers = try? JSONSerialization.jsonObject(with: data) as? [Object] else { return .failed }
        guard let server = servers.first(where: { $0["name"] as? String == item.name }),
              server["enabled"] as? Bool != false, let transport = server["transport"] as? Object,
              let url = transport["url"] as? String, url == item.oauthEndpoint else { return .pending }
        switch server["auth_status"] as? String {
        case "not_logged_in": return .signedOut
        case "o_auth", "oauth": return .oauth
        default: return .unknown
        }
    }

    static func claudeStatus(_ data: Data, item: Item) -> AuthenticationStatus {
        let lines = String(decoding: data, as: UTF8.self).components(separatedBy: .newlines).map(trim)
        guard let url = item.oauthEndpoint, lines.contains("URL: " + url) else { return .pending }
        guard let status = lines.first(where: { $0.hasPrefix("Status:") })?.lowercased() else { return .unknown }
        if status.contains("needs authentication") || status.contains("needs auth") { return .signedOut }
        if status.hasSuffix(" connected") { return .connected }
        return .unknown
    }

    public func statuses(_ servers: [Item]) -> [String: AuthenticationStatus] {
        guard !servers.isEmpty else { return [:] }
        let list = agent == .codex ? try? run(["list", "--json"], timeout: 20) : nil
        var results: [String: AuthenticationStatus] = [:]
        for item in servers where item.oauthEndpoint != nil {
            if executable == nil { results[item.name] = .unavailable }
            else if agent == .codex { results[item.name] = list.map { Self.codexStatus($0, item: item) } ?? .failed }
            else if let data = try? run(["get", item.name], timeout: 20) {
                results[item.name] = Self.claudeStatus(data, item: item)
            } else { results[item.name] = .pending }
        }
        return results
    }

    // Any server in the agent's own file, matched by name in the folder where it applies.
    static func claudeLoginStatus(_ data: Data) -> AuthenticationStatus {
        let lines = String(decoding: data, as: UTF8.self).components(separatedBy: .newlines).map(trim)
        guard let status = lines.first(where: { $0.hasPrefix("Status:") })?.lowercased() else { return .unknown }
        if status.contains("needs auth") { return .signedOut }
        if status.contains("failed") { return .unreachable }
        if status.hasSuffix(" connected") { return .connected }
        return .unknown
    }

    static func codexLoginStatus(_ data: Data, name: String) -> AuthenticationStatus {
        guard let servers = try? JSONSerialization.jsonObject(with: data) as? [Object] else { return .failed }
        switch servers.first(where: { $0["name"] as? String == name })?["auth_status"] as? String {
        case "not_logged_in": return .signedOut
        case "o_auth", "oauth": return .oauth
        case "bearer_token": return .connected
        default: return .unknown
        }
    }

    public func statuses(_ servers: [InstalledServer]) -> [String: AuthenticationStatus] {
        let remote = servers.filter { $0.agent == agent && $0.remote && !$0.managed }
        guard !remote.isEmpty else { return [:] }
        guard executable != nil else { return Dictionary(uniqueKeysWithValues: remote.map { ($0.id, .unavailable) }) }
        let list = agent == .codex ? try? run(["list", "--json"], timeout: 20) : nil
        var results: [String: AuthenticationStatus] = [:]
        for server in remote {
            if agent == .codex {
                results[server.id] = list.map { Self.codexLoginStatus($0, name: server.name) } ?? .failed
                continue
            }
            var folder: URL?
            if let project = server.project, (try? fileType(URL(fileURLWithPath: project))) == .typeDirectory {
                folder = URL(fileURLWithPath: project)
            }
            results[server.id] = (try? run(["get", server.name], timeout: 20, in: folder)).map(Self.claudeLoginStatus) ?? .failed
        }
        return results
    }

    public func login(_ item: Item) throws {
        guard statuses([item])[item.name]?.canLogin == true else {
            throw Failure("Confira a conexão e o endereço do servidor em Agentes.")
        }
        _ = try run(["login", item.name], timeout: 180)
    }
}
