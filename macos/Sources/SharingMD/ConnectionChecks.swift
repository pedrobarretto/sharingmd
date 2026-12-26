import Foundation
import Observation
import SharingCore

struct GatewayCheck: Sendable {
    let version: String
    let client: GatewayAuthentication
    let report: GatewayReport?
    let issue: String?
    let date: Date
    let duration: Duration

    var verified: Bool { report?.status == .verified || report?.status == .merged }

    var title: String {
        if let issue { return issue }
        guard let report else { return tr("Sem resposta", "No response") }
        if verified, let count = report.toolCount {
            let tools = count == 1 ? tr("1 ferramenta", "1 tool") : tr("\(count) ferramentas", "\(count) tools")
            return tr("Conexão verificada · ", "Connection verified · ") + tools
        }
        return report.status.label
    }
}

struct DirectCheck: Sendable {
    let server: InstalledServer
    let status: AuthenticationStatus
    let date: Date
}

struct GitCheck: Sendable {
    let target: String
    let result: RemoteBranch?
    let issue: String?
    let date: Date
    let duration: Duration

    var label: String {
        switch result {
        case .main: tr("Leitura confirmada", "Read access verified")
        case .empty: tr("Repositório vazio", "Empty repository")
        case .noMain: tr("Branch main ausente", "Missing main branch")
        case nil: tr("Sem acesso", "Can’t reach repository")
        }
    }
}

extension Duration {
    var latency: String {
        let seconds = Double(components.seconds) + Double(components.attoseconds) / 1e18
        if seconds < 1 { return "\(max(1, Int((seconds * 1000).rounded()))) ms" }
        return seconds.formatted(.number.precision(.fractionLength(1)).locale(AppLanguage.preferred.locale)) + " s"
    }
}

// Results live only in this window. An edited MCP, agent approval, launcher or sign-in
// invalidates a gateway result even if its five-minute freshness window hasn't expired.
@MainActor @Observable final class ConnectionChecks {
    private struct Probe {
        let id: UUID
        let version: String
        let client: GatewayAuthentication
        let task: Task<GatewayCheck, Never>
    }
    private var active: [String: Probe] = [:]
    private var results: [String: GatewayCheck] = [:]
    private(set) var checkingDirect = Set<String>()
    private var directResults: [String: DirectCheck] = [:]
    private(set) var git: GitCheck?
    private(set) var testingRemote = false
    private(set) var checkingAll = false

    static var paths: [Agent: String] {
        Dictionary(uniqueKeysWithValues: Agent.allCases.compactMap { agent in
            UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id).map { (agent, $0) }
        })
    }

    func checking(_ item: Item) -> Bool { active[item.id]?.version == item.version }

    func previous(_ item: Item, client: GatewayAuthentication?) -> GatewayCheck? {
        guard let recent = results[item.id], recent.version == item.version, recent.client == client else { return nil }
        return recent
    }

    func previous(_ server: InstalledServer) -> DirectCheck? {
        guard let result = directResults[server.id], result.server == server else { return nil }
        return result
    }

    @discardableResult
    func check(_ item: Item, client: GatewayAuthentication, force: Bool = false, probe: Bool = false) async -> GatewayCheck {
        if let pending = active[item.id], pending.version == item.version, pending.client == client {
            return await pending.task.value
        }
        if !force, let recent = previous(item, client: client), recent.date.timeIntervalSinceNow > (recent.verified ? -300 : -30) {
            return recent
        }
        let id = UUID()
        let job = Task.detached(priority: .userInitiated) {
            let start = ContinuousClock.now
            let report: GatewayReport?
            let issue: String?
            do { report = try probe ? client.probe(item) : client.check(item); issue = nil }
            catch { report = nil; issue = error.localizedDescription }
            return GatewayCheck(version: item.version, client: client, report: report, issue: issue,
                                date: Date(), duration: start.duration(to: .now))
        }
        active[item.id] = Probe(id: id, version: item.version, client: client, task: job)
        let result = await job.value
        if active[item.id]?.id == id {
            results[item.id] = result
            active[item.id] = nil
        }
        return result
    }

    func checkGateways(_ items: [Item], routes: LoginRoutes) async {
        guard !checkingAll else { return }
        checkingAll = true
        defer { checkingAll = false }
        var queue = items.compactMap { item in routes.clients[item.name].map { (item, $0) } }.makeIterator()
        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<3 {
                if let (item, client) = queue.next() {
                    group.addTask { await self.check(item, client: client, force: true) }
                }
            }
            for await _ in group {
                guard !Task.isCancelled, let (item, client) = queue.next() else { break }
                group.addTask { await self.check(item, client: client, force: true) }
            }
        }
    }

    // One Codex list call, and at most three concurrent CLI processes in total.
    func checkDirect(_ servers: [InstalledServer], library: Library, force: Bool = false) async {
        let pending = servers.filter { server in
            guard server.enabled, server.remote, !checkingDirect.contains(server.id) else { return false }
            return force || (previous(server)?.date.timeIntervalSinceNow ?? -.infinity) < -120
        }
        guard !pending.isEmpty else { return }
        let ids = Set(pending.map(\.id))
        checkingDirect.formUnion(ids)
        defer { checkingDirect.subtract(ids) }
        let codex = pending.filter { $0.agent == .codex }
        var jobs = ((codex.isEmpty ? [] : [codex]) + pending.filter { $0.agent == .claude }.map { [$0] }).makeIterator()
        await withTaskGroup(of: [DirectCheck].self) { group in
            func next() {
                guard !Task.isCancelled, let batch = jobs.next(), let agent = batch.first?.agent else { return }
                group.addTask {
                    let found = AgentAuthentication(agent: agent, library: library).statuses(batch)
                    return batch.map { DirectCheck(server: $0, status: found[$0.id] ?? .unknown, date: Date()) }
                }
            }
            for _ in 0..<3 { next() }
            for await replies in group {
                for result in replies {
                    directResults[result.server.id] = result
                    checkingDirect.remove(result.server.id)
                }
                next()
            }
        }
    }

    func didSync(_ target: String) {
        if git?.target == target { git = nil }
    }

    func checkGit(_ target: String, library: Library) async {
        guard !testingRemote, !target.isEmpty else { return }
        testingRemote = true
        defer { testingRemote = false }
        git = await Task.detached(priority: .userInitiated) {
            let start = ContinuousClock.now
            let branch: RemoteBranch?
            let issue: String?
            do { branch = try library.checkRemote(target); issue = nil }
            catch { branch = nil; issue = error.localizedDescription }
            return GitCheck(target: target, result: branch, issue: issue, date: Date(), duration: start.duration(to: .now))
        }.value
    }
}
