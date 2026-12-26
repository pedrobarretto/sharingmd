import SharingCore
import SwiftUI

/// One local snapshot, separate from live probes. Loading this page cannot start a server or a sync.
private struct Inventory: Sendable {
    let servers: [InstalledServer]
    let agents: [AgentRecord]
    let devices: [DeviceInventory]
    let routes: LoginRoutes
    let git: SyncDetails?
    let problems: [String]
    let date: Date

    static func read(library: Library, items: [Item], paths: [Agent: String]) throws -> Self {
        let local = library.installedServers()
        var problems = local.problems
        var records: [AgentRecord] = []
        var routes = LoginRoutes(), git: SyncDetails?
        // Share one retry budget across these reads if another operation owns the library.
        let devices = try library.devices()
        do { records = try library.agentRecords() }
        catch let busy as LibraryBusy { throw busy }
        catch { problems.append(error.localizedDescription) }
        do { routes = try library.loginRoutes(items, paths: paths) }
        catch let busy as LibraryBusy { throw busy }
        catch { problems.append(error.localizedDescription) }
        do { git = try library.syncDetails() }
        catch { problems.append(tr("Confira o endereço Git em Sincronização.", "Check your Git address under Sync.")) }
        return Self(servers: local.servers, agents: records, devices: devices, routes: routes,
                    git: git, problems: problems, date: Date())
    }
}

struct StatusView: View {
    let library: Library
    let items: [Item]
    let checks: ConnectionChecks
    let libraryIssue: String?
    let syncIssue: String?
    let revision: Int
    let refreshing: Bool
    let refresh: () -> Void
    let open: (Item) -> Void
    let configure: (Agent) -> Void
    let devices: (String) -> Void
    let sync: () -> Void
    @State private var snapshot: Inventory?
    @State private var readIssue: String?
    @State private var reading = false
    @State private var running = false
    @State private var filter = ""
    @State private var checkOnRefresh = false

    private var checking: Bool { checkOnRefresh || running || checks.checkingAll || checks.testingRemote || !checks.checkingDirect.isEmpty }

