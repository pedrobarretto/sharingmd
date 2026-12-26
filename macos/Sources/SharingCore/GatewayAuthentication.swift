import Foundation

public struct LoginRoutes: Sendable {
    /// The live launcher and the agent's last applied configuration still match.
    public fileprivate(set) var configured: Set<Agent> = []
    public var shared: [String: [Agent]] = [:]
    public var direct: [Agent: [Item]] = [:]
    public var manual: [String: GatewayAuthentication] = [:]
    public var clients: [String: GatewayAuthentication] = [:]
    public init() {}
}

extension Library {
    public func suggestedGatewayPath(_ agent: Agent) -> String {
        let saved = UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id)
        let paths = [user.path + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"]
        return saved ?? ManagedGateway.bundled?.path ?? paths.map { $0 + "/sharingmd" }.first { fm.isExecutableFile(atPath: $0) } ?? ""
    }

    private func liveServers(_ agent: Agent) throws -> Object {
        let custom = ProcessInfo.processInfo.environment[agent == .claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"]
        let base = custom.map { URL(fileURLWithPath: $0) } ?? user
        if agent == .claude {
            guard let raw = try readFile(base.appendingPathComponent(".claude.json")) else { return [:] }
            return (try JSONSerialization.jsonObject(with: raw) as? Object)?["mcpServers"] as? Object ?? [:]
        }
        let path = base.appendingPathComponent(custom == nil ? ".codex/config.toml" : "config.toml")
        return try codexServers(String(decoding: readFile(path) ?? Data(), as: UTF8.self))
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
                let live = try liveServers(agent)
                let route = live["sharingmd"] as? Object
                let args = route?["args"] as? [String] ?? []
                let approved: Object?
                if agent == .claude {
                    approved = (state["servers"] as? Object)?["sharingmd"] as? Object
                } else {
                    approved = try codexServers(state["toml"] as? String ?? "")["sharingmd"] as? Object
                }
                let gateway = servers != nil
                let command = route?["command"] as? String
                let matches = Array(args.suffix(4)) == [gateway ? "gateway" : "--agent", agent.id, "--home", home.path]
                    && route?["enabled"] as? Bool != false && route?["disabled"] as? Bool != true
                    && (route as NSDictionary?)?.isEqual(to: approved ?? [:]) == true && policy.gateway == gateway
                let active = matches && gateway && command != nil && command == paths[agent]
                if matches, let command, command.hasPrefix("/") {
                    if active, let expected = state["gatewayCLIDigest"] as? String,
                       (try? gatewayDigest(command)) == expected {
                        routes.configured.insert(agent)
                    } else if !gateway, fm.isExecutableFile(atPath: command) {
                        routes.configured.insert(agent)
                    }
                }
                for item in items where item.kind == .mcps && !policy.disabledServers.contains(item.name) {
                    if let url = item.oauthEndpoint, let direct = live[item.name] as? Object, direct["enabled"] as? Bool != false,
                       direct["disabled"] as? Bool != true, direct["url"] as? String == url {
                        routes.direct[agent, default: []].append(item)
                    }
                    guard active, let snapshot = servers?[item.name],
                          (snapshot as NSDictionary).isEqual(to: try serverConfig(item.body)) else { continue }
                    routes.shared[item.name, default: []].append(agent)
                    if routes.clients[item.name] == nil, routes.manual[item.name] == nil, let path = paths[agent],
                       let checksum = state["gatewayCLIDigest"] as? String {
                        let credential = home.appendingPathComponent("oauth/" + item.name + ".json")
                        let changed = try? fm.attributesOfItem(atPath: credential.path)[.modificationDate] as? Date
                        let launcher = try? fm.attributesOfItem(atPath: path)[.modificationDate] as? Date
                        let client = GatewayAuthentication(library: self, agent: agent, path: path, checksum: checksum,
                                                           credentialDate: changed, launcherDate: launcher)
                        if item.oauthEndpoint == nil { routes.manual[item.name] = client }
                        else { routes.clients[item.name] = client }
                    }
                    // Only changes affecting this server invalidate a recent check.
                    let blocked = Set(policy.denied[item.name] ?? [])
                    routes.clients[item.name]?.blocked[agent] = blocked
                    routes.manual[item.name]?.blocked[agent] = blocked
                }
            }
            return routes
        }
    }
}

extension Library {
    // Network and CLI checks run outside the library lock. The CLI revalidates
    // both the approval and the live agent file under lock before replacing it.
    public func reconcileLogins(renewOnly: Bool = false) throws -> [String] {
        let paths = Dictionary(uniqueKeysWithValues: Agent.allCases.compactMap { agent in
            UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id).map { (agent, $0) }
        })
        let servers = try items([.mcps])
        let routes = try loginRoutes(servers, paths: paths)
        var merged: [String] = []
        for item in servers {
            guard let agents = routes.shared[item.name], let client = routes.clients[item.name] else { continue }
            if renewOnly {
                let key = home.appendingPathComponent("oauth/" + item.name + ".key")
                if try fileType(key) == .typeRegular { _ = try client.renewShared(item) }
            } else if agents.contains(where: { routes.direct[$0]?.contains(where: { $0.name == item.name }) == true }),
                      try client.reconcile(item) == .merged {
                merged.append(item.name)
            }
        }
        return merged
    }
}

