import SwiftUI
import SharingCore

struct AuthenticationView: View {
    let library: Library
    let servers: [Item]
    @Environment(\.dismiss) private var dismiss
    @State private var agent: Agent = .codex
    @State private var states: [String: AuthenticationStatus] = [:]
    @State private var checking = false
    @State private var signingIn: String?
    @State private var review = false
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = UUID()

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            SheetHeading(title: "Logins dos servidores MCP", symbol: "person.badge.key")
            Picker("Agente", selection: $agent) {
                ForEach(Agent.allCases) { agent in Text(agent.title).tag(agent) }
            }
            .labelsHidden().pickerStyle(.segmented).controlSize(.large).disabled(signingIn != nil)
            Text("Logins diretos ficam com o agente. Para um MCP do gateway, use sharingmd oauth login ID no Terminal.")
                .lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(servers) { item in
                        row(item)
                    }
                }
            }
            .overlay {
                if servers.isEmpty {
                    ContentUnavailableView("Nenhum servidor HTTP sem token", systemImage: "powerplug",
                        description: Text("Servidores locais ou com token usam as variáveis de ambiente do agente."))
                }
            }
            if let problem { Notice(text: problem) }
            if let message { Notice(text: message, success: true) }
            HStack(spacing: 10) {
                if signingIn != nil || checking {
                    ProgressView().controlSize(.small)
                    Text(signingIn == nil ? "Verificando…" : "Conclua o login no navegador…").foregroundStyle(Color.muted)
                } else {
                    Button("Verificar novamente", systemImage: "arrow.clockwise") { revision = UUID() }
                        .buttonStyle(ActionStyle()).disabled(servers.isEmpty)
                }
                Spacer()
                Button("Agentes…") { review = true }.buttonStyle(ActionStyle())
                Button("Fechar") { dismiss() }.buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
            }
            .disabled(signingIn != nil)
        }
        .padding(24).frame(width: 615, height: 515)
        .background(Color.paper).foregroundStyle(Color.ink)
        .interactiveDismissDisabled(signingIn != nil)
        .sheet(isPresented: $review, onDismiss: { revision = UUID() }) { AgentView(library: library) }
        .task(id: agent.id + revision.uuidString) {
            states = [:]
            problem = nil
            message = nil
            checking = true
            let client = AgentAuthentication(agent: agent, library: library)
            if !library.connected(agent) {
                states = Dictionary(uniqueKeysWithValues: servers.map { ($0.name, AuthenticationStatus.pending) })
            } else if agent == .claude {
                // Claude probes each endpoint separately. Show results as they arrive.
                for server in servers {
                    let result = await Task.detached { client.statuses([server]) }.value
                    guard !Task.isCancelled else { return }
                    states[server.name] = result[server.name]
                }
            } else {
                let items = servers
                let results = await Task.detached { client.statuses(items) }.value
                guard !Task.isCancelled else { return }
                states = results
            }
            checking = false
        }
    }

    private func row(_ item: Item) -> some View {
        let status = states[item.name]
        let active = status == .connected || status == .oauth
        return HStack(spacing: 14) {
            Image(systemName: active ? "checkmark.circle.fill" : "key")
                .font(.title2).foregroundStyle(active ? Color.connected : Color.actionInk)
            VStack(alignment: .leading, spacing: 5) {
                Text(item.name).font(.headline)
                Text(item.summary).font(.system(.caption, design: .monospaced))
                    .foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(item.summary)
                Text(status?.label ?? "Verificando…").font(.callout).foregroundStyle(active ? Color.connected : Color.muted)
            }
            Spacer()
            if status == .pending {
                Button("Revisar…") { review = true }.buttonStyle(ActionStyle())
            } else if status?.canLogin == true {
                Button(active ? "Renovar login" : "Entrar") { login(item) }
                    .buttonStyle(ActionStyle(prominent: !active))
            }
        }
        .padding(14).raisedSurface().disabled(signingIn != nil)
    }

    private func login(_ item: Item) {
        signingIn = item.name
        message = nil
        problem = nil
        let client = AgentAuthentication(agent: agent, library: library)
        Task {
            defer { signingIn = nil }
            do {
                let updated = try await Task.detached {
                    try client.login(item)
                    return client.statuses([item])
                }.value
                states[item.name] = updated[item.name]
                message = "Login concluído no " + agent.title + "."
            } catch { problem = error.localizedDescription }
        }
    }
}
