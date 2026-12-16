import SwiftUI
import SharingCore

struct AuthenticationView: View {
    let library: Library
    let servers: [Item]
    @Binding var agent: Agent
    @Binding var working: Bool
    let configure: (Agent) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var states: [String: AuthenticationStatus] = [:]
    @State private var checking = false
    @State private var signingIn: String?
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = UUID()

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                ChoiceBar(values: Agent.allCases, selection: $agent) { key in
                    HStack(spacing: 6) {
                        ProviderIcon(agent: key, size: 18)
                        Text(key.title)
                    }
                }
                .accessibilityElement(children: .contain).accessibilityLabel("Agente")
                Spacer()
                if working || checking {
                    ProgressView().controlSize(.small)
                    Text(working ? "Conclua o login no navegador…" : "Verificando…").foregroundStyle(Color.muted)
                } else {
                    Button("Verificar logins", systemImage: "arrow.clockwise") { revision = UUID() }
                        .controlSize(.large).disabled(servers.isEmpty)
                }
            }
            .disabled(working)
            Text("Cada agente mantém seus próprios logins neste Mac. Para servidores do gateway, use `sharingmd oauth login ID` no Terminal.")
                .lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
            if let problem { Notice(text: problem) }
            if let message { Notice(text: message, success: true) }
            if servers.isEmpty {
                ContentUnavailableView("Nenhum servidor HTTP sem token", systemImage: "powerplug",
                    description: Text("Servidores locais ou com token usam as variáveis de ambiente do agente."))
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(servers) { item in
                            if item.id != servers.first?.id { Divider().padding(.leading, 72) }
                            row(item)
                        }
                    }
                    .raisedSurface().padding(3)
                }
            }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.16), value: checking)
        .onChange(of: servers.map(\.version)) { revision = UUID() }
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
        let active = status?.isAuthenticated == true
        return HStack(spacing: 14) {
            ProviderIcon(endpoint: item.summary)
            VStack(alignment: .leading, spacing: 5) {
                Text(item.name).font(.headline)
                Text(item.summary).font(.system(.caption, design: .monospaced))
                    .foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(item.summary)
                Text(status?.label ?? "Verificando…").font(.callout).foregroundStyle(active ? Color.connected : Color.muted)
            }
            Spacer()
            if signingIn == item.name {
                ProgressView().controlSize(.small)
            } else if status == .pending {
                Button("Ajustar acesso…") { configure(agent) }.controlSize(.large)
            } else if status?.canLogin == true {
                Button(active ? "Renovar login" : "Entrar", systemImage: "arrow.up.right") { login(item) }
                    .help("Abrir o navegador para autorizar " + agent.title)
                    .buttonStyle(ActionStyle(prominent: !active))
            }
        }
        .padding(18).disabled(working)
    }

    private func login(_ item: Item) {
        working = true
        signingIn = item.name
        message = nil
        problem = nil
        let client = AgentAuthentication(agent: agent, library: library)
        Task {
            defer { signingIn = nil; working = false }
            do {
                let updated = try await Task.detached {
                    try client.login(item)
                    return client.statuses([item])
                }.value
                states[item.name] = updated[item.name]
                if updated[item.name]?.isAuthenticated == true {
                    message = "Login concluído no " + agent.title + "."
                } else {
                    problem = "O " + agent.title + " não confirmou o login em " + item.name + ". Clique em Verificar logins."
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