public enum GatewayLoginStatus: String, Sendable {
    case disconnected, connected, expired, inactive, verified, unverified, merged
    case empty
    case sharing, paired, waiting, unavailable, stopped = "private"

    public var label: String {
        switch self {
        case .empty: tr("O servidor respondeu sem ferramentas liberadas.", "The server responded with no allowed tools.")
        case .sharing: tr("Login salvo · compartilhamento criptografado ativo", "Signed in · encrypted sharing on")
        case .paired: tr("Login pareado · renovação no dispositivo de origem", "Paired · renew on the original device")
        case .waiting: tr("Login expirado · sincronize o dispositivo de origem e depois este Mac", "Sign-in expired · sync the original device, then this Mac")
        case .unavailable: tr("Login pareado indisponível · confira o compartilhamento e sincronize", "Paired sign-in unavailable · check sharing and sync")
        case .stopped: tr("Compartilhamento desativado", "Sharing off")
        case .connected: tr("Login salvo · conexão ainda não verificada", "Signed in · connection not verified yet")
        case .verified: tr("Conexão verificada · ferramentas disponíveis", "Connection verified · tools available")
        case .unverified: tr("Login salvo · não foi possível listar ferramentas", "Signed in · couldn’t list tools")
        case .merged: tr("Conexão verificada · duplicata removida. Reinicie o agente.", "Connection verified · duplicate removed. Restart the agent.")
        case .disconnected: tr("Sem login compartilhado", "No shared sign-in")
        case .expired: tr("Expirado · renovação automática no próximo uso, se disponível", "Expired · automatic renewal on next use if available")
        case .inactive: tr("Configuração alterada · entre novamente", "Settings changed · sign in again")
        }
    }
}

public struct GatewayReport: Sendable {
    public let local: GatewayLoginStatus
    public let status: GatewayLoginStatus
    public let toolCount: Int?
    public let allowed: [Agent: Int]
}

public struct GatewayAuthentication: Sendable, Equatable {
    let library: Library
    public let agent: Agent
    let path: String
    let checksum: String
    var credentialDate: Date? = nil
    var launcherDate: Date? = nil
    var blocked: [Agent: Set<String>] = [:]

    /// Requires an explicit user action. This can start an approved stdio command.
    public func probe(_ item: Item) throws -> GatewayReport {
        let result = try response(item, action: "probe", argument: nil)
        return GatewayReport(local: .disconnected, status: result.status, toolCount: result.count,
                             allowed: result.count.map { [agent: $0] } ?? [:])
    }

    public func check(_ item: Item) throws -> GatewayReport {
        let result = try response(item, action: "verify", argument: item.oauthEndpoint)
        let local: GatewayLoginStatus
        if let saved = result.saved {
            local = saved
        } else if result.status == .verified || result.status == .unverified {
            // External CLIs prior to the combined report only return the verification result.
            local = try status(item)
        } else { local = result.status }
        return GatewayReport(local: local, status: result.status, toolCount: result.count, allowed: result.allowed)
    }

    public func status(_ item: Item) throws -> GatewayLoginStatus {
        try run(item, action: "status")
    }

    public func verify(_ item: Item) throws -> GatewayLoginStatus {
        try run(item, action: "verify", argument: item.oauthEndpoint)
    }

    public func reconcile(_ item: Item, confirmed: Agent? = nil) throws -> GatewayLoginStatus {
        try run(item, action: confirmed.map { "confirm-" + $0.id } ?? "reconcile", argument: item.oauthEndpoint)
    }

    func renewShared(_ item: Item) throws -> GatewayLoginStatus {
        try run(item, action: "renew-shared", argument: item.oauthEndpoint)
    }

    public func share(_ item: Item) throws -> URL {
        guard try run(item, action: "share", argument: item.oauthEndpoint) == .sharing else {
            throw Failure(tr("Não foi possível iniciar o compartilhamento.", "Couldn’t start sharing."))
        }
        return library.home.appendingPathComponent("oauth/" + item.name + ".key")
    }

    public func pair(_ item: Item, key: URL) throws {
        _ = try run(item, action: "pair", argument: key.path)
    }

    public func unshare(_ item: Item) throws {
        _ = try run(item, action: "unshare")
    }

    public func login(_ item: Item, open: @escaping (URL) -> Bool) throws -> GatewayLoginStatus {
        try run(item, action: "login-app", argument: item.oauthEndpoint, open: open)
    }

    private func run(_ item: Item, action: String, argument: String? = nil, open: ((URL) -> Bool)? = nil) throws -> GatewayLoginStatus {
        try response(item, action: action, argument: argument, open: open).status
    }

