import SwiftUI
import SharingCore

struct InstalledView: View {
    let library: Library
    @Binding var working: Bool
    let checks: ConnectionChecks
    @Binding var selected: String
    let configure: (Agent) -> Void
    @State private var servers: [InstalledServer] = []
    @State private var devices: [DeviceInventory] = []
    @State private var problems: [String] = []
    @State private var loading = true
    @State private var removing: InstalledServer?
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = 0
    @State private var filter = ""
    @State private var scope = Scope.all

    private enum Scope: CaseIterable {
        case all, remote, local, attention

        var title: String {
            switch self {
            case .all: tr("Todos", "All")
            case .remote: "HTTP"
            case .local: tr("Locais", "Local")
            case .attention: tr("Revisar", "Needs attention")
            }
        }
    }

    private var other: DeviceInventory? { devices.first { $0.id == selected } }
    private var shown: [InstalledServer] { other?.servers ?? servers }
    private var checking: Bool { other == nil && !checks.checkingDirect.isEmpty }
    private var filtered: [InstalledServer] {
        shown.filter { server in
            if !filter.isEmpty && ![server.name, server.agent.title, server.project ?? "", server.summary]
                .joined(separator: " ").localizedStandardContains(filter) { return false }
            switch scope {
            case .all: return true
            case .remote: return server.remote
            case .local: return !server.remote
            case .attention:
                if !server.enabled || other?.pending.contains(server.id) == true { return true }
                guard other == nil, let result = checks.previous(server) else { return false }
                return [.failed, .unavailable, .unreachable, .signedOut].contains(result.status)
            }
        }
    }

