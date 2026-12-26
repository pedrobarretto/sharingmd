import Foundation

public struct AgentAccess: Codable, Equatable, Sendable {
    public var gateway = false
    public var disabledSkills: [String] = []
    public var disabledServers: [String] = []
    public var denied: [String: [String]] = [:]
    public var cacheSeconds = 0

    public init() {}

    public static func validTool(_ name: String) -> Bool {
        matches(name, "^[A-Za-z0-9_.-]{1,128}$")
    }

    func validate() throws {
        for name in disabledSkills + Array(denied.keys) { try validateName(name, kind: .memories) }
        for name in disabledServers { try validateName(name, kind: .mcps) }
        guard [0, 60, 300].contains(cacheSeconds), denied.values.allSatisfy({ $0.allSatisfy(Self.validTool) }) else {
            throw Failure(tr("Confira os nomes das ferramentas e a duração do cache.", "Check tool names and cache duration."))
        }
    }
}

public struct AccessDraft: Sendable {
    public let agent: Agent
    public var settings: AgentAccess
    let original: AgentAccess
}

extension Library {
    var accessFile: URL { home.appendingPathComponent("access.json") }

    func profiles(_ bytes: Data?) throws -> [String: AgentAccess] {
        guard let bytes else { return [:] }
        do {
            let saved = try JSONDecoder().decode([String: AgentAccess].self, from: bytes)
            // Reject unknown keys just like the CLI. Never drop a policy we don't understand.
            let fields: Set<String> = ["gateway", "disabledSkills", "disabledServers", "denied", "cacheSeconds"]
            guard let raw = try JSONSerialization.jsonObject(with: bytes) as? [String: Object],
                  saved.keys.allSatisfy({ Agent(rawValue: $0) != nil }),
                  raw.values.allSatisfy({ Set($0.keys) == fields }) else { throw Failure(tr("Formato inválido.", "Invalid format.")) }
            for profile in saved.values { try profile.validate() }
            return saved
        } catch { throw Failure(tr("Preferências inválidas. Confira o arquivo access.json.", "Invalid preferences. Check access.json.")) }
    }

    public func access(_ agent: Agent, suggestGateway: Bool = false) throws -> AccessDraft {
        try locked {
            let profile = try profiles(readFile(accessFile))[agent.id]
            let saved = profile ?? AgentAccess()
            var settings = saved
            if suggestGateway && profile == nil && !connected(agent) { settings.gateway = true }
            return AccessDraft(agent: agent, settings: settings, original: saved)
        }
    }

    // npm installs a symlink to cli.js. Check both the chosen path and its target.
    func gatewayDigest(_ path: String) throws -> String {
        let invalid = Failure(tr("Escolha o executável sharingmd instalado fora da biblioteca local.", "Select the sharingmd executable installed outside the local library."))
        guard path.hasPrefix("/"), !path.split(separator: "/").contains(".."),
              !path.contains(where: { $0.isNewline || $0 == "\0" }) else { throw invalid }
        let url = URL(fileURLWithPath: path)
        let target = url.resolvingSymlinksInPath()
        let folder = root.resolvingSymlinksInPath().path.lowercased() + "/"
        let parent = url.deletingLastPathComponent().resolvingSymlinksInPath().path.lowercased() + "/"
        guard url.lastPathComponent == "sharingmd",
              !url.standardizedFileURL.path.lowercased().hasPrefix(root.standardizedFileURL.path.lowercased() + "/"),
              !parent.hasPrefix(folder), !target.path.lowercased().hasPrefix(folder),
              fm.isExecutableFile(atPath: path),
              let data = try readFile(target) else { throw invalid }
        return digest(data)
    }
}

/// What SharingMD last applied locally. This does not establish that a client is running.
public struct AgentRecord: Identifiable, Sendable {
    public let agent: Agent
    public let gateway: Bool
    public let skills: [String: String]
    public let disabledSkills: Set<String>
    public let servers: Set<String>
    public var id: Agent { agent }
}

extension Library {
    public func agentRecords() throws -> [AgentRecord] {
        try locked {
            let settings = try profiles(readFile(accessFile))
            return try Agent.allCases.compactMap { agent in
                guard let data = try readFile(home.appendingPathComponent(agent.id + ".json")) else { return nil }
                guard let manifest = try JSONSerialization.jsonObject(with: data) as? Object else {
                    throw Failure(tr("Confira o manifesto de ", "Check the manifest for ") + agent.title)
                }
                let gateway = manifest["gatewayServers"] != nil
                let managed = manifest["managed"] as? [String] ?? []
                let approved = manifest["gatewayServers"] as? Object ?? [:]
                return AgentRecord(agent: agent, gateway: gateway,
                                   skills: manifest[gateway ? "gatewaySkills" : "skills"] as? [String: String] ?? [:],
                                   disabledSkills: Set(settings[agent.id]?.disabledSkills ?? []),
                                   servers: gateway ? Set(approved.keys) : Set(managed).subtracting(["sharingmd"]))
            }
        }
    }
}