    private func response(_ item: Item, action: String, argument: String?, open: ((URL) -> Bool)? = nil) throws
        -> (status: GatewayLoginStatus, saved: GatewayLoginStatus?, count: Int?, allowed: [Agent: Int]) {
        let probing = action == "probe"
        guard item.kind == .mcps, probing || item.oauthEndpoint != nil, (try? library.gatewayDigest(path)) == checksum else {
            throw Failure(tr("A CLI mudou ou está ausente. Revise e aplique o acesso em Agentes.", "The CLI is missing or has changed. Review and apply access under Agents."))
        }
        let task = Process(), pipe = Pipe()
        task.executableURL = URL(fileURLWithPath: path)
        task.currentDirectoryURL = library.user
        let args = [action, item.name] + (argument.map { [$0] } ?? [])
        task.arguments = (probing ? ["probe", agent.id, item.name, item.version] : ["oauth"] + args) + ["--home", library.home.path]
        var env = ProcessInfo.processInfo.environment
        let bin = URL(fileURLWithPath: path).deletingLastPathComponent().path
        env["PATH"] = [bin, library.user.path + "/.local/bin", "/Applications/Codex.app/Contents/Resources", "/opt/homebrew/bin", "/usr/local/bin", env["PATH"] ?? "/usr/bin:/bin"].joined(separator: ":")
        task.environment = env
        task.standardInput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        task.standardOutput = pipe
        try task.run()
        let stop = DispatchWorkItem { if task.isRunning { task.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + (open != nil ? 270 : probing ? 15 : 45), execute: stop)
        defer { stop.cancel(); if task.isRunning { task.terminate() } }
        let managed = path == ManagedGateway.bundled?.path
        let invalid = Failure(managed
            ? tr("Confira a instalação da CLI e do Node.js em Agentes → Acesso.", "Check the CLI and Node.js installation under Agents → Access.")
            : tr("Em Agentes → Acesso, escolha Usar CLI do app ou atualize a CLI externa e o Node.js.", "Under Agents → Access, choose Use bundled CLI or update your external CLI and Node.js."))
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
                      open(url) else { throw Failure(tr("Não foi possível abrir a autorização no navegador.", "Couldn’t open authorization in the browser.")) }
                opened = true
                data.removeSubrange(...newline)
            }
        }
        task.waitUntilExit()
        if task.terminationStatus != 0 && ["share", "pair", "unshare"].contains(action) {
            throw Failure(tr("Confira a sincronização, a chave privada e o login existente. Contas já configuradas ficam separadas.", "Check sync, your private key, and the existing sign-in. Configured accounts stay separate."))
        }
        guard let result = try? JSONDecoder().decode([String: String].self, from: data) else { throw invalid }
        if let code = result["error"] {
            switch code {
            case "environment": throw Failure(tr("Falta uma variável de ambiente. Confira as variáveis deste servidor no processo do app.", "A required environment variable is missing. Check this server’s variables in the app environment."))
            case "discovery": throw Failure(tr("Sem resposta à consulta de ferramentas. Confira a instalação ou o endereço e tente novamente.", "Couldn’t retrieve the tool list. Check the installation or address and try again."))
            case "approval": throw Failure(tr("O acesso mudou. Revise e aplique o servidor em Agentes.", "Access changed. Review and apply the server under Agents."))
            case "issuer": throw Failure(tr("Emissor diferente. Confira a origem e use sharingmd oauth login ID ORIGEM no Terminal.", "Issuer mismatch. Check the origin and run sharingmd oauth login ID ORIGIN in Terminal."))
            case "timeout": throw Failure(tr("Tempo esgotado. Tente novamente e autorize em até três minutos.", "Timed out. Try again and authorize within three minutes."))
            case "token": throw Failure(tr("O servidor retornou uma credencial incompatível. Confira o provedor OAuth.", "The server returned an incompatible credential. Check the OAuth provider."))
            case "exchange": throw Failure(tr("Falha ao trocar o código de autorização. Inicie outro login em ", "Couldn’t exchange the authorization code. Start a new sign-in for ") + item.name + ".")
            case "storage": throw Failure(tr("Não foi possível salvar o login. Confira o acesso do agente e as permissões da pasta local.", "Couldn’t save the sign-in. Check agent access and local folder permissions."))
            case "denied": throw Failure(tr("Autorização recusada ou retorno inválido. Confira o consentimento.", "Authorization denied or invalid callback. Check consent."))
            default: throw Failure(tr("Não foi possível concluir o login em ", "Couldn’t sign in to ") + item.name + tr(". Confira a conexão e a configuração OAuth do servidor.", ". Check the connection and server OAuth settings."))
            }
        }
        guard task.terminationStatus == 0, result["id"] == item.name else { throw invalid }
        guard let status = GatewayLoginStatus(rawValue: result["status"] ?? ""), open == nil || opened else { throw invalid }
        let allowed = blocked.keys.reduce(into: [Agent: Int]()) { counts, agent in
            counts[agent] = result[agent.id].flatMap(Int.init)
        }
        return (status, result["saved"].flatMap(GatewayLoginStatus.init(rawValue:)), result["tools"].flatMap(Int.init), allowed)
    }
}
