import SwiftUI
import SharingCore

// Every MCP the agents load on this Mac and on the other devices that sync the library,
// including servers added outside SharingMD. Other devices apply removals on their next sync.
struct InstalledView: View {
    let library: Library
    @Binding var working: Bool
    let configure: (Agent) -> Void
    @State private var servers: [InstalledServer] = []
    @State private var devices: [DeviceInventory] = []
    @State private var selected = ""
    @State private var problems: [String] = []
    @State private var statuses: [String: AuthenticationStatus] = [:]
    @State private var loading = true
    @State private var checking = false
    @State private var removing: InstalledServer?
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = UUID()

    private var other: DeviceInventory? { devices.first { $0.id == selected } }
    private var shown: [InstalledServer] { other?.servers ?? servers }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Label("MCPs nos agentes", systemImage: "server.rack").font(.headline)
                Spacer()
                if loading || checking {
                    ProgressView().controlSize(.small)
                    Text(checking ? "Consultando os agentes…" : "Carregando…").foregroundStyle(Color.muted)
                } else {
                    Button("Atualizar", systemImage: "arrow.clockwise") { revision = UUID() }.controlSize(.large)
                }
            }
            if !devices.isEmpty {
                ChoiceBar(values: [""] + devices.map(\.id), selection: $selected) { id in
                    Text(id.isEmpty ? "Este Mac" : devices.first(where: { $0.id == id })?.name ?? "Dispositivo").lineLimit(1)
                }
            }
            Text(explanation).lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            if let problem { Notice(text: problem) }
            if let message { Notice(text: message, success: true) }
            if other == nil { ForEach(problems, id: \.self) { Notice(text: $0) } }
            if let other {
                ForEach(other.results.filter { !$0.removed }.prefix(3)) { result in
                    Notice(text: "Remoção recusada em " + other.name + " · " + result.name + ". " + (result.reason ?? ""))
                }
            }
            if shown.isEmpty && !loading {
                ContentUnavailableView("Nenhum MCP instalado", systemImage: "powerplug",
                    description: Text("Os servidores configurados no Claude Code e no Codex aparecem aqui."))
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        ForEach(Agent.allCases) { agent in
                            let rows = shown.filter { $0.agent == agent }
                            if !rows.isEmpty { section(agent, rows) }
                        }
                    }.padding(3)
                }
            }
        }
        .disabled(working)
        .task(id: revision) { await refresh() }
        .onChange(of: selected) { message = nil; problem = nil }
        .confirmationDialog(other == nil ? "Remover este MCP do agente?" : "Pedir a remoção deste MCP?", isPresented: Binding(
            get: { removing != nil }, set: { if !$0 { removing = nil } }
        ), titleVisibility: .visible, presenting: removing) { server in
            Button("Remover " + server.name, role: .destructive) { remove(server) }
            Button("Cancelar", role: .cancel) {}
        } message: { server in
            if let other {
                Text(other.name + " remove " + server.name + " de " + location(server)
                     + " na próxima sincronização e guarda um backup. O resultado aparece aqui depois que os dois dispositivos sincronizarem.")
            } else {
                Text("O app salva um backup e remove apenas " + server.name + " de " + location(server)
                     + ". Reinicie o agente depois. Um login já feito continua guardado pelo agente até você revogá-lo no serviço.")
            }
        }
    }

    private var explanation: String {
        guard let other else {
            return "Servidores que Claude Code e Codex carregam neste Mac, inclusive os adicionados fora do SharingMD. Os locais executam um comando no dispositivo. Os remotos se conectam por HTTP."
        }
        let updated = other.updated.map { " Lista publicada em " + $0.formatted(date: .abbreviated, time: .shortened) + "." } ?? ""
        return "Lista publicada por " + other.name + " pela sincronização." + updated
            + " Os pedidos de remoção seguem pelo Git e são aplicados quando " + other.name + " sincronizar."
    }

    private func section(_ agent: Agent, _ rows: [InstalledServer]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                ProviderIcon(agent: agent, size: 24)
                Text(agent.title).font(.headline)
                Text(rows.count, format: .number).font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
            }
            .padding(.horizontal, 18).padding(.vertical, 12)
            ForEach(rows) { server in
                Divider().padding(.leading, 72)
                row(server)
            }
        }
        .raisedSurface()
    }

    private func row(_ server: InstalledServer) -> some View {
        let status = other == nil ? statuses[server.id] : nil
        let attention = status == .signedOut || status == .unreachable
        let pending = other?.pending.contains(server.id) == true
        return HStack(spacing: 14) {
            if server.remote {
                ProviderIcon(endpoint: server.summary)
            } else {
                Image(systemName: "terminal").font(.system(size: 18))
                    .foregroundStyle(Color.muted).frame(width: 40, height: 40)
                    .background(Color.paper, in: RoundedRectangle(cornerRadius: 10.4, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 10.4, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 8) {
                    Text(verbatim: server.name).font(.headline)
                    Text(server.remote ? "Remoto" : "Local")
                        .font(.caption.weight(.semibold)).foregroundStyle(Color.muted)
                        .padding(.horizontal, 7).padding(.vertical, 2)
                        .background(Color.muted.opacity(0.12), in: Capsule())
                }
                Text(verbatim: server.summary).font(.system(.caption, design: .monospaced))
                    .foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(server.summary)
                Text(scope(server)).font(.callout).foregroundStyle(Color.muted)
                    .lineLimit(1).truncationMode(.middle)
                if server.managed {
                    Text("Gerenciado pelo SharingMD").font(.callout).foregroundStyle(Color.muted)
                } else if pending {
                    Label("Remoção pendente até " + (other?.name ?? "o dispositivo") + " sincronizar", systemImage: "clock")
                        .font(.callout).foregroundStyle(Color.orange)
                } else if let status {
                    Text(status.label).font(.callout)
                        .foregroundStyle(status.isAuthenticated ? Color.connected : attention ? Color.orange : Color.muted)
                } else if other == nil && server.remote && checking {
                    Text("Verificando…").font(.callout).foregroundStyle(Color.muted)
                }
            }
            Spacer()
            if server.managed {
                if other == nil {
                    Button("Ajustar acesso…") { configure(server.agent) }
                        .help("Desative este servidor em Agentes → Acesso ou desconecte o agente.")
                }
            } else if !pending {
                Button("Remover…", systemImage: "trash", role: .destructive) { removing = server }
                    .help("Remover " + server.name + " de " + location(server))
            }
        }
        .controlSize(.large).padding(18)
    }

    private func shortPath(_ path: String) -> String {
        guard other == nil else { return path }
        let home = library.user.path
        return path == home || path.hasPrefix(home + "/") ? "~" + String(path.dropFirst(home.count)) : path
    }

    private func scope(_ server: InstalledServer) -> String {
        let place = server.project.map { "Projeto " + shortPath($0) } ?? "Todos os projetos"
        return place + (server.enabled ? "" : " · Desativado")
    }

    private func location(_ server: InstalledServer) -> String {
        let device = other.map { " em " + $0.name } ?? ""
        return server.agent.title + device + (server.project.map { " no projeto " + shortPath($0) } ?? "")
    }

    private func refresh() async {
        loading = true
        problem = nil
        statuses = [:]
        let store = library
        let result = await Task.detached { store.installedServers() }.value
        guard !Task.isCancelled else { return }
        servers = result.servers
        problems = result.problems
        do {
            devices = try await Task.detached { try store.devices() }.value
        } catch { problem = error.localizedDescription }
        guard !Task.isCancelled else { return }
        if !selected.isEmpty && other == nil { selected = "" }
        loading = false
        guard servers.contains(where: { $0.remote && !$0.managed }) else { return }
        checking = true
        defer { if !Task.isCancelled { checking = false } }
        let items = servers
        for agent in Agent.allCases {
            let client = AgentAuthentication(agent: agent, library: store)
            let updated = await Task.detached { client.statuses(items) }.value
            guard !Task.isCancelled else { return }
            statuses.merge(updated) { $1 }
        }
    }

    private func remove(_ server: InstalledServer) {
        working = true
        problem = nil
        message = nil
        let store = library
        let target = other
        Task {
            defer { working = false }
            do {
                if let target {
                    try await Task.detached { try store.requestRemoval(server, on: target) }.value
                    let sent = (try? await Task.detached { try store.syncIfNeeded() }.value) ?? false
                    message = sent
                        ? "Pedido enviado. " + target.name + " remove " + server.name + " quando sincronizar."
                        : "Pedido salvo. Sincronize para enviá-lo a " + target.name + "."
                } else {
                    _ = try await Task.detached { try store.removeInstalled(server) }.value
                    message = server.name + " removido de " + location(server) + ". Reinicie o agente. O backup fica em ~/.sharingmd/backups."
                }
                revision = UUID()
            } catch { problem = error.localizedDescription }
        }
    }
}
