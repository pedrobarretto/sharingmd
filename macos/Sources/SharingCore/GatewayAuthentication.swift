import Foundation

public struct LoginRoutes {
    public var shared: [String: [Agent]] = [:]
    public var direct: [Agent: [Item]] = [:]
    public var clients: [String: GatewayAuthentication] = [:]
    public init() {}
}

extension Library {
    public func suggestedGatewayPath(_ agent: Agent) -> String {
        let saved = UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id)
        let paths = [user.path + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"]
        return saved ?? ManagedGateway.bundled?.path ?? paths.map { $0 + "/sharingmd" }.first { fm.isExecutableFile(atPath: $0) } ?? ""
    }

    // Only the applied snapshot grants access. Never execute a path from the library.
    public func loginRoutes(_ items: [Item], paths: [Agent: String]) throws -> LoginRoutes {
        try locked {
            var routes = LoginRoutes()
            let policies = try profiles(readFile(accessFile))
            for agent in Agent.allCases {
                guard let data = try readFile(home.appendingPathComponent(agent.id + ".json")),
                      let state = try JSONSerialization.jsonObject(with: data) as? Object else { continue }
                let policy = policies[agent.id] ?? AgentAccess()
                let servers = state["gatewayServers"] as? [String: Object]
                let preserved = state["preserved"] as? [String] ?? []
                for item in items where item.oauthEndpoint != nil && !policy.disabledServers.contains(item.name) {
                    if (!policy.gateway && servers == nil) || preserved.contains(item.name) {
                        routes.direct[agent, default: []].append(item)
                    }
                    guard policy.gateway, let snapshot = servers?[item.name],
                          (snapshot as NSDictionary).isEqual(to: try serverConfig(item.body)) else { continue }
                    routes.shared[item.name, default: []].append(agent)
                    if routes.clients[item.name] == nil, let path = paths[agent],
                       let checksum = state["gatewayCLIDigest"] as? String {
                        routes.clients[item.name] = GatewayAuthentication(library: self, path: path, checksum: checksum)
                    }
                }
            }
            return routes
        }
    }
}

public enum GatewayLoginStatus: String {
    case disconnected, connected, expired, inactive

    public var label: String {
        switch self {
        case .connected: "Login salvo"
        case .disconnected: "Sem login compartilhado"
        case .expired: "Expirado · renovação automática no próximo uso, se disponível"
        case .inactive: "Configuração alterada · entre novamente"
        }
    }
}

public struct GatewayAuthentication {
    let library: Library
    let path: String
    let checksum: String

    public func status(_ item: Item) throws -> GatewayLoginStatus {
        try run(item, open: nil)
    }

    public func login(_ item: Item, open: @escaping (URL) -> Bool) throws -> GatewayLoginStatus {
        try run(item, open: open)
    }

    private func run(_ item: Item, open: ((URL) -> Bool)?) throws -> GatewayLoginStatus {
        guard let endpoint = item.oauthEndpoint, (try? library.gatewayDigest(path)) == checksum else {
            throw Failure("A CLI mudou ou está ausente. Revise e aplique o acesso em Agentes.")
        }
        let task = Process(), pipe = Pipe()
        task.executableURL = URL(fileURLWithPath: path)
        task.currentDirectoryURL = library.user
        let args = open == nil ? ["status", item.name] : ["login-app", item.name, endpoint]
        task.arguments = ["oauth"] + args + ["--home", library.home.path]
        var env = ProcessInfo.processInfo.environment
        let bin = URL(fileURLWithPath: path).deletingLastPathComponent().path
        env["PATH"] = [bin, "/opt/homebrew/bin", "/usr/local/bin", env["PATH"] ?? "/usr/bin:/bin"].joined(separator: ":")
        task.environment = env
        task.standardInput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        task.standardOutput = pipe
        try task.run()
        let stop = DispatchWorkItem { if task.isRunning { task.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + (open == nil ? 15 : 270), execute: stop)
        defer { stop.cancel(); if task.isRunning { task.terminate() } }
        let managed = path == ManagedGateway.bundled?.path
        let invalid = Failure(managed
            ? "Confira a instalação da CLI e do Node.js em Agentes → Acesso."
            : "Em Agentes → Acesso, escolha Usar CLI do app ou atualize a CLI externa e o Node.js.")
        var data = Data()
        var opened = false
        while true {
            let chunk = pipe.fileHandleForReading.availableData
            if chunk.isEmpty { break }
            data.append(chunk)
            guard data.count <= 65536 else { throw invalid }
            if let open, !opened, let newline = data.firstIndex(of: 10),
               let event = try? JSONDecoder().decode([String: String].self, from: data.prefix(upTo: newline)),
               let link = event["authorize"] {
                guard let url = URL(string: link), url.user == nil, url.password == nil, url.host != nil,
                      url.scheme == "https" || (url.scheme == "http" && ["127.0.0.1", "[::1]"].contains(url.host ?? "")),
                      open(url) else { throw Failure("Não foi possível abrir a autorização no navegador.") }
                opened = true
                data.removeSubrange(...newline)
            }
        }
        task.waitUntilExit()
        guard let result = try? JSONDecoder().decode([String: String].self, from: data) else { throw invalid }
        if let code = result["error"] {
            switch code {
            case "approval": throw Failure("O acesso mudou. Revise e aplique o servidor em Agentes.")
            case "issuer": throw Failure("Emissor diferente. Confira a origem e use sharingmd oauth login ID ORIGEM no Terminal.")
            case "timeout": throw Failure("Tempo esgotado. Tente novamente e autorize em até três minutos.")
            case "token": throw Failure("O servidor retornou uma credencial incompatível. Confira o provedor OAuth.")
            case "exchange": throw Failure("Falha ao trocar o código de autorização. Inicie outro login em " + item.name + ".")
            case "storage": throw Failure("Não foi possível salvar o login. Confira o acesso do agente e as permissões da pasta local.")
            case "denied": throw Failure("Autorização recusada ou retorno inválido. Confira o consentimento.")
            default: throw Failure("Não foi possível concluir o login em " + item.name + ". Confira a conexão e a configuração OAuth do servidor.")
            }
        }
        guard task.terminationStatus == 0, result["id"] == item.name,
              let status = GatewayLoginStatus(rawValue: result["status"] ?? ""), open == nil || opened else { throw invalid }
        return status
    }
}