    var body: some View {
        VStack(spacing: 18) {
            HStack(spacing: 14) {
                SignalMark(active: checking || reading)
                VStack(alignment: .leading, spacing: 4) {
                    Text(tr("Estado das conexões", "Connection status"))
                        .font(.system(size: 23, weight: .semibold)).tracking(-0.6)
                    if let snapshot {
                        HStack(spacing: 5) {
                            Text(tr("Configurações lidas às", "Settings read at"))
                            Text(snapshot.date, format: .dateTime.hour().minute().second()).monospacedDigit()
                        }.foregroundStyle(Color.muted)
                    }
                }
                Spacer(minLength: 0)
                Button { checkOnRefresh = true; refresh() } label: {
                    HStack(spacing: 8) {
                        if checking { BusyMark() } else { Image(systemName: "arrow.clockwise") }
                        Text(checking ? tr("Verificando…", "Checking…") : tr("Verificar conexões", "Check connections"))
                    }
                }
                .primaryActionStyle().keyboardShortcut("r")
                .disabled(checking || reading || refreshing)
                .help(tr("Consulta o Git, os agentes e as ferramentas dos gateways aprovados. Não executa ferramentas nem sincroniza.",
                         "Check Git, agent settings and tools on approved gateways. No tools run and no sync is started."))
            }
            if let issue = libraryIssue ?? readIssue { Notice(text: issue, retry: refresh) }
            if let snapshot {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        ForEach(Array(Set(snapshot.problems)).sorted(), id: \.self) { issue in
                            Notice(text: issue, tone: .warning)
                        }
                        mac(snapshot)
                        gateways(snapshot)
                        syncStatus(snapshot)
                    }.padding(.horizontal, 2).padding(.bottom, 18)
                }
            } else if libraryIssue == nil && readIssue == nil {
                LoadingRows(label: tr("Lendo as configurações deste Mac…", "Reading settings on this Mac…"), count: 6)
            } else {
                Spacer()
            }
        }
        .task(id: revision) {
            // Re-read the library before probing. The user may have changed a file in an agent.
            guard !refreshing || revision > 0 else { return }
            let requested = checkOnRefresh
            checkOnRefresh = false
            guard libraryIssue == nil else { return }
            reading = true
            readIssue = nil
            defer { reading = false }
            let paths = ConnectionChecks.paths
            do {
                let current = try await library.perform { try Inventory.read(library: $0, items: items, paths: paths) }
                guard !Task.isCancelled else { return }
                snapshot = current
                if requested { await check(current) }
            } catch {
                if !Task.isCancelled { readIssue = error.localizedDescription }
            }
        }
    }

    @ViewBuilder private func mac(_ snapshot: Inventory) -> some View {
        let enabled = snapshot.servers.filter(\.enabled)
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                section(tr("Neste Mac", "This Mac"), count: nil)
                Spacer()
                Button { devices("") } label: {
                    HStack(spacing: 6) {
                        Text(snapshot.servers.count == 1 ? tr("Ver 1 MCP instalado", "View 1 installed MCP") :
                             tr("Ver \(snapshot.servers.count) MCPs instalados", "View \(snapshot.servers.count) installed MCPs"))
                        Image(systemName: "arrow.up.right")
                    }
                }.buttonStyle(ActionStyle(.quiet, compact: true))
            }
            Divider()
            ForEach(Agent.allCases) { agent in
                let agentServers = enabled.filter { $0.agent == agent }
                let applied = snapshot.agents.first { $0.agent == agent }
                let launcher = agentServers.contains { $0.name == "sharingmd" && $0.project == nil }
                let mode = applied?.gateway == true ? "Gateway" : tr("Direto", "Direct")
                let description = applied.map { record in
                    let skills = record.skills.count == 1 ? "1 skill" : "\(record.skills.count) skills"
                    let servers = record.servers.count == 1 ? "1 MCP" : "\(record.servers.count) MCPs"
                    return "\(mode)  ·  \(skills)  ·  \(servers)"
                }
                    ?? (agentServers.count == 1 ? tr("1 MCP habilitado", "1 enabled MCP") : tr("\(agentServers.count) MCPs habilitados", "\(agentServers.count) enabled MCPs"))
                let direct = agentServers.filter(\.remote)
                let replies = direct.compactMap { checks.previous($0)?.status }
                let needsHelp = replies.filter { [.signedOut, .unreachable, .failed, .unavailable].contains($0) }
                HStack(spacing: 12) {
                    ProviderIcon(agent: agent, size: 35)
                    VStack(alignment: .leading, spacing: 4) {
                        name(agent.title, description)
                        if !direct.isEmpty && !replies.isEmpty {
                            let detail = direct.count == 1
                                ? tr("1 conexão direta consultada", "Checked 1 direct connection")
                                : tr("\(replies.count) de \(direct.count) conexões diretas consultadas", "Checked \(replies.count) of \(direct.count) direct connections")
                            Text(needsHelp.isEmpty ? detail : detail + tr(" · \(needsHelp.count) para revisar", " · \(needsHelp.count) to review"))
                                .font(.callout).foregroundStyle(needsHelp.isEmpty ? Color.muted : Color.caution)
                        }
                    }
                    Spacer()
                    if launcher && snapshot.routes.configured.contains(agent) { Badge(tr("Configurado", "Configured"), .neutral, dot: true) }
                    else if applied != nil || launcher { Badge(tr("Revisar configuração", "Review configuration"), .warning) }
                    else { Badge(tr("Sem vínculo", "Not linked")) }
                    Button(tr("Acesso", "Access")) { configure(agent) }.buttonStyle(ActionStyle(.secondary, compact: true))
                }.padding(.vertical, 10)
            }
        }
    }

    private func gateways(_ snapshot: Inventory) -> some View {
        let approved = items.filter { snapshot.routes.clients[$0.name] != nil || snapshot.routes.manual[$0.name] != nil }
        let verified = approved.filter { checks.previous($0, client: snapshot.routes.clients[$0.name] ?? snapshot.routes.manual[$0.name])?.verified == true }
        let matches = items.filter { filter.isEmpty || ($0.name + " " + $0.summary).localizedStandardContains(filter) }
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                section(tr("MCPs da biblioteca", "Library MCPs"), count: items.count)
                Spacer(minLength: 0)
                if !approved.isEmpty {
                    Badge(tr("Verificados no gateway · \(verified.count)/\(approved.count)",
                             "Verified via gateway · \(verified.count)/\(approved.count)"),
                          verified.count == approved.count ? .success : .neutral, dot: true)
                }
            }
            if !snapshot.routes.manual.isEmpty {
                Text(tr("Abra um MCP com teste manual para aprovar a execução do comando ou o uso do token.",
                        "Open a manual test to approve starting a command or using a token."))
                    .font(.callout).foregroundStyle(Color.muted)
            }
            if items.count > 5 { SearchBox(placeholder: tr("Filtrar servidores", "Filter servers"), text: $filter) }
            Divider()
            if items.isEmpty {
                Text(tr("Adicione um servidor à biblioteca para revisar o acesso.", "Add a server to your library to review access."))
                    .foregroundStyle(Color.muted).padding(.vertical, 8)
            } else if matches.isEmpty {
                Text(tr("Nenhum servidor encontrado.", "No matching servers.")).foregroundStyle(Color.muted)
            } else {
                LazyVStack(spacing: 0) {
                    ForEach(matches) { item in
                        gateway(item, routes: snapshot.routes)
                    }
                }
            }
        }
    }

    private func gateway(_ item: Item, routes: LoginRoutes) -> some View {
        let client = routes.clients[item.name] ?? routes.manual[item.name]
        let report = checks.previous(item, client: client)
        let agents = (routes.shared[item.name] ?? []).map { agent in
            guard let count = report?.report?.allowed[agent] else { return agent.title }
            return agent.title + " (\(count))"
        }.joined(separator: " · ")
        let direct = Agent.allCases.filter { routes.direct[$0]?.contains(where: { $0.id == item.id }) == true }
        return Button { open(item) } label: {
            HStack(spacing: 12) {
                ProviderIcon(item: item, size: 35)
                name(item.title, agents.isEmpty ? item.summary : agents)
                Spacer(minLength: 8)
                if checks.checking(item) { BusyMark(size: 14) }
                if let report {
                    VStack(alignment: .trailing, spacing: 4) {
                        Badge(report.verified ? tr("Ferramentas verificadas", "Tools verified") :
                                report.report?.status == .disconnected ? tr("Sem login salvo", "No saved login") : tr("Revisar", "Needs attention"),
                              report.verified ? .success : .warning, dot: true)
                        HStack(spacing: 5) {
                            if let count = report.report?.toolCount, count > 0 {
                                Text(count == 1 ? tr("1 ferramenta ·", "1 tool ·") : tr("\(count) ferramentas ·", "\(count) tools ·"))
                            }
                            Text(report.date, format: .dateTime.hour().minute().second())
                            Text("· " + report.duration.latency)
                        }.font(.caption.monospacedDigit()).foregroundStyle(Color.muted)
                    }.help(report.title)
                } else if !checks.checking(item) {
                    if routes.manual[item.name] != nil { Badge(tr("Teste manual", "Manual test")) }
                    else if client != nil { Badge(tr("Não testado", "Not tested")) }
                    else if !direct.isEmpty { Badge(tr("Direto no agente", "Direct via agent")) }
                    else if item.oauthEndpoint == nil { Badge(tr("Sem gateway ativo", "No active gateway")) }
                    else { Badge(tr("Revisar acesso", "Review access"), .warning) }
                }
                Image(systemName: "chevron.right").font(.callout).foregroundStyle(Color.muted)
            }.padding(.vertical, 10).padding(.horizontal, 5).contentShape(Rectangle())
        }.buttonStyle(SidebarStyle(selected: false))
    }

    private func syncStatus(_ snapshot: Inventory) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            section(tr("Sincronização e dispositivos", "Sync and devices"), count: nil)
            Divider()
            if let syncIssue { Notice(text: syncIssue, tone: .warning) }
            HStack(spacing: 12) {
                Image(systemName: "arrow.triangle.2.circlepath").font(.title2).foregroundStyle(Color.muted).frame(width: 36)
                if let details = snapshot.git {
                    let last = details.lastSync?.formatted(.dateTime.day().month(.abbreviated).year().hour().minute().locale(AppLanguage.preferred.locale)) ?? "—"
                    let address = details.remote.hasPrefix("/") ? URL(fileURLWithPath: details.remote).lastPathComponent : details.remote
                    name(address, tr("Última sincronização · ", "Last sync · ") + last).help(details.remote)
                    Spacer()
                    if checks.testingRemote { BusyMark() }
                    if let check = checks.git, check.target == details.remote {
                        VStack(alignment: .trailing, spacing: 3) {
                            Badge(check.label, check.result == nil || check.result == .noMain ? .warning : .success, dot: true)
                            HStack(spacing: 5) {
                                Text(check.date, format: .dateTime.hour().minute().second())
                                Text("· " + check.duration.latency)
                            }.font(.caption.monospacedDigit()).foregroundStyle(Color.muted)
                        }
                    } else { Badge(tr("Não testado", "Not tested")) }
                } else {
                    name(tr("Git remoto", "Git remote"), tr("Sincronização não configurada", "Sync not configured"))
                    Spacer()
                }
                Button(tr("Ajustes", "Settings"), action: sync).buttonStyle(ActionStyle(.secondary, compact: true))
            }.padding(.vertical, 4)
            if let check = checks.git, check.target == snapshot.git?.remote, let issue = check.issue {
                Notice(text: issue, tone: .warning)
            }
            ForEach(snapshot.devices) { other in
                Button { devices(other.id) } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "desktopcomputer").font(.title2).foregroundStyle(Color.muted).frame(width: 34)
                        let date = other.updated?.formatted(.dateTime.day().month(.abbreviated).year().hour().minute().locale(AppLanguage.preferred.locale)) ?? "—"
                        name(other.name, tr("Lista publicada em ", "Inventory published ") + date)
                        Spacer()
                        Badge(other.servers.count == 1 ? "1 MCP" : "\(other.servers.count) MCPs")
                        Image(systemName: "chevron.right").font(.caption).foregroundStyle(Color.muted)
                    }.padding(.vertical, 7).contentShape(Rectangle())
                }.buttonStyle(SidebarStyle(selected: false))
            }
            if !snapshot.devices.isEmpty {
                Text(tr("O Git mostra a última lista publicada por cada dispositivo. A disponibilidade atual pode ter mudado.",
                        "Git shows each device’s last published inventory. Its current availability may have changed."))
                    .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func name(_ title: String, _ subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: title).font(.system(size: 14, weight: .semibold)).lineLimit(1).truncationMode(.middle).help(title)
            Text(verbatim: subtitle).font(.callout).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(subtitle)
        }
    }

    private func section(_ title: String, count: Int?) -> some View {
        HStack(spacing: 8) {
            Text(title).font(.system(size: 15, weight: .semibold)).tracking(-0.25)
            if let count { Badge("\(count)") }
        }.accessibilityAddTraits(.isHeader)
    }

    private func check(_ info: Inventory) async {
        running = true
        defer { running = false }
        async let gateway: Void = checks.checkGateways(items, routes: info.routes)
        async let direct: Void = checks.checkDirect(info.servers, library: library, force: true)
        async let git: Void = checks.checkGit(info.git?.remote ?? "", library: library)
        _ = await (gateway, direct, git)
    }
}

private struct SignalMark: View {
    let active: Bool
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !active || reduced)) { clock in
            HStack(spacing: 3) {
                ForEach(0..<7) { i in
                    let height = [10, 18, 12, 30, 21, 10, 16][i]
                    let phase = clock.date.timeIntervalSinceReferenceDate * 6 + Double(i)
                    let scale = active && !reduced ? 0.72 + 0.28 * sin(phase) : 1
                    Capsule().fill(Color.vermilion.gradient).frame(width: 3, height: CGFloat(height) * scale)
                }
            }.frame(width: 50, height: 48).background(Color.vermilion.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
        }.accessibilityHidden(true)
    }
}