    var body: some View {
        let matches = filtered
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Text(tr("MCPs instalados", "Installed MCPs")).font(.system(size: 23, weight: .semibold)).tracking(-0.6)
                Badge("\(shown.count)")
                Spacer(minLength: 0)
                if !devices.isEmpty {
                    OptionMenu(values: [""] + devices.map(\.id), selection: $selected, symbol: "desktopcomputer") { id in
                        id.isEmpty ? tr("Este Mac", "This Mac") : devices.first(where: { $0.id == id })?.name ?? tr("Dispositivo", "Device")
                    }.frame(maxWidth: 240, alignment: .trailing)
                }
                Button { revision += 1 } label: {
                    HStack {
                        if loading || checking { BusyMark() } else { Image(systemName: "arrow.clockwise") }
                        Text(checking ? tr("Verificando…", "Checking…") : tr("Atualizar", "Refresh"))
                    }
                }.buttonStyle(ActionStyle()).keyboardShortcut("r").disabled(loading || checking)
            }
            Text(explanation).lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 12) {
                SearchBox(placeholder: tr("Buscar servidor, agente ou projeto", "Search servers, agents or projects"), text: $filter)
                ChoiceBar(values: Scope.allCases, selection: $scope) { Text($0.title) }.fixedSize()
            }
            if let problem { Notice(text: problem, close: { self.problem = nil }) }
            if let message { Notice(text: message, success: true, close: { self.message = nil }) }
            if loading && shown.isEmpty {
                LoadingRows(label: tr("Lendo configurações…", "Reading settings…"))
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if let other {
                            ForEach(other.results.filter { !$0.removed }.prefix(3)) { result in
                                Notice(text: tr("\(other.name) recusou a remoção de \(result.name). ",
                                                "\(other.name) declined to remove \(result.name). ") + (result.reason ?? ""), tone: .warning)
                                    .padding(.bottom, 10)
                            }
                        } else {
                            ForEach(problems, id: \.self) { Notice(text: $0, tone: .warning).padding(.bottom, 10) }
                        }
                        if matches.isEmpty {
                            EmptyState(symbol: "server.rack",
                                       title: shown.isEmpty ? tr("Nenhum MCP instalado", "No installed MCPs") : tr("Nenhum resultado", "No matches"),
                                       detail: shown.isEmpty ? tr("Os servidores configurados no Claude Code e no Codex aparecem aqui.",
                                                                 "Servers configured in Claude Code and Codex appear here.") :
                                            tr("Tente outro nome ou filtro.", "Try a different name or filter."))
                                .padding(.top, 28)
                        }
                        ForEach(Agent.allCases) { agent in
                            let rows = matches.filter { $0.agent == agent }
                            if !rows.isEmpty {
                                HStack(spacing: 9) {
                                    ProviderIcon(agent: agent, size: 24)
                                    Text(agent.title).font(.system(size: 15, weight: .semibold))
                                    Badge("\(rows.count)")
                                }.padding(.vertical, 12)
                                Divider()
                                ForEach(rows) { server in
                                    row(server)
                                    if server.id != rows.last?.id { Divider().padding(.leading, 50) }
                                }
                            }
                        }
                    }.padding(.horizontal, 2).padding(.bottom, 12)
                }
            }
        }
        .disabled(working)
        .task(id: revision) { await refresh() }
        .onChange(of: selected) { message = nil; problem = nil; scope = .all; filter = "" }
        .sheet(item: $removing) { server in
            ConfirmAction(title: other == nil ? tr("Remover \(server.name)?", "Remove \(server.name)?") :
                            tr("Pedir remoção de \(server.name)?", "Request removal of \(server.name)?"),
                          message: removalMessage(server),
                          button: other == nil ? tr("Remover", "Remove") : tr("Pedir remoção", "Request removal"),
                          onCancel: { removing = nil }, onConfirm: { removing = nil; remove(server) })
        }
    }

    private var explanation: String {
        guard let other else {
            return tr("Configurações deste Mac, inclusive as criadas fora do SharingMD. Os agentes informam o status dos servidores HTTP. Comandos locais não são executados.",
                      "Settings on this Mac, including entries added outside SharingMD. Agents report the status of HTTP servers. Local commands aren’t run.")
        }
        let date = other.updated?.formatted(.dateTime.day().month(.abbreviated).year().hour().minute().locale(AppLanguage.preferred.locale)) ?? "—"
        return tr("Lista publicada por \(other.name) em \(date). Os pedidos de remoção são aplicados quando o dispositivo sincroniza.",
                  "Inventory published by \(other.name) on \(date). Removal requests take effect when the device syncs.")
    }

    private func removalMessage(_ server: InstalledServer) -> String {
        if let other {
            return tr("\(other.name) fará um backup e removerá este MCP de \(location(server)) na próxima sincronização. O resultado aparece depois que os dois dispositivos sincronizarem.",
                      "\(other.name) will back up and remove this MCP from \(location(server)) on its next sync. The result appears after both devices sync.")
        }
        return tr("O app faz um backup e remove “\(server.name)” da configuração de \(location(server)). Reinicie o agente depois. Para revogar o login, acesse o serviço.",
                  "SharingMD backs up the configuration and removes only \(server.name) from \(location(server)). Restart the agent afterwards. Sign-in stays active until you revoke it with the service.")
    }

    private func row(_ server: InstalledServer) -> some View {
        let report = other == nil ? checks.previous(server) : nil
        let pending = other?.pending.contains(server.id) == true
        return HStack(spacing: 12) {
            if server.name == "sharingmd" && server.managed { BrandMark(size: 37) }
            else { ProviderIcon(endpoint: server.summary, size: 37, name: server.name) }
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 7) {
                    Text(verbatim: server.name).font(.system(size: 14, weight: .semibold)).lineLimit(1).truncationMode(.middle)
                    Badge(server.remote ? "HTTP" : tr("Local", "Local"))
                    if !server.enabled { Badge(tr("Desativado", "Disabled"), .warning) }
                }
                Text(verbatim: summary(server)).font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(server.summary)
                let scope = server.project.map { shortPath($0) } ?? tr("Todos os projetos", "All projects")
                Text(scope + (server.managed ? tr(" · Gerenciado pelo SharingMD", " · Managed by SharingMD") : ""))
                    .font(.callout).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle)
            }.frame(maxWidth: .infinity, alignment: .leading)
            if pending {
                Badge(tr("Remoção pendente", "Removal pending"), .warning, dot: true)
            } else {
                if other == nil && checks.checkingDirect.contains(server.id) { BusyMark(size: 14) }
                if let report {
                    let attention = [.signedOut, .unreachable, .failed, .unavailable].contains(report.status)
                    VStack(alignment: .trailing, spacing: 4) {
                        Badge(report.status.label, report.status == .connected ? .success : attention ? .warning : .neutral, dot: true)
                        Text(report.date, format: .dateTime.hour().minute().second()).font(.caption).foregroundStyle(Color.muted)
                    }
                }
                if server.managed {
                    if other == nil {
                        Button(tr("Acesso", "Access")) { configure(server.agent) }
                            .buttonStyle(ActionStyle(.secondary, compact: true))
                            .help(tr("Revisar acesso no agente", "Review access for this agent"))
                    }
                } else {
                    Button { removing = server } label: {
                        Label(tr("Remover", "Remove"), systemImage: "minus.circle")
                    }
                    .buttonStyle(ActionStyle(.remove, compact: true))
                    .help(tr("Remover de ", "Remove from ") + location(server))
                }
            }
        }.padding(.vertical, 13)
    }

    private func summary(_ server: InstalledServer) -> String {
        guard other == nil, !server.remote else { return server.summary }
        let label = library.displayPath(server.summary)
        guard server.managed, server.name == "sharingmd" else { return label }
        return label.replacingOccurrences(of: " --home " + library.home.path,
                                          with: " --home " + library.displayPath(library.home.path))
    }

    private func shortPath(_ path: String) -> String {
        guard other == nil else { return path }
        return library.displayPath(path)
    }

    private func location(_ server: InstalledServer) -> String {
        server.agent.title + (server.project.map { " · " + shortPath($0) } ?? "")
    }

    private func refresh() async {
        loading = true
        problem = nil
        let store = library
        let result = await Task.detached { store.installedServers() }.value
        guard !Task.isCancelled else { return }
        servers = result.servers
        problems = result.problems
        do { devices = try await store.perform { try $0.devices() } }
        catch { problem = error.localizedDescription }
        guard !Task.isCancelled else { return }
        if !selected.isEmpty && other == nil { selected = "" }
        loading = false
        await checks.checkDirect(servers, library: library, force: revision > 0)
    }

    private func remove(_ server: InstalledServer) {
        working = true
        problem = nil
        message = nil
        let store = library, target = other
        Task {
            defer { working = false }
            do {
                if let target {
                    try await store.perform { try $0.requestRemoval(server, on: target) }
                    let sent = (try? await Task.detached { try store.syncIfNeeded() }.value) ?? false
                    message = sent
                        ? tr("Pedido enviado. \(target.name) removerá o servidor quando sincronizar.",
                             "Request sent. \(target.name) will remove the server when it syncs.")
                        : tr("Pedido salvo. Sincronize para enviá-lo a \(target.name).",
                             "Request saved. Sync to send it to \(target.name).")
                } else {
                    _ = try await store.perform { try $0.removeInstalled(server) }
                    message = tr("\(server.name) removido de \(location(server)). Reinicie o agente. Backup salvo em ",
                                 "Removed \(server.name) from \(location(server)). Restart the agent. Backup saved in ")
                        + shortPath(store.home.appendingPathComponent("backups").path) + "."
                }
                revision += 1
            } catch { problem = error.localizedDescription }
        }
    }
}
