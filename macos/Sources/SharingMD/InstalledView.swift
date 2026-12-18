import SwiftUI
import SharingCore

// Every MCP the agents load on this Mac, including servers added outside SharingMD.
struct InstalledView: View {
    let library: Library
    @Binding var working: Bool
    let configure: (Agent) -> Void
    @State private var servers: [InstalledServer] = []
    @State private var problems: [String] = []
    @State private var statuses: [String: AuthenticationStatus] = [:]
    @State private var loading = true
    @State private var checking = false
    @State private var removing: InstalledServer?
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = UUID()

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Label("Instalados neste Mac", systemImage: "server.rack").font(.headline)
                Spacer()
                if loading || checking {
                    ProgressView().controlSize(.small)
                    Text(checking ? "Consultando os agentes…" : "Carregando…").foregroundStyle(Color.muted)
                } else {
                    Button("Atualizar", systemImage: "arrow.clockwise") { revision = UUID() }.controlSize(.large)
                }
            }
            Text("Servidores que Claude Code e Codex carregam neste Mac, inclusive os adicionados fora do SharingMD. Os locais executam um comando no Mac. Os remotos se conectam por HTTP.")
                .lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            if let problem { Notice(text: problem) }
            if let message { Notice(text: message, success: true) }
            ForEach(problems, id: \.self) { Notice(text: $0) }
            if servers.isEmpty && !loading {
                ContentUnavailableView("Nenhum MCP instalado", systemImage: "powerplug",
                    description: Text("Os servidores configurados no Claude Code e no Codex aparecem aqui."))
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        ForEach(Agent.allCases) { agent in
                            let rows = servers.filter { $0.agent == agent }
                            if !rows.isEmpty { section(agent, rows) }
                        }
                    }.padding(3)
                }
            }
        }
        .disabled(working)
        .task(id: revision) { await refresh() }
        .confirmationDialog("Remover este MCP do agente?", isPresented: Binding(
            get: { removing != nil }, set: { if !$0 { removing = nil } }
        ), titleVisibility: .visible, presenting: removing) { server in
            Button("Remover " + server.name, role: .destructive) { remove(server) }
            Button("Cancelar", role: .cancel) {}
        } message: { server in
            Text("O app salva um backup e remove apenas " + server.name + " de " + location(server)
                 + ". Reinicie o agente depois. Um login já feito continua guardado pelo agente até você revogá-lo no serviço.")
        }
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
        let status = statuses[server.id]
        let attention = status == .signedOut || status == .unreachable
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
                } else if let status {
                    Text(status.label).font(.callout)
                        .foregroundStyle(status.isAuthenticated ? Color.connected : attention ? Color.orange : Color.muted)
                } else if server.remote && checking {
                    Text("Verificando…").font(.callout).foregroundStyle(Color.muted)
                }
            }
            Spacer()
            if server.managed {
                Button("Ajustar acesso…") { configure(server.agent) }
                    .help("Desative este servidor em Agentes → Acesso ou desconecte o agente.")
            } else {
                Button("Remover…", systemImage: "trash", role: .destructive) { removing = server }
                    .help("Remover " + server.name + " do " + server.agent.title)
            }
        }
        .controlSize(.large).padding(18)
    }

    private func shortPath(_ path: String) -> String {
        let home = library.user.path
        return path == home || path.hasPrefix(home + "/") ? "~" + String(path.dropFirst(home.count)) : path
    }

    private func scope(_ server: InstalledServer) -> String {
        let place = server.project.map { "Projeto " + shortPath($0) } ?? "Todos os projetos"
        return place + (server.enabled ? "" : " · Desativado")
    }

    private func location(_ server: InstalledServer) -> String {
        server.agent.title + (server.project.map { " no projeto " + shortPath($0) } ?? "")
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
        Task {
            defer { working = false }
            do {
                _ = try await Task.detached { try store.removeInstalled(server) }.value
                message = server.name + " removido de " + location(server) + ". Reinicie o agente. O backup fica em ~/.sharingmd/backups."
                revision = UUID()
            } catch { problem = error.localizedDescription }
        }
    }
}
