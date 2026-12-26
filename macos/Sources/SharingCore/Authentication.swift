import Foundation

public enum AuthenticationStatus: Equatable, Sendable {
    case pending, signedOut, oauth, token, connected, unknown, unavailable, failed, unreachable

    public var label: String {
        switch self {
        case .pending: tr("Aplique em Agentes", "Apply under Agents")
        case .signedOut: tr("Login necessário", "Sign-in required")
        case .oauth: tr("OAuth configurado", "OAuth configured")
        case .token: tr("Token configurado", "Token configured")
        case .connected: tr("Conectado", "Connected")
        case .unknown: tr("OAuth não informado", "OAuth not specified")
        case .unavailable: tr("CLI não encontrada", "CLI not found")
        case .failed: tr("Não foi possível verificar", "Couldn’t verify")
        case .unreachable: tr("Falha ao conectar", "Connection failed")
        }
    }

    public var isAuthenticated: Bool { self == .oauth || self == .token || self == .connected }
    public var canLogin: Bool { self != .pending && self != .unavailable && self != .failed }
}

extension Item {
    public var startsProcess: Bool {
        kind == .mcps && (try? serverConfig(body)["type"] as? String) == "stdio"
    }

    public var oauthEndpoint: String? {
        guard kind == .mcps, let config = try? serverConfig(body), config["tokenEnv"] == nil else { return nil }
        return config["url"] as? String
    }
}

// Direct connections use the agent’s own OAuth flow. Never return CLI output (which may contain secrets) to the UI.
public struct AgentAuthentication: Sendable {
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
        guard let executable else { throw Failure(tr("Instale a CLI do ", "Install the CLI for ") + agent.title + ".") }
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
                    throw Failure(tr("Atualize a CLI do ", "Update the CLI for ") + agent.title + tr(" para usar mcp login ou ative o gateway em Agentes.", " to use mcp login or enable the gateway under Agents."))
                }
                if output.contains("access_denied") || output.contains("cancelled") {
                    throw Failure(tr("Autorização cancelada ou recusada no ", "Authorization canceled or denied by ") + agent.title + ".")
                }
                if task.terminationReason == .uncaughtSignal || output.contains("timed out") {
                    throw Failure(tr("Login interrompido. Tente novamente e conclua a autorização em até três minutos.", "Sign-in interrupted. Try again and finish authorization within three minutes."))
                }
                throw Failure(tr("Falha no login direto. Para ver o diagnóstico local, execute ", "Direct sign-in failed. For local diagnostics, run ") + agent.id
                              + " mcp login " + (arguments.last ?? "") + tr(" no Terminal.", " in Terminal."))
            }
            throw Failure(tr("Não foi possível consultar a CLI do ", "Couldn’t query the CLI for ") + agent.title + ".")
        }
        return data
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
        case "bearer_token": return .token
        default: return .unknown
        }
    }

    public func statuses(_ servers: [InstalledServer]) -> [String: AuthenticationStatus] {
        let remote = servers.filter { $0.agent == agent && $0.remote && $0.enabled }
        guard !remote.isEmpty else { return [:] }
        guard executable != nil else { return Dictionary(uniqueKeysWithValues: remote.map { ($0.id, .unavailable) }) }
        let list = agent == .codex ? try? run(["list", "--json"], timeout: 12) : nil
        var results: [String: AuthenticationStatus] = [:]
        for server in remote {
            if agent == .codex {
                results[server.id] = list.map { Self.codexLoginStatus($0, name: server.name) } ?? .failed
                continue
            }
            var folder: URL?
            if let project = server.project {
                let path = URL(fileURLWithPath: project)
                guard (try? fileType(path)) == .typeDirectory else { results[server.id] = .unknown; continue }
                folder = path
            }
            guard !server.name.hasPrefix("-") else { results[server.id] = .unknown; continue }
            results[server.id] = (try? run(["get", server.name], timeout: 12, in: folder)).map(Self.claudeLoginStatus) ?? .failed
        }
        return results
    }
}
