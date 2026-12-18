import AppKit
import SwiftUI
import SharingCore

// Remote checks are slow. Reuse a recent result while moving between servers.
@MainActor private enum VerifiedLogins {
    static var results: [String: (status: GatewayLoginStatus, at: Date)] = [:]

    static func key(_ item: Item) -> String { item.name + "@" + item.version }

    static func recent(_ item: Item) -> GatewayLoginStatus? {
        guard let entry = results[key(item)], entry.at.timeIntervalSinceNow > -300 else { return nil }
        return entry.status
    }
}

// The login for one HTTP server without a token, shown with the server itself.
// The gateway holds one login per server for every agent that routes through it.
// Without the gateway, each agent keeps its own login (/mcp in Claude Code).
struct ServerLogin: View {
    let library: Library
    let item: Item
    @Binding var working: Bool
    let configure: (Agent) -> Void
    @State private var routes = LoginRoutes()
    @State private var status: GatewayLoginStatus?
    @State private var saved: GatewayLoginStatus?
    @State private var failure: String?
    @State private var loaded = false
    @State private var verifying = false
    @State private var signingIn = false
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = UUID()
    @State private var duplicate: Agent?
    @State private var sharing = false

    private var client: GatewayAuthentication? { routes.clients[item.name] }
    private var agents: [Agent] { routes.shared[item.name] ?? [] }
    private var direct: [Agent] {
        Agent.allCases.filter { agent in routes.direct[agent]?.contains { $0.name == item.name } == true }
    }
    private var verified: Bool { status == .verified || status == .merged }
    private var active: Bool {
        let local = saved ?? status
        return verified || status == .connected || status == .unverified || local == .sharing || local == .paired
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Label("Login", systemImage: "person.badge.key").font(.headline)
                Spacer(minLength: 0)
                actions
            }
            if !loaded {
                progress("Verificando…")
            } else if agents.isEmpty {
                outsideGateway
            } else {
                gateway
            }
            if let problem { Notice(text: problem) }
            if let message { Notice(text: message, success: true) }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedSurface()
        .textSelection(.disabled)
        .task(id: revision) { await refresh() }
        .alert("É a mesma conta?", isPresented: Binding(
            get: { duplicate != nil }, set: { if !$0 { duplicate = nil } }
        ), presenting: duplicate) { agent in
            Button("Sim, mesclar") { pairing(.merge(agent)) }
            Button("Manter separadas", role: .cancel) {}
        } message: { agent in
            Text("Confirme que " + agent.title + " e o gateway usam a mesma conta em " + item.name + ". Após testar o acesso, o app salva um backup e remove a configuração direta desse agente.")
        }
        .alert("Compartilhar este login?", isPresented: $sharing) {
            Button("Compartilhar") { pairing(.share) }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("O Git guardará o acesso criptografado de " + item.name + " no histórico. Envie apenas o arquivo .key por um canal privado ao outro dispositivo. Quem tiver a chave e a biblioteca poderá usar esta conta.")
        }
    }

    @ViewBuilder private var gateway: some View {
        if let failure {
            Text(failure).font(.callout).foregroundStyle(Color.muted)
                .fixedSize(horizontal: false, vertical: true)
        } else if verifying {
            progress("Login salvo · verificando conexão…")
        } else if let status {
            Label {
                Text(status.label).fixedSize(horizontal: false, vertical: true)
            } icon: {
                Image(systemName: verified ? "checkmark.circle.fill" : active ? "exclamationmark.circle" : "circle.dashed")
            }
            .font(.callout).foregroundStyle(verified ? Color.connected : Color.muted)
        }
        Text("Gateway local · " + agents.map(\.title).joined(separator: " · ")).font(.callout).foregroundStyle(Color.muted)
        if !direct.isEmpty {
            Text("Também direto em " + direct.map(\.title).joined(separator: ", ") + ". A sincronização mescla apenas conexões sem login após testar o gateway. Outras contas ficam separadas.")
                .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            Button("Mesclar conexões sem login") { pairing(.merge(nil)) }
                .buttonStyle(.link).disabled(!active || working)
        }
    }

    private var outsideGateway: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(direct.isEmpty
                 ? "Nenhum agente usa este servidor pelo gateway. Ative o gateway em Agentes para entrar uma vez e usar o mesmo login em todos os agentes."
                 : "Conexão direta em " + direct.map(\.title).joined(separator: ", ") + ". O próprio agente guarda esse login, por exemplo com /mcp no Claude Code. Ative o gateway em Agentes para entrar uma vez e compartilhar o acesso.")
                .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            Menu("Configurar em Agentes") {
                ForEach(Agent.allCases) { agent in Button(agent.title) { configure(agent) } }
            }
            .menuStyle(.button).fixedSize().disabled(working)
        }
    }

    @ViewBuilder private var actions: some View {
        if signingIn {
            ProgressView().controlSize(.small)
            Text("Conclua o login no navegador…").font(.callout).foregroundStyle(Color.muted)
        } else if let client, status != nil, loaded {
            if active {
                Button("Verificar conexão", systemImage: "arrow.clockwise") { reload(force: true) }
                    .labelStyle(.iconOnly).buttonStyle(.borderless)
                    .help("Verificar conexão").disabled(working || verifying)
            }
            Button(active || status == .expired ? "Renovar login" : "Entrar", systemImage: "arrow.up.right") {
                login(client)
            }
            .buttonStyle(ActionStyle(prominent: !active)).disabled(working || verifying)
            Menu {
                ForEach(direct) { agent in
                    Button("Confirmar mesma conta em " + agent.title + "…") { duplicate = agent }.disabled(!active)
                }
                let local = saved ?? status
                if local == .sharing {
                    Button("Mostrar chave no Finder") {
                        NSWorkspace.shared.activateFileViewerSelecting([library.home.appendingPathComponent("oauth/" + item.name + ".key")])
                    }
                    Button("Parar de compartilhar") { pairing(.stop) }
                } else if local == .connected {
                    Button("Compartilhar login…") { sharing = true }
                } else if local == .disconnected {
                    Button("Usar chave de outro dispositivo…") {
                        let panel = NSOpenPanel()
                        panel.allowsMultipleSelection = false
                        if panel.runModal() == .OK, let url = panel.url { pairing(.pair(url)) }
                    }
                }
                Divider()
                ForEach(Agent.allCases) { agent in
                    Button("Ajustar acesso em " + agent.title + "…") { configure(agent) }
                }
            } label: { Label("Mais opções de login", systemImage: "ellipsis.circle") }
            .labelStyle(.iconOnly).menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            .help("Compartilhar o login ou ajustar o acesso por agente").disabled(working || verifying)
        }
    }

    private func progress(_ text: String) -> some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text(text).font(.callout).foregroundStyle(Color.muted)
        }
    }

    private func reload(force: Bool = false) {
        if force { VerifiedLogins.results[VerifiedLogins.key(item)] = nil }
        revision = UUID()
    }

    // Read the local state, then test the connection right away so a saved
    // login never stays unverified until someone asks for it.
    private func refresh() async {
        failure = nil
        status = nil
        saved = nil
        loaded = false
        let paths = Dictionary(uniqueKeysWithValues: Agent.allCases.compactMap { agent in
            UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id).map { (agent, $0) }
        })
        let store = library, server = item
        do {
            let updated = try await Task.detached { try store.loginRoutes([server], paths: paths) }.value
            guard !Task.isCancelled else { return }
            routes = updated
            guard updated.shared[server.name] != nil else { loaded = true; return }
            guard let client = updated.clients[server.name] else {
                failure = "Revise e reaplique o acesso em Agentes para confirmar a CLI."
                loaded = true
                return
            }
            let local = try await Task.detached { try client.status(server) }.value
            guard !Task.isCancelled else { return }
            saved = local
            status = local
            loaded = true
            guard [.connected, .sharing, .paired, .expired].contains(local) else { return }
            if let recent = VerifiedLogins.recent(server) {
                status = recent
                return
            }
            verifying = true
            defer { verifying = false }
            let checked = try await Task.detached { try client.verify(server) }.value
            guard !Task.isCancelled else { return }
            status = checked
            VerifiedLogins.results[VerifiedLogins.key(server)] = (checked, Date())
        } catch {
            guard !Task.isCancelled else { return }
            failure = error.localizedDescription
            loaded = true
        }
    }

    private enum PairingAction { case share, stop, pair(URL), merge(Agent?) }

    private func pairing(_ action: PairingAction) {
        guard let client else { return }
        working = true
        problem = nil
        message = nil
        let server = item
        Task {
            defer { working = false }
            do {
                switch action {
                case .share:
                    let key = try await Task.detached { try client.share(server) }.value
                    NSWorkspace.shared.activateFileViewerSelecting([key])
                    message = "Sincronize nos dois dispositivos e transfira somente a chave selecionada no Finder, fora do Git."
                case .stop:
                    try await Task.detached { try client.unshare(server) }.value
                    message = "Sincronize para remover a cópia atual. Para invalidar acessos anteriores, revogue o login no provedor."
                case .pair(let key):
                    try await Task.detached { try client.pair(server, key: key) }.value
                    message = "Login pareado. Reinicie os agentes."
                case .merge(let confirmed):
                    let result = try await Task.detached { try client.reconcile(server, confirmed: confirmed) }.value
                    VerifiedLogins.results[VerifiedLogins.key(server)] = (result, Date())
                    if result != .merged { message = "Conexões mantidas. Confira o gateway e o login direto do agente." }
                }
                // A merge already verified the connection. Other changes need a new check.
                if case .merge = action { reload() } else { reload(force: true) }
            } catch { problem = error.localizedDescription }
        }
    }

    private func login(_ client: GatewayAuthentication) {
        working = true
        signingIn = true
        message = nil
        problem = nil
        let server = item
        Task {
            defer { signingIn = false; working = false }
            do {
                let result = try await Task.detached {
                    try client.login(server) { url in
                        DispatchQueue.main.sync { NSWorkspace.shared.open(url) }
                    }
                }.value
                if result == .connected {
                    message = "Login salvo em " + server.name + ". Reinicie os agentes já abertos."
                    reload(force: true)
                } else {
                    saved = result
                    status = result
                    problem = "O gateway não confirmou o login. Verifique a configuração do servidor."
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
