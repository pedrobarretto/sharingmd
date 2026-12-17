import Foundation

public enum AuthenticationStatus: Equatable {
    case pending, signedOut, oauth, connected, unknown, unavailable, failed

    public var label: String {
        switch self {
        case .pending: tr("Aplique em Agentes", "Apply under Agents")
        case .signedOut: tr("Login necessário", "Sign-in required")
        case .oauth: tr("OAuth configurado", "OAuth configured")
        case .connected: tr("Conectado", "Connected")
        case .unknown: tr("OAuth não informado", "OAuth not specified")
        case .unavailable: tr("CLI não encontrada", "CLI not found")
        case .failed: tr("Não foi possível verificar", "Couldn’t verify")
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

    private func run(_ arguments: [String], timeout: Double) throws -> Data {
        guard let executable else { throw Failure(tr("Instale a CLI do ", "Install the CLI for ") + agent.title + ".") }
        let task = Process()
        task.executableURL = executable
        task.currentDirectoryURL = directory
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

    public func login(_ item: Item) throws {
        guard statuses([item])[item.name]?.canLogin == true else {
            throw Failure(tr("Confira a conexão e o endereço do servidor em Agentes.", "Check the connection and server address under Agents."))
        }
        _ = try run(["login", item.name], timeout: 180)
    }
}
